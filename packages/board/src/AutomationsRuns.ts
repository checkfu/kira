import { stepAskPrefix } from "./Approvals.ts"
import { Definition, Policies, mappingProblem, othersBotProblem } from "./AutomationDefinition.ts"
import { actionOfStep } from "./AutomationTools.ts"
import type { Scope } from "./AutomationLocal.ts"
import { at as valueAt, changedInput, inputWords } from "./AutomationFill.ts"
import { graphOf } from "./AutomationGraph.ts"
import { localSafe, returnsLocally } from "./AutomationLocal.ts"
import {
	ActionExamples,
	canUseExamples,
	OUTPUT_MOST,
	localStep,
	makeStepOutputs,
} from "./AutomationOutputs.ts"
import { ROOM } from "./AutomationPace.ts"
import {
	ACTED,
	AGAIN,
	CHILD,
	DRY,
	KeptOutcome,
	ONLY,
	PAUSED,
	PAUSED_AT,
	PAUSED_BY,
	PAUSED_SETTING,
	RESUMES,
	RETRIES,
	RETRY,
	RUN,
	RunFound,
	RunRow,
	RunYes,
	SENT,
	SENT_NEXT,
	STOPS_AFTER,
	TriggerKept,
	ofNext,
	retryOf,
	runFrom,
	runsAs,
	upTo,
	workLifeOf,
} from "./AutomationRunTypes.ts"
import type { Admitted, AutomationRun, Pause, RunRead, Traced, Work } from "./AutomationRunTypes.ts"
import { WAITING_LONG } from "./AutomationTells.ts"
import { digestOf } from "./Docs.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { RUN_ORDER, runCursor, runsAfter, runsWhere, waitsForYesOf } from "./RunList.ts"
import type { RunFilter } from "./RunList.ts"
import { Flag, any, rows } from "./Sql.ts"
import { personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { Option, Schema } from "effect"
import { AUTOMATIONS, ranAsWords } from "./AutomationRecord.ts"
import type { RunsPage } from "./AutomationRecord.ts"
import type { AutomationsCore } from "./AutomationsCore.ts"

const readYes = Schema.decodeUnknownOption(Schema.fromJsonString(RunYes))
const writeYes = Schema.encodeSync(Schema.fromJsonString(RunYes))

export const automationsRuns = (core: AutomationsCore) => {
	const {
		read,
		existing,
		tooled,
		checked,
		runsAsPerson,
		version,
		cannotStart,
		admit,
		runOf,
		keyedAs,
		deliveredTo,
		mustTestAlone,
		lifeOf,
		settingOf,
		secretsFor,
		turnedOnOnce,
		paused,
		sampleOf,
		givenTo,
		answerTo,
		askOfStep,
		endRun,
		goesOnFor,
		sql,
		records,
		approvals,
		whose,
	} = core
	/** The yes a run waits for at a step, as its row keeps it; null when it waits for none. */
	const yesOf = (run: string): RunYes | null => {
		const kept = rows(
			sql,
			Schema.Struct({ yes: Schema.NullOr(Schema.String) }),
			"SELECT yes FROM automation_runs WHERE id = ?",
			run,
		)[0]?.yes
		return kept === null || kept === undefined ? null : Option.getOrNull(readYes(kept))
	}
	/** Whether what a run's steps gave back is still kept: see AutomationHistory.ts. */
	const stepsKept = (run: string): boolean =>
		!any(sql, "SELECT 1 FROM automation_runs WHERE id = ? AND steps_kept = 0", run)
	const setYes = (run: string, yes: RunYes) =>
		sql.run("UPDATE automation_runs SET yes = ? WHERE id = ?", writeYes(yes), run)
	/** Whether this is asked by, or for, somebody other than the person the run acts as. */
	const byAnother = (runsAs: string, actor: Actor): boolean => emailOf(personFor(actor)) !== runsAs
	return {
		/** A run, by its id. */
		/** Where a run is: see `RunLife`. */
		life: lifeOf,

		run: (run: string): AutomationRun | undefined =>
			rows(sql, RunRow, `${RUN} WHERE id = ?`, run).map(runFrom)[0],

		/** An automation's runs, the newest first. */
		runs: (id: string, take = 50): ReadonlyArray<AutomationRun> =>
			rows(sql, RunRow, `${RUN} WHERE automation = ? ORDER BY number DESC LIMIT ?`, id, take).map(
				runFrom,
			),

		/**
		 * The workspace's runs that a filter keeps, a page at a time: those going, the oldest first,
		 * then the ended ones, the newest first (RunList.ts).
		 */
		runsListed: (
			filter: RunFilter,
			page: { readonly take: number; readonly after?: string | undefined },
			actor: Actor,
		): RunsPage => {
			const kept = runsWhere(filter, emailOf(personFor(actor)))
			const after = runsAfter(page.after)
			const found = rows(
				sql,
				RunFound,
				`SELECT run.*, automations.title,
					${RUN_ORDER.ended} AS endedRank, ${RUN_ORDER.when} AS whenRank
				FROM automation_runs AS runs
				JOIN (${RUN}) AS run ON run.id = runs.id
				JOIN automations ON automations.id = runs.automation
				WHERE ${kept.sql} AND ${after.sql}
				ORDER BY endedRank, whenRank, runs.id LIMIT ?`,
				...kept.binds,
				...after.binds,
				page.take + 1,
			)
			const shown = found.slice(0, page.take)
			const last = shown.at(-1)
			return {
				entries: shown.map(({ endedRank: _e, whenRank: _w, ...row }) => ({
					...runFrom(row),
					title: row.title,
					waitingOn: row.waitingOn,
				})),
				cursor:
					found.length > page.take && last !== undefined
						? runCursor([last.endedRank, last.whenRank, last.id])
						: null,
			}
		},

		/** How many runs wait at a step for the reader's own yes. */
		runsWaiting: (actor: Actor): number => {
			const waits = waitsForYesOf(emailOf(personFor(actor)))
			return (
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					`SELECT COUNT(*) AS count FROM automation_runs AS runs WHERE ${waits.sql}`,
					...waits.binds,
				)[0]?.count ?? 0
			)
		},

		/** What became of each trigger key still kept, the newest first. */
		triggers: (id: string): ReadonlyArray<TriggerKept> =>
			rows(
				sql,
				TriggerKept,
				"SELECT key, outcome, why, run, at FROM automation_triggers WHERE automation = ? ORDER BY at DESC, key LIMIT 100",
				id,
			),

		/**
		 * Runs it now, by hand: any member, or a bot for its person. The key is the caller's, so a
		 * retry starts one run. Whoever asked, the run is for the person it runs as, and its first line
		 * in history says who asked. A record somebody else hands it counts as words from outside: they
		 * chose what that person's bot reads.
		 */
		runNow: (
			id: string,
			actor: Actor,
			key: string,
			how: {
				readonly dry?: boolean
				readonly version?: number
				readonly examples?: ActionExamples
				readonly step?: string
				/** the record it is run on, for one that takes one */
				readonly record?: string
			} = {},
		): Admitted => {
			// a test of a step is a try that stops after it
			const dry = how.dry === true || how.step !== undefined
			if (dry || how.version !== undefined) {
				personOnly("RunDry", actor)
			}
			const asked = dry ? version(id, how.version ?? existing(id).live ?? 0) : undefined
			if (paused()) {
				throw refusal("NotAllowedHere", PAUSED)
			}
			if (how.version !== undefined) {
				const automation = existing(id)
				const named = version(id, how.version)
				if (named === undefined) {
					throw refusal("NotFound")
				}
				if (named.number !== automation.live && !dry) {
					throw refusal("NotAllowedHere", "A version that is not live runs dry only.")
				}
				if (named.problems.length > 0) {
					throw refusal("NotAllowedHere", "Fix its problems to try it.")
				}
				// a try runs as the automation's owner: what its steps ask must be theirs
				const mine = checked(id, named.definition, runsAsPerson(automation))
				if (mine.length > 0) {
					throw refusal(
						"NotAllowedHere",
						mine.map(({ step, why }) => (step === null ? why : `${step}: ${why}`)).join(" "),
					)
				}
			}
			const tried = asked?.definition
			const examples = how.examples
			if (examples !== undefined) {
				if (!dry || how.version === undefined || tried === undefined || !canUseExamples(tried)) {
					throw refusal(
						"BadInput",
						"Example results need a versioned test containing only actions in kira, conditions and End steps.",
					)
				}
				if (!Schema.is(ActionExamples)(examples) || JSON.stringify(examples).length > OUTPUT_MOST) {
					throw refusal(
						"BadInput",
						"Use up to 20 JSON object examples totaling at most 20,000 characters.",
					)
				}
				const seen = new Set<string>()
				for (const example of examples) {
					if (seen.has(example.step) || tried.steps[example.step]?.kind !== "act") {
						throw refusal("BadInput", "Choose each action in kira once for its example.")
					}
					seen.add(example.step)
				}
			}
			if (how.step !== undefined) {
				const at = tried?.steps[how.step]
				if (how.version === undefined || at === undefined) {
					throw refusal("BadInput")
				}
				if (!STOPS_AFTER.has(at.kind)) {
					throw refusal("NotAllowedHere", "Try the whole draft to test a step of this kind.")
				}
				mustTestAlone(id)
			}
			const runs = tried ?? version(id, existing(id).live ?? 0)?.definition
			if (runs?.trigger.kind === "manual" && runs.trigger.inputs !== undefined) {
				throw refusal(
					"BadInput",
					"Call this automation from another automation with inputs: " +
						runs.trigger.inputs.join(", ") +
						".",
				)
			}
			const never = runs === undefined ? null : cannotStart(runs)
			if (never !== null) {
				throw refusal("NotAllowedHere", never)
			}
			const trigger = runs?.trigger
			// a try of one that takes a record makes do with the newest
			const given =
				tried !== undefined && how.record === undefined ? null : givenTo(trigger, how.record, actor)
			const sample =
				given?.input ?? (tried === undefined ? null : sampleOf(tried.trigger, actor.at))
			return admit(
				id,
				{
					key: `manual:${key}`,
					cause: { kind: "manual" },
					outside:
						actor.outside === true ||
						given?.outside === true ||
						(given !== null && byAnother(runsAsPerson(existing(id)), actor)),
					by: { actor, key },
					dry,
					...(how.version === undefined ? {} : { version: how.version }),
					...(how.step === undefined ? {} : { only: how.step }),
					...(examples === undefined ? {} : { examples: JSON.stringify(examples) }),
					...(sample === null ? {} : { input: sample }),
				},
				actor.at,
			)
		},

		/**
		 * What an act step's request may act as, for a run that is going: the person the run is for,
		 * the version's bot, and the step as that version has it. Undefined when the run is not this
		 * automation's, is not running, is a dry run (it sends nothing), or the step is no act step.
		 */
		actingFor: (
			run: string,
			automation: string,
			step: string,
		):
			| {
					readonly person: string
					readonly bot: string
					readonly command: string
					readonly input: Schema.Json
					/** the run was started by words from outside the team: what it changes is marked so */
					readonly outside: boolean
			  }
			| undefined => {
			const known = runOf(run)
			if (known === undefined || known.automation !== automation) {
				return undefined
			}
			// a run kira runs itself may be marked waiting for a person while it takes a step
			if ((known.state !== "running" && known.state !== "waiting") || known.dry) {
				return undefined
			}
			const found = version(known.automation, known.version)
			const at = found?.definition.steps[step]
			return found === undefined || at?.kind !== "act"
				? undefined
				: {
						person: known.forPerson,
						bot: found.definition.bot,
						command: at.command,
						input: at.input,
						outside: known.outside,
					}
		},

		/**
		 * Says these lines of history are this run's: those its own sessions were answered receipts
		 * for (RunReceipts.ts). Only a bot's lines for the run's own person, and never one that is
		 * said to be a run's already.
		 */
		claimed: (
			run: string,
			receipts: ReadonlyArray<{ readonly from: number; readonly to: number }>,
		): void => {
			const known = runOf(run)
			if (known === undefined) {
				return
			}
			sql.atomically(() => {
				for (const { from, to } of receipts) {
					sql.run(
						`UPDATE changes SET via_run = ? WHERE seq BETWEEN ? AND ? AND via_run IS NULL
							AND kind = 'agent' AND lower(on_behalf) = ?`,
						run,
						from,
						to,
						emailOf(known.forPerson),
					)
				}
			})
		},

		/**
		 * The run of another automation an act step starts, one deeper in the chain, for the same
		 * person: refused for itself, for one that is off or runs as someone else, and past the depth a
		 * chain may reach, as a sub step is. Admitted once for each change key.
		 */
		chainedByAct: (
			parent: string,
			other: string,
			key: string,
			at: number,
			/** the record it is run on, for one that takes one */
			record?: string,
		): Admitted => {
			const known = runOf(parent)
			if (known === undefined) {
				return { outcome: "dropped", why: "That run is not here." }
			}
			if (other === known.automation) {
				return { outcome: "dropped", why: "It runs itself." }
			}
			const kept = `${ACTED}${key}`
			const before = rows(
				sql,
				Schema.Struct({
					outcome: KeptOutcome,
					run: Schema.NullOr(Schema.String),
					why: Schema.NullOr(Schema.String),
				}),
				"SELECT outcome, run, why FROM automation_triggers WHERE automation = ? AND key = ?",
				other,
				kept,
			)[0]
			if (before !== undefined) {
				return before.run !== null
					? { outcome: "admitted", run: before.run }
					: { outcome: "dropped", why: before.why ?? "It did not start." }
			}
			const target = read(other)
			if (target === undefined || !target.on) {
				return { outcome: "dropped", why: `${target?.title ?? other} is off.` }
			}
			if (runsAsPerson(target) !== emailOf(known.forPerson)) {
				return {
					outcome: "dropped",
					why: `${target.title} runs as someone else, so this run cannot start it.`,
				}
			}
			const parentRow = rows(
				sql,
				Schema.Struct({
					input: Schema.NullOr(Schema.String),
					before: Schema.fromJsonString(Schema.Array(Schema.String)),
				}),
				"SELECT input, before FROM automation_runs WHERE id = ?",
				parent,
			)[0]
			const given = givenTo(version(other, target.live ?? 0)?.definition.trigger, record)
			return admit(
				other,
				{
					key: kept,
					cause: { kind: "run", run: parent },
					...(given === null ? {} : { input: given.input }),
					outside: known.outside || given?.outside === true,
					forPerson: known.forPerson,
					before: [...(parentRow?.before ?? []), known.automation],
					dry: false,
				},
				at,
			)
		},

		/**
		 * The run of another automation a run waits for at a step, admitted once for each visit (in an
		 * at-once branch, each visit in that branch: every branch counts its own from one):
		 * one deeper in the chain, for the same person, with the same delivery, dry when the run is.
		 * The other automation must be on. What became of it: its run, or why none started.
		 */
		child: (
			parent: string,
			step: string,
			visit: number,
			at: number,
			branch?: string,
			scope?: Scope,
			/** what it is given holds words from outside that the run itself did not start with */
			outside = false,
		): Admitted => {
			const key = `${CHILD}${parent}:${step}:${visit}${branch === undefined ? "" : `:${branch}`}`
			const known = runOf(parent)
			const parentDefinition =
				known === undefined ? undefined : version(known.automation, known.version)?.definition
			const sub = parentDefinition?.steps[step]
			if (known === undefined || parentDefinition === undefined || sub?.kind !== "sub") {
				return { outcome: "dropped", why: `${step} runs no other automation.` }
			}
			const before = rows(
				sql,
				Schema.Struct({
					outcome: KeptOutcome,
					run: Schema.NullOr(Schema.String),
					why: Schema.NullOr(Schema.String),
				}),
				"SELECT outcome, run, why FROM automation_triggers WHERE automation = ? AND key = ?",
				sub.automation,
				key,
			)[0]
			if (before !== undefined) {
				return before.run !== null
					? { outcome: "admitted", run: before.run }
					: { outcome: "dropped", why: before.why ?? "It did not start." }
			}
			const other = read(sub.automation)
			if (other === undefined || !other.on) {
				return { outcome: "dropped", why: `${other?.title ?? sub.automation} is off.` }
			}
			const child = version(sub.automation, other.live ?? 0)?.definition
			if (sub.requireResult && !returnsLocally(child)) {
				return { outcome: "dropped", why: "The child no longer has a local End result." }
			}
			const why = mappingProblem(parentDefinition, step, sub, child)
			if (why !== undefined) {
				return { outcome: "dropped", why }
			}
			const mapped: Record<string, string> = {}
			for (const field of sub.mapping ?? []) {
				const [root, key, ...rest] = field.value.split(".")
				const value =
					field.kind === "literal"
						? field.value
						: root === "trigger"
							? valueAt(scope?.trigger, rest)
							: valueAt(scope?.outputs.get(key ?? ""), rest.slice(1))
				if (typeof value !== "string" || value.length > 20_000) {
					return {
						outcome: "dropped",
						why: "Input " + field.name + " needs text up to 20,000 characters.",
					}
				}
				mapped[field.name] = value
			}
			const kept = rows(
				sql,
				Schema.Struct({
					input: Schema.NullOr(Schema.String),
					before: Schema.fromJsonString(Schema.Array(Schema.String)),
				}),
				"SELECT input, before FROM automation_runs WHERE id = ?",
				parent,
			)[0]
			return admit(
				sub.automation,
				{
					key,
					cause: { kind: "run", run: parent },
					outside: known.outside || outside,
					forPerson: known.forPerson,
					before: [...(kept?.before ?? []), known.automation],
					dry: known.dry,
					...(sub.mapping !== undefined
						? { input: JSON.stringify(mapped) }
						: kept?.input === null || kept?.input === undefined
							? {}
							: { input: kept.input }),
				},
				at,
			)
		},

		/**
		 * Runs a failed run again, by a person: Checkfu continues from the step that failed, with the
		 * delivery it had, on the live version. Refused while the automation is off, has a run going or
		 * waiting, or automations are paused; a run is retried once, and a retry that fails is retried in
		 * turn.
		 */
		/**
		 * A person stops a run: one queued ends now; one going is cancelled on Checkfu by the runner's
		 * next pass, and ends stopped for them. A stop is never counted as an error.
		 */
		stop: (run: string, actor: Actor, key: string): string => {
			personOnly("StopRun", actor)
			return records.once(key, () =>
				sql.atomically(() => {
					const going = runOf(run)
					const life = lifeOf(run)
					if (going === undefined || life === undefined) {
						throw refusal("NotFound")
					}
					if (life._tag === "Ended") {
						throw refusal("NotAllowedHere", "It has ended already.")
					}
					if (life._tag === "Stopping") {
						throw refusal("NotAllowedHere", "It is being stopped already.")
					}
					records.set("automation_run", run, "stop_by", actor.by, actor, key)
					if (life._tag === "Queued") {
						endRun(run, "stopped", actor, { how: `${key}:how`, state: `${key}:state` })
						sql.run(
							"UPDATE automation_triggers SET why = ? WHERE automation = ? AND run = ?",
							"A person stopped it before it started.",
							going.automation,
							run,
						)
						sql.run(
							"UPDATE automations SET waiting = MAX(waiting - 1, 0) WHERE id = ?",
							going.automation,
						)
					}
					return run
				}),
			)
		},

		/** Where a run's steps are read, for one on Checkfu; null for one kira ran itself, or there is none. */
		hostRunOf: (run: string): string | null =>
			rows(
				sql,
				Schema.Struct({ checkfuRun: Schema.NullOr(Schema.String) }),
				"SELECT checkfu_run AS checkfuRun FROM automation_runs WHERE id = ?",
				run,
			)[0]?.checkfuRun ?? null,

		/**
		 * The Checkfu run behind a run, to read what its steps took in and gave back: any member's to
		 * read, as the run is. What is said in a direct conversation never comes into one: none starts
		 * a run (`heard`, `givenTo`), and no bot reads one (Channels.ts, `readerOf`).
		 */
		traced: (run: string): Traced => {
			const ran = runOf(run)
			const found = rows(
				sql,
				Schema.Struct({
					automation: Schema.String,
					checkfuRun: Schema.NullOr(Schema.String),
					input: Schema.NullOr(Schema.String),
					definition: Schema.NullOr(Schema.fromJsonString(Definition)),
				}),
				`SELECT run.automation, run.checkfu_run AS checkfuRun, run.input,
					(SELECT ran.definition FROM automation_versions AS ran
						WHERE ran.automation = run.automation AND ran.number = run.version) AS definition
				FROM automation_runs AS run WHERE run.id = ?`,
				run,
			)[0]
			if (found === undefined || ran === undefined) {
				throw refusal("NotFound")
			}
			const here = makeStepOutputs(sql).list(run)
			if (found.checkfuRun === null && here.length === 0) {
				throw refusal(
					"NotAllowedHere",
					stepsKept(run)
						? "It hasn't started, so it has no steps yet."
						: "The steps of this run are no longer kept.",
				)
			}
			return {
				checkfuRun: found.checkfuRun,
				ran: found.checkfuRun === null ? here.map(localStep) : null,
				definition: found.definition,
				run: ran,
				input: found.input,
			}
		},

		/** Why an action this run on the agent service asked for was refused, kept for its page. */
		actRefused: (run: string, step: string, reason: string, at: number): void =>
			makeStepOutputs(sql).refused(run, step, at, reason),

		/**
		 * Why kira last refused the action at each step of a run on the agent service, by the step's
		 * name. An action a loop does for each item is under the loop's, as that service names it.
		 */
		refusalsOf: (run: string): ReadonlyMap<string, string> => {
			const known = runOf(run)
			const steps =
				known === undefined
					? {}
					: (version(known.automation, known.version)?.definition.steps ?? {})
			return new Map(
				makeStepOutputs(sql)
					.list(run)
					.map(localStep)
					.flatMap(({ step, failed }) => {
						const loop = Object.keys(steps).find((name) => {
							const each = steps[name]
							return each?.kind === "loop" && each.each === step
						})
						return failed === null ? [] : [[loop ?? step, failed] as const]
					}),
			)
		},

		/**
		 * One run, whatever its age, and what it started with, with credentials hidden: any member's
		 * to read.
		 */
		runRead: (run: string): RunRead => {
			const found = runOf(run)
			if (found === undefined) {
				throw refusal("NotFound")
			}
			const stillOnHost = any(sql, "SELECT 1 FROM host_runs_to_stop WHERE run = ?", run)
			const words = inputWords(deliveredTo(run).input)
			return {
				run: found,
				stillOnHost,
				stepsKept: stepsKept(run),
				started: words === null ? { kind: "nothing" } : { kind: "input", words },
			}
		},

		/**
		 * Runs an ended run's delivery again from the start, by a person: a new run of the live
		 * version with what the old one was given, or with `changed` in its place. A try stays a
		 * try, of the version it tried, as a retry's does. Marked outside when the old run was,
		 * whatever was changed, and when somebody other than the person it runs as changed it: those
		 * words are theirs, given to that person's bot. What became of it, as Run now says it.
		 */
		runAgain: (
			was: string,
			actor: Actor,
			key: string,
			changed: string | undefined = undefined,
		): Admitted => {
			personOnly("RetryRun", actor)
			const before = runOf(was)
			if (before === undefined) {
				throw refusal("NotFound")
			}
			const automation = existing(before.automation)
			const forPerson = goesOnFor(before)
			if (before.state !== "ended") {
				throw refusal("NotAllowedHere", "Wait for it to end, then run it again.")
			}
			if (paused()) {
				throw refusal("NotAllowedHere", PAUSED)
			}
			if (automation.archived) {
				throw refusal("NotAllowedHere", "It is archived. Restore it to run it again.")
			}
			if (!automation.on && !before.dry) {
				throw refusal("NotAllowedHere", "Turn it on to run this again.")
			}
			if (before.only !== null) {
				mustTestAlone(before.automation)
			}
			const kept = deliveredTo(was)
			const input = changed === undefined ? kept.input : changedInput(changed, kept.input)
			return admit(
				before.automation,
				{
					key: `${AGAIN}${was}:${key}`,
					// the same delivery, so the same cause
					cause: before.cause,
					again: true,
					from: { _tag: "Again", of: was },
					outside:
						before.outside ||
						(input !== null && input !== kept.input && byAnother(forPerson, actor)),
					forPerson,
					by: { actor, key },
					before: kept.before,
					...(before.dry ? { dry: true, version: before.version } : {}),
					...(before.only === null ? {} : { only: before.only }),
					...(input === null ? {} : { input }),
				},
				actor.at,
			)
		},

		retry: (was: string, actor: Actor, key: string): string => {
			personOnly("RetryRun", actor)
			const run = records.once(key, () =>
				sql.atomically(() => {
					const failed = runOf(was)
					if (failed === undefined) {
						throw refusal("NotFound")
					}
					const forPerson = goesOnFor(failed)
					if (emailOf(failed.forPerson) !== forPerson) {
						throw refusal("NotAllowedHere", ranAsWords(whose.nameOf(emailOf(failed.forPerson))))
					}
					const life = lifeOf(was)
					if (life?._tag !== "Ended" || life.how !== "failed") {
						throw refusal("NotAllowedHere", "Only a run that failed is retried.")
					}
					if (paused()) {
						throw refusal("NotAllowedHere", PAUSED)
					}
					const automation = existing(failed.automation)
					// a retry that never started did nothing, and what it was to go on from isn't its own
					if (retryOf(failed) !== undefined && failed.startedAt === null) {
						throw refusal(
							"NotAllowedHere",
							"That retry never started. Run it again from the start instead.",
						)
					}
					if (!stepsKept(was)) {
						throw refusal(
							"NotAllowedHere",
							"The steps of this run are no longer kept, so a retry can't go on from them. Run it again from the start instead.",
						)
					}
					const next = version(
						failed.automation,
						failed.dry ? failed.version : (automation.live ?? 0),
					)
					// what a run had done is kept where it ran: in kira, or on the agent service
					if (
						failed.startedAt !== null &&
						next !== undefined &&
						localSafe(next.definition) !== failed.inKira
					) {
						throw refusal(
							"NotAllowedHere",
							"It has changed since, so a retry can't go on from what that run did. Run it again from the start instead.",
						)
					}
					// a try is retried while it is off, as it was tried: it sends nothing
					if (!automation.on && !failed.dry) {
						throw refusal("NotAllowedHere", "Turn it on to retry a run.")
					}
					if (
						any(
							sql,
							"SELECT 1 FROM automation_runs WHERE automation = ? AND state != 'ended'",
							failed.automation,
						)
					) {
						throw refusal("NotAllowedHere", "Wait for its run going to end, then retry.")
					}
					const kept = rows(
						sql,
						Schema.Struct({
							input: Schema.NullOr(Schema.String),
							before: Schema.fromJsonString(Schema.Array(Schema.String)),
						}),
						"SELECT input, before FROM automation_runs WHERE id = ?",
						was,
					)[0]
					const admitted = admit(
						failed.automation,
						{
							key: `${RETRY}${was}`,
							// the same cause: it is the same delivery, run again
							cause: failed.cause,
							again: true,
							from: { _tag: "Retry", of: was },
							outside: failed.outside,
							forPerson,
							budget: failed.budget,
							by: { actor, key },
							// a try stays a try, of the version it tried, stopping where it stopped. Without
							// these a failed try's retry was a real run of the live version, sending for real
							...(failed.dry ? { dry: true, version: failed.version } : {}),
							...(failed.only === null ? {} : { only: failed.only }),
							...(kept?.before === undefined ? {} : { before: kept.before }),
							...(kept?.input === null || kept?.input === undefined ? {} : { input: kept.input }),
						},
						actor.at,
					)
					if (admitted.outcome === "repeat") {
						throw refusal("NotAllowedHere", "It was retried already: retry that run instead.")
					}
					if (admitted.outcome !== "admitted") {
						throw refusal(
							"NotAllowedHere",
							admitted.outcome === "dropped" ? admitted.why : "It can't be retried now.",
						)
					}
					return admitted.run
				}),
			)
			return run
		},

		/**
		 * What the runner does next. Automations that are on whose live version Checkfu lacks are
		 * sent first; then each one's oldest queued run starts, one at a time per automation, once
		 * Checkfu holds the version it is pinned to; runs started are followed until they end; and
		 * runs of one turned off stop.
		 */
		work: (): Work => {
			const twins = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					digest: Schema.String,
					checkfuId: Schema.NullOr(Schema.String),
					copiesGone: Schema.Int,
					definition: Schema.fromJsonString(Definition),
					policies: Schema.fromJsonString(Policies),
					next: Schema.NullOr(Schema.String),
					from: Schema.NullOr(Schema.String),
				}),
				`SELECT automations.id, automations.title, ${SENT_NEXT} AS digest,
					${ofNext("run.id")} AS next, ${ofNext("was.checkfu_run")} AS "from",
					automations.checkfu_id AS checkfuId, automations.copies_gone AS copiesGone,
					automation_versions.definition, automations.policies
				FROM automations
				JOIN automation_versions ON automation_versions.automation = automations.id
					AND automation_versions.number = automations.live
				WHERE automations.turned_on = 1 AND automations.archived = 0
					AND automations.live_digest IS NOT NULL
					AND automations.checkfu_digest IS NOT ${SENT_NEXT}`,
			)
			// a flow with no step that needs the agent service has no twin there: kira runs it
			const send = twins
				.filter(({ definition }) => !localSafe(definition))
				.map(({ definition, policies, next, from, ...twin }) => {
					// a connection that stopped working, or a tool taken away, since it was turned on: it is
					// not sent, and so turns off in words, not at some later send
					const owner = runsAsPerson(existing(twin.id))
					const stopped = Object.entries(definition.steps).flatMap(([step, value]) => {
						const why =
							othersBotProblem(value, definition.bot, { owner, botOwner: whose.ownerOf }) ??
							(value.kind === "tool"
								? whose.toolProblem?.(
										definition.bot,
										value.connection,
										actionOfStep(value),
										value.input,
										owner,
									)
								: null)
						return why === null || why === undefined ? [] : [{ step, why }]
					})
					return {
						...twin,
						bot: definition.bot,
						person: owner,
						resumes:
							next === null || from === null ? null : { run: next, from, keyedAs: keyedAs(next) },
						translated:
							stopped.length > 0
								? { problems: stopped }
								: graphOf(definition, turnedOnOnce, tooled(definition, policies), {
										secretOf: secretsFor(owner),
									}),
					}
				})
			// the dry twin takes the dry graph of the version its next run tries, when it holds another
			const drySend = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					run: Schema.String,
					title: Schema.String,
					digest: Schema.String,
					checkfuId: Schema.NullOr(Schema.String),
					copiesGone: Schema.Int,
					definition: Schema.fromJsonString(Definition),
					only: Schema.NullOr(Schema.String),
					from: Schema.NullOr(Schema.String),
				}),
				`SELECT automations.id, run.id AS run, automations.title, was.checkfu_run AS "from",
					version.digest || ${runsAs("version.definition")} || '${DRY}' || ${ONLY} || ${RESUMES} AS digest,
					automations.dry_checkfu_id AS checkfuId, automations.copies_gone AS copiesGone,
					version.definition, run.only_step AS only
				FROM automation_runs AS run
				JOIN automations ON automations.id = run.automation
				JOIN automation_versions AS version ON version.automation = run.automation
					AND version.number = run.version
				LEFT JOIN automation_runs AS was ON was.id = ${RETRIES}
				WHERE run.state = 'queued' AND run.dry = 1 AND ${ROOM}
					AND automations.archived = 0
					AND automations.dry_sent IS NOT version.digest || ${runsAs("version.definition")} || '${DRY}' || ${ONLY} || ${RESUMES}`,
			)
				.filter(({ definition }) => !localSafe(definition))
				.map(({ definition, only, from, ...twin }) => ({
					...twin,
					resumes: from === null ? null : { run: twin.run, from, keyedAs: keyedAs(twin.run) },
					bot: definition.bot,
					translated: graphOf(
						only === null ? definition : upTo(definition, only),
						turnedOnOnce,
						{},
						{
							dry: true,
						},
					),
				}))
			const start = rows(
				sql,
				Schema.Struct({
					...RunRow.fields,
					checkfuId: Schema.String,
					input: Schema.NullOr(Schema.String),
				}),
				`SELECT run.id, run.automation, run.number, run.version, run.cause, run.trigger_key AS triggerKey,
					run.for_person AS forPerson, run.outside, run.dry, run.result, run.only_step AS only, run.budget, run.spent,
					run.depth, run.state,
					run.ended_how AS endedHow, run.why, run.created_at AS createdAt, run.started_at AS startedAt,
					run.ended_at AS endedAt, 0 AS inKira, run.input, run.waiting_on AS waitingOn,
					run.stop_by AS stopBy, run.filtered_at AS filteredAt, run.had_from AS "from",
					CASE run.dry WHEN 1 THEN automations.dry_checkfu_id ELSE automations.checkfu_id END AS checkfuId
				FROM automation_runs AS run
				JOIN automations ON automations.id = run.automation
				WHERE run.state = 'queued' AND ${ROOM}
					AND ((run.dry = 0 AND automations.turned_on = 1 AND automations.checkfu_id IS NOT NULL
							AND automations.checkfu_digest = ${SENT} || ${RESUMES} AND run.version = automations.live)
						OR (run.dry = 1 AND automations.archived = 0 AND automations.dry_checkfu_id IS NOT NULL
							AND automations.dry_sent = (SELECT tried.digest || ${runsAs("tried.definition")}
								FROM automation_versions AS tried
								WHERE tried.automation = run.automation AND tried.number = run.version) || '${DRY}' || ${ONLY} || ${RESUMES}))
				ORDER BY run.created_at, run.id`,
			)
			const follow = rows(
				sql,
				Schema.Struct({
					run: Schema.String,
					checkfuRun: Schema.String,
					budget: Schema.Int,
					on: Flag,
					stopBy: Schema.NullOr(Schema.String),
				}),
				`SELECT run.id AS run, run.checkfu_run AS checkfuRun, run.budget, (automations.turned_on = 1 OR run.dry = 1) AS "on",
					run.stop_by AS stopBy
				FROM automation_runs AS run
				JOIN automations ON automations.id = run.automation
				WHERE run.state IN ('running', 'waiting') AND run.checkfu_run IS NOT NULL
				ORDER BY run.started_at, run.id`,
			)
			const stopped = paused()
			const pause = stopped ? { by: settingOf(PAUSED_BY) ?? null } : null
			const LocalRow = Schema.Struct({
				examples: Schema.NullOr(Schema.fromJsonString(ActionExamples)),
				...RunRow.fields,
				definition: Schema.fromJsonString(Definition),
				input: Schema.NullOr(Schema.String),
				on: Flag,
				stopBy: Schema.NullOr(Schema.String),
			})
			const localSelect = `SELECT run.examples,run.id, run.automation, run.number, run.version, run.cause, run.trigger_key AS triggerKey,
					run.for_person AS forPerson, run.outside, run.dry, run.result, run.only_step AS only, run.budget, run.spent,
					run.depth, run.state, run.ended_how AS endedHow, run.why, run.created_at AS createdAt,
					run.started_at AS startedAt, run.ended_at AS endedAt, run.started_at IS NOT NULL AS inKira,
					run.input, run.stop_by AS stopBy, run.waiting_on AS waitingOn, run.filtered_at AS filteredAt, run.had_from AS "from",
					version.definition, (automations.turned_on = 1 OR run.dry = 1) AS "on"
				FROM automation_runs AS run
				JOIN automations ON automations.id = run.automation
				JOIN automation_versions AS version ON version.automation = run.automation
					AND version.number = run.version
				WHERE run.checkfu_run IS NULL AND `
			const local = [
				...rows(
					sql,
					LocalRow,
					`${localSelect} run.state IN ('running', 'waiting') ORDER BY run.started_at, run.id`,
				).map((each) => ({ ...each, fresh: false })),
				...(stopped
					? []
					: rows(
							sql,
							LocalRow,
							`${localSelect} run.state = 'queued' AND ${ROOM}
								AND ((run.dry = 0 AND automations.turned_on = 1 AND run.version = automations.live)
									OR (run.dry = 1 AND automations.archived = 0))
							ORDER BY run.created_at, run.id`,
						).map((each) => ({ ...each, fresh: true }))),
			].flatMap(({ definition, input, on, stopBy, fresh, examples, ...run }) =>
				localSafe(definition)
					? [
							{
								examples,
								run: runFrom({ ...run, stopBy }),
								definition: run.only === null ? definition : upTo(definition, run.only),
								input,
								life: fresh
									? ({ _tag: "Fresh" } as const)
									: workLifeOf({ on: on === 1, stopBy }, pause),
							},
						]
					: [],
			)
			return {
				local,
				paused: stopped,
				send,
				drySend: stopped ? [] : drySend,
				// while automations are paused, queued runs wait
				start: (stopped ? [] : start).map(({ checkfuId, input, ...run }) => ({
					run: runFrom(run),
					checkfuId,
					input,
				})),
				follow: follow.map(({ on, stopBy, ...each }) => ({
					...each,
					life: workLifeOf({ on: on === 1, stopBy }, pause),
				})),
				unstopped: rows(
					sql,
					Schema.Struct({ run: Schema.String, checkfuRun: Schema.String, since: Schema.Int }),
					"SELECT run, checkfu_run AS checkfuRun, since FROM host_runs_to_stop ORDER BY since, checkfu_run",
				),
			}
		},

		/**
		 * A run waits at a step for a person's yes, showing what Checkfu will send. The question is
		 * asked once for each step and visit, of the run's person alone (only their inbox shows it),
		 * under the automation's bot. The yes is for that exact input: the approval holds its digest, and an input
		 * that changed withdraws the question and asks a new one. Answers what became of it: approved,
		 * declined (a no), expired (no answer in time, which fails the run), or undefined while it
		 * waits or once its answer went to Checkfu.
		 */
		yesFor: (
			run: string,
			wait: {
				readonly node: string
				readonly visit: number
				readonly message: string
				/** the at-once branch that waits: each asks its own question, beside the others' */
				readonly branch?: string
			},
			at: number,
		): "approved" | "declined" | "expired" | undefined => {
			const known = runOf(run)
			const life = lifeOf(run)
			if (known === undefined || life === undefined || life._tag === "Ended") {
				return undefined
			}
			const input = digestOf(wait.message)
			if (wait.branch !== undefined) {
				// its question is known by its own name alone: one branch's never takes another's place
				const id = `${stepAskPrefix(run)}${wait.node}_${wait.visit}_${wait.branch}_${input}`
				if (approvals.get(id) !== undefined) {
					return answerTo(known, id, wait.node, at)
				}
				askOfStep(known, { ...wait, id, input }, at)
				return undefined
			}
			const yes = yesOf(run)
			const here = yes !== null && yes.step === wait.node && yes.visit === wait.visit
			if (yes !== null) {
				switch (yes._tag) {
					case "Sent":
						if (here) {
							return undefined
						}
						break
					case "Asked":
						if (here && yes.input === input) {
							return answerTo(known, yes.approval, wait.node, at)
						}
						// another step, or this one asked about a different input: that yes is not for this one
						approvals.settle(yes.approval, "withdrawn", null, at, "The step's input changed.")
						break
				}
			}
			const id = `${stepAskPrefix(run)}${wait.node}_${wait.visit}_${input}`
			askOfStep(known, { ...wait, id, input }, at)
			setYes(run, { _tag: "Asked", approval: id, step: wait.node, visit: wait.visit, input })
			return undefined
		},

		/**
		 * When the yes a run waits for next needs looking at, read only: now when none is asked yet or
		 * it is answered, else the sooner of its expiry and the time a long wait is told; none for a
		 * run that waits for no yes.
		 */
		yesDue: (run: string, at: number): number | undefined => {
			const yes = yesOf(run)
			if (yes === null || yes._tag === "Sent") {
				return at
			}
			const life = approvals.life(yes.approval, at)
			if (life === undefined || life._tag === "Settled") {
				return at
			}
			// the time a long wait is told, while it is still ahead; after it, only the expiry, or the
			// clock would be due at once, over and over, until the yes expires
			const since = approvals.get(yes.approval)?.askedAt ?? at
			const told = since + WAITING_LONG
			return told > at ? Math.min(life.until, told) : life.until
		},

		/** The run another automation's step started for this one, if it has been admitted. */
		childOf: (parent: string, step: string, visit: number): AutomationRun | undefined => {
			const kept = rows(
				sql,
				Schema.Struct({ run: Schema.NullOr(Schema.String) }),
				"SELECT run FROM automation_triggers WHERE key = ?",
				`${CHILD}${parent}:${step}:${visit}`,
			)[0]
			return kept?.run === null || kept?.run === undefined ? undefined : runOf(kept.run)
		},

		/**
		 * The answer to the yes a run waited for went to Checkfu: it is never asked or sent again. A
		 * branch's is kept by its question alone, and the host takes the same answer twice.
		 */
		yesSent: (
			run: string,
			wait: { readonly node: string; readonly visit: number; readonly branch?: string },
		) => {
			if (wait.branch === undefined) {
				setYes(run, { _tag: "Sent", step: wait.node, visit: wait.visit })
			}
		},

		/** Whether automations are paused in Workspace settings. */
		paused,

		/**
		 * The pause as history tells it: who paused and when, and how many runs going it stopped for
		 * them since. While not paused, who last let them go again, if anyone.
		 */
		pausing: (): Pause => {
			if (!paused()) {
				return { _tag: "Running" }
			}
			const by = settingOf(PAUSED_BY)
			const at = Number(settingOf(PAUSED_AT) ?? 0)
			const stopped =
				by === undefined
					? 0
					: (rows(
							sql,
							Schema.Struct({ count: Schema.Int }),
							`SELECT COUNT(*) AS count FROM changes
							WHERE type = 'automation_run' AND field = 'ended_how' AND by = ? AND on_behalf = ? AND at >= ?`,
							AUTOMATIONS,
							by,
							at,
						)[0]?.count ?? 0)
			return { _tag: "Paused", by: by ?? null, at: by === undefined ? null : at, stopped }
		},

		/**
		 * Pauses every automation, or lets them go again, by a person. It turns none on or off. While
		 * paused nothing is admitted, runs going are stopped, uncounted, and queued ones wait. Any
		 * member may: it is a stop button, so unlike turning one automation on it is not
		 * kept to the person each runs as.
		 */
		pause: (on: boolean, actor: Actor, key: string): boolean => {
			records.once(key, () => {
				personOnly("PauseAutomations", actor)
				const kept: ReadonlyArray<readonly [string, string]> = [
					[PAUSED_SETTING, on ? "1" : "0"],
					[PAUSED_BY, actor.by],
					[PAUSED_AT, String(actor.at)],
				]
				for (const [name, value] of kept) {
					sql.run(
						"INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
						name,
						value,
					)
				}
				return on ? "paused" : "going"
			})
			return paused()
		},
	}
}
