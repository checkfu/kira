import type { Problem } from "./AutomationDefinition.ts"
import { Definition } from "./AutomationDefinition.ts"
import { TRY_KEPT, isGoing } from "./AutomationRunTypes.ts"
import type { DryStep, EndedHow } from "./AutomationRunTypes.ts"
import { REMADE_AGAIN_AFTER } from "./HostedBots.ts"
import { Flag, rows } from "./Sql.ts"
import { Schema } from "effect"
import { automationsActor } from "./AutomationRecord.ts"
import type { AutomationsCore } from "./AutomationsCore.ts"

export const automationsHosting = (core: AutomationsCore) => {
	const {
		existing,
		cannotStart,
		runOf,
		lifeOf,
		waitingOnOf,
		told,
		turned,
		putRight,
		endTold,
		letGoCopy,
		endRun,
		stopRun,
		stopQueued,
		sql,
		records,
		whose,
	} = core
	return {
		/** Checkfu holds this digest of it now, under this id. */
		/** Checkfu's dry twin holds this version's dry graph now, under this id. */
		drySent: (id: string, checkfuId: string, digest: string) =>
			sql.run(
				"UPDATE automations SET dry_checkfu_id = ?, dry_sent = ? WHERE id = ?",
				checkfuId,
				digest,
				id,
			),

		/**
		 * The host answered that it doesn't know this automation's copy: a host replaced, or emptied.
		 * In one write it lets go of that copy (live or dry, whichever it was), so it is sent again as
		 * if new and its queued run starts on the new one: the run waits, and nothing counts as an
		 * error. Only while it still holds the copy the host forgot. Made again within the hour and
		 * forgotten again, it is not: the caller fails the run, as a host that refuses.
		 */
		hostLost: (id: string, checkfuId: string, at: number): boolean =>
			sql.atomically(() => {
				const [found] = rows(
					sql,
					Schema.Struct({
						live: Schema.NullOr(Schema.String),
						dry: Schema.NullOr(Schema.String),
						remadeAt: Schema.NullOr(Schema.Int),
					}),
					"SELECT checkfu_id AS live, dry_checkfu_id AS dry, remade_at AS remadeAt FROM automations WHERE id = ?",
					id,
				)
				if (found === undefined || (found.live !== checkfuId && found.dry !== checkfuId)) {
					return false
				}
				if (found.remadeAt !== null && at - found.remadeAt < REMADE_AGAIN_AFTER) {
					return false
				}
				letGoCopy(id, checkfuId)
				sql.run("UPDATE automations SET remade_at = ? WHERE id = ?", at, id)
				return true
			}),

		/**
		 * Copies on the agent service nothing needs any more, to be archived there: it holds only so
		 * many at once. Both of an archived automation, and the dry one of any other once no try of it
		 * waits or goes. A try that failed keeps it for TRY_KEPT, as a retry goes on from there. None
		 * with a run going on it: that one is stopped, or ends, first.
		 */
		copiesOver: (at: number): ReadonlyArray<{ readonly id: string; readonly checkfuId: string }> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String, checkfuId: Schema.String }),
				`SELECT id, checkfu_id AS checkfuId FROM automations
				WHERE checkfu_id IS NOT NULL AND archived = 1 AND NOT EXISTS (
					SELECT 1 FROM automation_runs AS run
					WHERE run.automation = automations.id AND run.dry = 0 AND run.state != 'ended')
				UNION ALL
				SELECT id, dry_checkfu_id FROM automations
				WHERE dry_checkfu_id IS NOT NULL AND NOT EXISTS (
					SELECT 1 FROM automation_runs AS run
					WHERE run.automation = automations.id AND run.dry = 1 AND (run.state != 'ended'
						OR (automations.archived = 0 AND run.ended_how = 'failed' AND run.ended_at > ?)))`,
				at - TRY_KEPT,
			),

		/** The agent service archived this copy: it is made anew there when next needed. */
		copyArchived: (id: string, checkfuId: string): void => letGoCopy(id, checkfuId),

		/** When its copy on the host was last made again, the one before unknown there; null if never. */
		remadeAt: (id: string): number | null =>
			rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT remade_at AS at FROM automations WHERE id = ?",
				id,
			)[0]?.at ?? null,

		/** Its copy on the host was made again, the one before being unknown there: its page says so. */
		remade: (id: string, at: number) =>
			sql.run("UPDATE automations SET remade_at = ? WHERE id = ?", at, id),

		sent: (id: string, checkfuId: string, digest: string) =>
			sql.run(
				"UPDATE automations SET checkfu_id = ?, checkfu_digest = ? WHERE id = ?",
				checkfuId,
				digest,
				id,
			),

		/**
		 * The live version cannot go to Checkfu: it is turned off, saying why in its history, and the
		 * runs it queued end unstarted.
		 */
		unsendable: (id: string, problems: ReadonlyArray<Problem>, at: number) =>
			sql.atomically(() => {
				if (!existing(id).on) {
					return
				}
				turned(id, false, automationsActor(at), `unsendable:${id}:${at}`)
				const why = `The agent service cannot run it: ${problems.map(({ step, why: said }) => (step === null || step === "" ? said : `${step}: ${said}`)).join(" ")}`
				stopQueued(id, why, at)
				told(id, "automation_off", `It turned itself off. ${why}`, `off:${id}:${at}`, at)
			}),

		/**
		 * The host would not stop a run that is over here. It is kept, and asked about again
		 * (`work().unstopped`) until `stoppedOnHost`. The pulse moves, so its page says so.
		 */
		leftOnHost: (run: string, checkfuRun: string, at: number): void =>
			sql.atomically(() => {
				sql.run(
					"INSERT OR IGNORE INTO host_runs_to_stop (checkfu_run, run, since) VALUES (?, ?, ?)",
					checkfuRun,
					run,
					at,
				)
				records.beat()
			}),

		/** The host stopped a run it was asked again to stop, or no longer has it: nothing is left to ask. */
		stoppedOnHost: (checkfuRun: string): void =>
			sql.atomically(() => {
				sql.run("DELETE FROM host_runs_to_stop WHERE checkfu_run = ?", checkfuRun)
				records.beat()
			}),

		/**
		 * A run kira runs itself begins: it is going, as one on the host is, with no run of the
		 * host's to name. False when it is no longer waiting to start.
		 */
		startedHere: (run: string, at: number): boolean =>
			sql.atomically(() => {
				const known = runOf(run)
				if (known === undefined || lifeOf(run)?._tag !== "Queued") {
					return false
				}
				sql.run("UPDATE automation_runs SET started_at = ? WHERE id = ?", at, run)
				sql.run(
					"UPDATE automations SET waiting = MAX(waiting - 1, 0) WHERE id = ?",
					known.automation,
				)
				records.set("automation_run", run, "state", "running", automationsActor(at), `start:${run}`)
				return true
			}),

		/**
		 * Checkfu took the run: it is going now. False when the run is no longer
		 * waiting to start (a person stopped it while it was being started): the host's run is
		 * then the caller's to stop.
		 */
		started: (run: string, checkfuRun: string, at: number): boolean =>
			sql.atomically(() => {
				const known = runOf(run)
				if (known === undefined || lifeOf(run)?._tag !== "Queued") {
					return false
				}
				sql.run("UPDATE automation_runs SET started_at = ? WHERE id = ?", at, run)
				sql.run(
					"UPDATE automations SET waiting = MAX(waiting - 1, 0) WHERE id = ?",
					known.automation,
				)
				const actor = automationsActor(at)
				records.set("automation_run", run, "checkfu_run", checkfuRun, actor, `start:${run}:checkfu`)
				records.set("automation_run", run, "state", "running", actor, `start:${run}`)
				return true
			}),

		/**
		 * What Checkfu says of a run that is going: whether it waits, and on what, and what it has
		 * spent. Only what changed is written.
		 */
		mirrored: (
			run: string,
			seen: { readonly waitingOn: string | null; readonly spent: number },
			at: number,
		) =>
			sql.atomically(() => {
				const known = runOf(run)
				const life = lifeOf(run)
				if (known === undefined || life === undefined || !isGoing(life)) {
					return
				}
				// each key says what is written too: the clock stands still while kira works, so a run may go
				// from one wait to the next within one reading of it
				const actor = automationsActor(at)
				const state = seen.waitingOn === null ? "running" : "waiting"
				if (known.state !== state) {
					records.set("automation_run", run, "state", state, actor, `mirror:${run}:${state}:${at}`)
				}
				const waitingOn = life._tag === "Waiting" ? life.on : waitingOnOf(run)
				if (waitingOn !== seen.waitingOn) {
					records.set(
						"automation_run",
						run,
						"waiting_on",
						seen.waitingOn,
						actor,
						`mirror:${run}:on:${at}:${seen.waitingOn ?? ""}`,
					)
				}
				if (seen.spent > known.spent) {
					records.set(
						"automation_run",
						run,
						"spent",
						seen.spent,
						actor,
						`mirror:${run}:spent:${at}:${seen.spent}`,
					)
				}
			}),

		/**
		 * A run is over: done, failed, stopped, or over its budget. Failures in a row are counted, and
		 * at its limit the automation turns itself off, saying so in its history; anything else starts
		 * the count again. A queued run Checkfu refused ends here too. Told twice, it ends once.
		 */
		ended: (
			run: string,
			how: EndedHow,
			spent: number,
			at: number,
			forPerson?: string,
			result?: ReadonlyArray<DryStep>,
			/** why it failed, in words: kept for a failed run only */
			why?: string,
			/** the filter step that ended it, done: it went no further, and that is no news */
			filtered?: string,
		) =>
			sql.atomically(() => {
				const known = runOf(run)
				const life = lifeOf(run)
				if (known === undefined || life === undefined || life._tag === "Ended") {
					return
				}
				if (how === "failed" && why !== undefined && why.trim() !== "") {
					sql.run("UPDATE automation_runs SET why = ? WHERE id = ?", why.trim().slice(0, 500), run)
				}
				const filteredAt = how === "done" ? filtered : undefined
				if (filteredAt !== undefined) {
					sql.run("UPDATE automation_runs SET filtered_at = ? WHERE id = ?", filteredAt, run)
				}
				if (known.dry && result !== undefined) {
					sql.run("UPDATE automation_runs SET result = ? WHERE id = ?", JSON.stringify(result), run)
				}
				// a run stopped by a pause is recorded as stopped for the person who paused
				const actor = { ...automationsActor(at), for: forPerson ?? null }
				if (life._tag === "Queued") {
					sql.run(
						"UPDATE automations SET waiting = MAX(waiting - 1, 0) WHERE id = ?",
						known.automation,
					)
				}
				if (spent > known.spent) {
					records.set("automation_run", run, "spent", spent, actor, `end:${run}:spent`)
				}
				endRun(run, how, actor, { how: `end:${run}:how`, state: `end:${run}` })
				sql.run("UPDATE automation_runs SET counted = 1 WHERE id = ?", run)
				// a stop, or a dry run, counts toward no errors in a row
				if (how === "stopped" || known.dry) {
					return
				}
				// filtered out is no news: the run was never meant to go on
				if (filteredAt === undefined) {
					endTold(known, how, why?.slice(0, 500) ?? null, at)
				}
				const failed = how === "failed" || how === "over_budget"
				if (!failed) {
					putRight(known)
				}
				sql.run(
					`UPDATE automations SET errors_in_row = ${failed ? "errors_in_row + 1" : "0"} WHERE id = ?`,
					known.automation,
				)
				const count = rows(
					sql,
					Schema.Struct({ errors: Schema.Int, limit: Schema.Int, on: Flag }),
					`SELECT errors_in_row AS errors, error_limit AS "limit", turned_on AS "on" FROM automations WHERE id = ?`,
					known.automation,
				)[0]
				if (failed && count !== undefined && count.on === 1 && count.errors >= count.limit) {
					turned(known.automation, false, actor, `end:${run}:off`)
					// SEEN: "1 runs in a row failed." when it turns off after one
					const why =
						count.errors === 1 ? "Its run failed." : `${count.errors} runs in a row failed.`
					stopQueued(known.automation, why, at)
					told(
						known.automation,
						"automation_off",
						`It turned itself off: ${why}`,
						`off:${known.automation}:${at}`,
						at,
					)
				}
			}),

		/**
		 * Queued runs no pass could ever start, each with why: a step of theirs needs the agent
		 * service, and this workspace has none. They were queued before that was refused, or before
		 * the service was taken away; the runner ends them, so none holds its automation's turn.
		 */
		neverStart: (): ReadonlyArray<{ readonly run: string; readonly why: string }> =>
			whose.agentService !== false
				? []
				: rows(
						sql,
						Schema.Struct({ run: Schema.String, definition: Schema.fromJsonString(Definition) }),
						`SELECT run.id AS run, version.definition FROM automation_runs AS run
						JOIN automation_versions AS version ON version.automation = run.automation
							AND version.number = run.version
						WHERE run.state = 'queued' ORDER BY run.created_at, run.id`,
					).flatMap(({ run, definition }) => {
						const why = cannotStart(definition)
						return why === null ? [] : [{ run, why }]
					}),

		/**
		 * Queued runs that will never start end: those of one turned off, and those pinned to a
		 * version that is no longer the live one.
		 */
		tidy: (at: number) =>
			sql.atomically(() => {
				for (const { id } of rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`SELECT id FROM automations WHERE turned_on = 0 AND EXISTS (SELECT 1 FROM automation_runs
						WHERE automation = automations.id AND state = 'queued' AND dry = 0)`,
				)) {
					stopQueued(id, "It was turned off.", at)
				}
				for (const { run, automation } of rows(
					sql,
					Schema.Struct({ run: Schema.String, automation: Schema.String }),
					`SELECT run.id AS run, run.automation FROM automation_runs AS run
					JOIN automations ON automations.id = run.automation
					WHERE run.state = 'queued' AND run.dry = 0 AND automations.turned_on = 1
						AND run.version IS NOT automations.live`,
				)) {
					stopRun(automation, run, "A newer version was turned on before it started.", at)
					sql.run("UPDATE automations SET waiting = MAX(waiting - 1, 0) WHERE id = ?", automation)
				}
			}),
	}
}
