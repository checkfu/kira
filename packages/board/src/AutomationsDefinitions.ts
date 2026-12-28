import { nextCome } from "./AutomationDates.ts"
import {
	Definition,
	ERROR_LIMIT,
	Policies,
	outwardOf,
	startingPolicies,
} from "./AutomationDefinition.ts"
import type { Trigger } from "./AutomationDefinition.ts"
import { graphOf } from "./AutomationGraph.ts"
import { localSafe } from "./AutomationLocal.ts"
import { makeRunHistory } from "./AutomationHistory.ts"
import { makeStepOutputs } from "./AutomationOutputs.ts"
import { queueMostOf } from "./AutomationPace.ts"
import { EndedHow, HOOK_OVERLAP } from "./AutomationRunTypes.ts"
import type { Backlog } from "./AutomationRunTypes.ts"
import { scheduleEnded, slotsOf } from "./AutomationSchedule.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { openProject } from "./ProjectOpen.ts"
import { Flag, any, rows } from "./Sql.ts"
import type { Value } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { Schema } from "effect"
import type {
	Automation,
	AutomationField,
	AutomationGlance,
	AutomationVersion,
	DraftSaved,
} from "./AutomationRecord.ts"
import {
	AUTOMATIONS,
	DAY,
	NewAutomation,
	VERSION,
	VersionRow,
	automationOf,
	SELECT_WITH_LIVE_ON,
	RowWithLiveOn,
	monthOf,
	standingOf,
	versionOn,
} from "./AutomationRecord.ts"
import type { AutomationsCore } from "./AutomationsCore.ts"

export const automationsDefinitions = (core: AutomationsCore) => {
	const {
		read,
		existing,
		tooled,
		runsAsPerson,
		matchingNow,
		version,
		cannotStart,
		turned,
		secretsFor,
		turnedOnOnce,
		saveVersion,
		checked,
		checkAgain,
		doesWork,
		offered,
		stopQueued,
		sql,
		records,
		notices,
		whose,
	} = core
	/** One address made: the one before keeps working for HOOK_OVERLAP, then not. */
	const madeHook = (id: string, secretDigest: string, actor: Actor, key: string): boolean => {
		if (existing(id).archived) {
			throw refusal("Archived")
		}
		sql.run(
			"UPDATE automation_hooks SET retired_at = ? WHERE automation = ? AND retired_at IS NULL",
			actor.at,
			id,
		)
		sql.run(
			"INSERT INTO automation_hooks (automation, secret_digest, created_at) VALUES (?, ?, ?)",
			id,
			secretDigest,
			actor.at,
		)
		records.set("automation", id, "hook_made_at", actor.at, actor, key)
		return true
	}
	return {
		get: read,

		callers: (child: string) => {
			const matches = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					version: Schema.Int,
					steps: Schema.fromJsonString(Schema.Array(Schema.String)),
					total: Schema.Int,
				}),
				`SELECT a.id, a.title, a.live AS version, json_group_array(step.key ORDER BY step.key) AS steps, count(*) OVER () AS total
				FROM automations a JOIN automation_versions v ON v.automation=a.id AND v.number=a.live
				JOIN json_each(v.definition, '$.steps') step
				WHERE a.archived=0 AND a.turned_on=1 AND a.id<>?
				AND json_extract(step.value, '$.kind')='sub' AND json_extract(step.value, '$.automation')=?
				GROUP BY a.id ORDER BY a.title COLLATE NOCASE,a.id LIMIT 20`,
				child,
				child,
			)
			return {
				count: matches[0]?.total ?? 0,
				parents: matches.map(({ total: _, ...parent }) => parent),
			}
		},

		version,

		/** Automations, the newest first; archived ones only when asked for. */
		/** What each step of a run kira runs itself took in and gave back. */
		outputs: makeStepOutputs(sql),
		history: makeRunHistory(sql),

		list: (archived = false): ReadonlyArray<Automation> =>
			rows(
				sql,
				RowWithLiveOn,
				`${SELECT_WITH_LIVE_ON} WHERE archived = ? ORDER BY created_at DESC, id LIMIT 500`,
				archived ? 1 : 0,
			).map((row) => automationOf(row)),

		/**
		 * Each automation not archived at a glance, or with `archived` each archived one: its bot,
		 * last run, next run and spend today.
		 */
		glances: (at: number, archived = false): ReadonlyArray<AutomationGlance> => {
			const today = at - (at % DAY)
			return rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					definition: Schema.NullOr(Schema.fromJsonString(Definition)),
					on: Flag,
					lastSlot: Schema.NullOr(Schema.Int),
					queueDue: Schema.NullOr(Schema.Int),
					queueAsked: Schema.NullOr(Schema.Int),
					lastNumber: Schema.NullOr(Schema.Int),
					lastHow: Schema.NullOr(EndedHow),
					lastAt: Schema.NullOr(Schema.Int),
					spentToday: Schema.Int,
					spentMonth: Schema.Int,
					lastTestAt: Schema.NullOr(Schema.Int),
					madeByBot: Schema.NullOr(Schema.String),
				}),
				`SELECT a.id, v.definition, a.turned_on AS "on", a.last_slot AS lastSlot,
					a.queue_due AS queueDue, a.queue_asked AS queueAsked,
					last.number AS lastNumber, last.ended_how AS lastHow, last.ended_at AS lastAt,
					(SELECT COALESCE(SUM(spent), 0) FROM automation_runs
						WHERE automation = a.id AND created_at >= ?) AS spentToday,
					(SELECT COALESCE(SUM(spent), 0) FROM automation_runs
						WHERE automation = a.id AND created_at >= ?) AS spentMonth,
					(SELECT MAX(ended_at) FROM automation_runs
						WHERE automation = a.id AND state = 'ended' AND dry = 1) AS lastTestAt,
					a.made_by_bot AS madeByBot
				FROM automations AS a
				LEFT JOIN automation_versions AS v ON v.automation = a.id AND v.number = COALESCE(a.live, a.latest)
				LEFT JOIN automation_runs AS last ON last.id = (SELECT id FROM automation_runs
					WHERE automation = a.id AND state = 'ended' AND dry = 0 ORDER BY created_at DESC, id DESC LIMIT 1)
				WHERE a.archived = ?
				ORDER BY a.created_at DESC, a.id LIMIT 500`,
				today,
				monthOf(at),
				archived ? 1 : 0,
			).map((row) => {
				const trigger = row.definition?.trigger
				const nextRunAt = !row.on
					? null
					: trigger?.kind === "schedule"
						? (slotsOf(trigger)(row.lastSlot ?? 0, at) ?? null)
						: trigger?.kind === "queue"
							? (row.queueDue ?? (row.queueAsked === null ? at : null))
							: trigger?.kind === "date"
								? nextCome(sql, trigger, Math.max(row.lastSlot ?? 0, at))
								: null
				return {
					id: row.id,
					bot: row.definition?.bot ?? null,
					lastRun:
						row.lastNumber === null || row.lastHow === null || row.lastAt === null
							? null
							: { number: row.lastNumber, endedHow: row.lastHow, at: row.lastAt },
					nextRunAt,
					spentToday: row.spentToday,
					spentMonth: row.spentMonth,
					trigger: trigger?.kind ?? null,
					lastTestAt: row.lastTestAt,
					local: row.definition !== null && localSafe(row.definition),
					madeByBot: row.madeByBot,
				}
			})
		},

		/** Its versions, the newest first. */
		versions: (id: string): ReadonlyArray<AutomationVersion> =>
			rows(
				sql,
				VersionRow,
				`${VERSION} WHERE automation = ? ORDER BY number DESC LIMIT 100`,
				id,
			).map((row) => ({ ...row, outside: row.outside === 1 })),

		/** The person it acts and spends as. */
		runsAs: runsAsPerson,

		/**
		 * The policies the live version was turned on with: the ask-before-send choice of each
		 * outward step. Never turned on, it answers the starting ones of the version a reader sees.
		 */
		policies: (id: string): Policies => {
			const read = rows(
				sql,
				Schema.Struct({
					policies: Schema.NullOr(Schema.String),
					definition: Schema.NullOr(Schema.fromJsonString(Definition)),
				}),
				`SELECT automations.policies, automation_versions.definition
				FROM automations
				LEFT JOIN automation_versions ON automation_versions.automation = automations.id
					AND automation_versions.number = COALESCE(automations.live, automations.latest)
				WHERE automations.id = ?`,
				id,
			)[0]
			if (read === undefined) {
				return {}
			}
			const kept = read.policies === null ? null : (JSON.parse(read.policies) as unknown)
			if (kept !== null && Schema.is(Policies)(kept)) {
				return kept
			}
			return read.definition === null ? {} : startingPolicies(read.definition)
		},

		/** Cents its runs have spent since the first of this month, UTC. */
		spentMonth: (id: string, at: number): number =>
			rows(
				sql,
				Schema.Struct({ spent: Schema.Int }),
				`SELECT COALESCE(SUM(spent), 0) AS spent FROM automation_runs
				WHERE automation = ? AND created_at >= ?`,
				id,
				monthOf(at),
			)[0]?.spent ?? 0,

		/** Makes an automation with no draft yet, off. Sent again with the same key, it answers the one made. */
		create: (given: NewAutomation, actor: Actor, key: string): Automation =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewAutomation)(given)) {
						throw refusal("BadInput")
					}
					if (any(sql, "SELECT 1 FROM automations WHERE id = ?", given.id)) {
						throw refusal("IdTaken")
					}
					const project = given.project ?? null
					if (project !== null) {
						openProject(sql, project, "There is no project like that.")
					}
					const description = given.description ?? ""
					sql.run(
						`INSERT INTO automations (id, title, description, project, created_by, created_at, updated_at, made_by_bot)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
						given.id,
						given.title,
						description,
						project,
						actor.by,
						actor.at,
						actor.at,
						given.madeByBot ?? null,
					)
					records.created(
						"automation",
						given.id,
						{ title: given.title, description, project },
						actor,
						key,
					)
					if (given.definition !== undefined) {
						// its own line in the same write: a change's key names one line
						saveVersion(given.id, 0, given.definition, actor, `${key}:first`, given.copyOf)
					}
					return given.id
				}),
			),

		/** Renames, describes, names a project, or puts it away or back; see `Records.edit`. */
		edit: (
			id: string,
			field: AutomationField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Automation =>
			existing(
				records.once(key, () => {
					records.edit("automation", id, field, was, to, actor, key)
					if (field === "archived" && to === true) {
						// put away, there is nothing to turn on again or to take over
						notices.automationPast(id, ["automation_off", "triggers_dropped", "automation_offered"])
					}
					return id
				}),
			),

		/**
		 * Saves a new draft: the next version, from the one the writer read (`was`). A bot may save
		 * one; what an untrusted bot saves is marked outside. The live version is left as it is.
		 */
		saveDraft: (
			id: string,
			was: number,
			asked: Definition,
			actor: Actor,
			key: string,
		): DraftSaved => {
			let saved: DraftSaved | undefined
			records.once(key, () => {
				saved = saveVersion(id, was, asked, actor, key)
				return id
			})
			if (saved !== undefined) {
				return saved
			}
			// sent again with the same key: the version that key saved
			const automation = existing(id)
			const kept = version(id, automation.latest)
			return {
				from: Math.max(0, automation.latest - 1),
				to: automation.latest,
				digest: kept?.digest ?? "",
				problems: kept?.problems ?? [],
				// sent again makes no version, so no address came of it either
				address: null,
			}
		},

		/**
		 * Turns the newest version on, as the person saw it: refused as Changed if a newer one was
		 * saved since (`was` and `digest` are what they were shown), and while it has problems. A
		 * person alone, and it runs as them: a version that runs as someone else is turned on with
		 * `as`, a bot of theirs, which saves the same steps as the next version, on that bot. It is
		 * theirs from then on, and the one it ran as until then is told. Its runs are for them, and
		 * each outward step follows the policy they picked.
		 */
		turnOn: (
			id: string,
			was: number,
			digest: string,
			policies: Policies,
			actor: Actor,
			key: string,
			backlog?: Backlog,
		): Automation =>
			existing(
				records.once(key, () => {
					personOnly("TurnOnAutomation", actor)
					const automation = existing(id)
					if (automation.archived) {
						throw refusal("Archived")
					}
					if (was !== automation.latest || digest !== automation.latestDigest) {
						throw refusal("Changed")
					}
					const asked = version(id, was)
					if (asked === undefined) {
						throw refusal("NotFound")
					}
					if (asked.problems.length > 0) {
						throw refusal("NotAllowedHere", "Fix its problems before turning it on.")
					}
					const before = runsAsPerson(automation)
					const me = emailOf(actor.by)
					const shown = asked
					// it is theirs from then on: what its steps ask must be theirs, as its problems said
					const mine = checked(id, shown.definition, me)
					if (mine.length > 0) {
						throw refusal(
							"NotAllowedHere",
							mine.map(({ step, why }) => (step === null ? why : `${step}: ${why}`)).join(" "),
						)
					}
					const never = cannotStart(shown.definition)
					if (never !== null) {
						throw refusal("NotAllowedHere", never)
					}
					if (!Schema.is(Policies)(policies)) {
						throw refusal("BadInput")
					}
					// a policy for each outward step, and none for anything else
					const outward = new Set(outwardOf(shown.definition).map((each) => each.step))
					const picked = tooled(shown.definition, {
						...startingPolicies(shown.definition),
						...policies,
					})
					if (Object.keys(picked).some((step) => !outward.has(step))) {
						throw refusal("BadInput", "A policy names a step that doesn't reach outside.")
					}
					// a yes before a step is a step too: what was picked may be more than can be sent
					const sent = localSafe(shown.definition)
						? null
						: graphOf(shown.definition, turnedOnOnce, picked, {
								secretOf: secretsFor(emailOf(actor.by)),
							})
					if (sent !== null && "problems" in sent) {
						throw refusal(
							"NotAllowedHere",
							sent.problems
								.map(({ step, why }) => (step === null ? why : `${step}: ${why}`))
								.join(" "),
						)
					}
					sql.run(
						`UPDATE automations SET live_digest = ?, turned_on_by = ?, policies = ?, error_limit = ?,
							errors_in_row = 0, last_slot = MAX(COALESCE(last_slot, 0), ?) WHERE id = ?`,
						shown.digest,
						actor.by,
						JSON.stringify(picked),
						shown.definition.errorLimit ?? ERROR_LIMIT,
						// a schedule starts from now: the slots before it was turned on never run
						actor.at,
						id,
					)
					if (shown.definition.trigger.kind === "queue") {
						const waiting = matchingNow(id, shown.definition.trigger, actor.at)
						// a backlog larger than the waiting cap is left unless the person asks for it
						const choice =
							backlog ?? (waiting.count() > queueMostOf(shown.definition) ? "only_new" : "work")
						if (choice === "only_new") {
							waiting.skip()
						}
						sql.run(
							"UPDATE automations SET queue_asked = ?, queue_due = NULL WHERE id = ?",
							choice === "only_new" ? actor.at : null,
							id,
						)
					}
					records.set("automation", id, "live", shown.number, actor, key)
					notices.automationPast(id, ["triggers_dropped"])
					if (automation.live === null) {
						// a draft that runs this one waited for it to be turned on once
						checkAgain(`"automation":${JSON.stringify(id)}`)
					}
					if (!automation.on) {
						turned(id, true, actor, `${key}:on`)
					}
					// whoever it was offered to: it is theirs now, or another's
					notices.automationPast(
						id,
						["automation_offered"],
						automation.on && before === me ? { person: me } : {},
					)
					notices.automationPast(id, ["automation_taken"], { person: me })
					if (automation.live !== null && before !== me) {
						notices.fromAutomation(
							{
								person: before,
								automation: id,
								reason: "automation_taken",
								why: `${whose.nameOf(me)} turned it on with a bot of their own: it acts and spends as them now, not as you.`,
								key: `taken:${key}`,
							},
							actor.at,
						)
					}
					return id
				}),
			),

		/** Turns it off: nothing new runs. Anyone who may write, or the board itself. */
		turnOff: (id: string, actor: Actor, key: string): Automation =>
			existing(
				records.once(key, () => {
					if (existing(id).on) {
						turned(id, false, actor, key)
					}
					return id
				}),
			),

		/**
		 * Turns the newest version on as a bot's act made it, for the person the bot acts for. A
		 * deliberate exception to "only a person turns a version on": a bot that set the automation
		 * from its chat turns it on at once, for its person, who can turn it off as anyone can. It
		 * carries no policy of its own: what the bot wrote has no step that reaches outside.
		 * Only a version the bot itself wrote, and nothing in it but a schedule trigger and chat
		 * steps, is turned on this way: one a person wrote, or one a bot wrote that reaches outside,
		 * waits for a person to turn it on — else a bot coming back would turn on its person's
		 * changes as its person.
		 */
		turnOnMadeByBot: (id: string, forPerson: string, actor: Actor, key: string): Automation =>
			existing(
				records.once(key, () => {
					const automation = existing(id)
					if (automation.archived) {
						throw refusal("Archived")
					}
					const asked = version(id, automation.latest)
					if (asked === undefined) {
						throw refusal("NotFound")
					}
					if (
						asked.by !== actor.by ||
						asked.definition.trigger.kind !== "schedule" ||
						Object.values(asked.definition.steps).some((step) => step.kind !== "chat")
					) {
						throw refusal(
							"NotAllowedHere",
							"A person must turn this version on: a bot turns on only the version it wrote itself, and only a schedule whose steps are messages to a bot.",
						)
					}
					if (asked.problems.length > 0) {
						throw refusal(
							"NotAllowedHere",
							`Fix its problems before it can run: ${asked.problems
								.map(({ step, why }) => (step === null ? why : `${step}: ${why}`))
								.join(" ")}`,
						)
					}
					const me = emailOf(forPerson)
					const mine = checked(id, asked.definition, me)
					if (mine.length > 0) {
						throw refusal(
							"NotAllowedHere",
							mine.map(({ step, why }) => (step === null ? why : `${step}: ${why}`)).join(" "),
						)
					}
					const never = cannotStart(asked.definition)
					if (never !== null) {
						throw refusal("NotAllowedHere", never)
					}
					// Resuming a running version must leave any due slot and its failure count alone.
					if (
						automation.on &&
						automation.live === asked.number &&
						runsAsPerson(automation) === me
					) {
						return id
					}
					const picked = tooled(asked.definition, startingPolicies(asked.definition))
					sql.run(
						`UPDATE automations SET live_digest = ?, turned_on_by = ?, policies = ?, error_limit = ?,
							errors_in_row = 0, last_slot = MAX(COALESCE(last_slot, 0), ?) WHERE id = ?`,
						asked.digest,
						me,
						JSON.stringify(picked),
						asked.definition.errorLimit ?? ERROR_LIMIT,
						// a schedule starts from now: the slots before it was turned on never run
						actor.at,
						id,
					)
					records.set("automation", id, "live", asked.number, actor, key)
					if (!automation.on) {
						turned(id, true, actor, `${key}:on`)
					}
					return id
				}),
			),

		/** Runs a few acts of automations as one change: a turn-on refused in it leaves nothing behind. */
		atomically: <A>(work: () => A): A => sql.atomically(work),

		/** How many automations a bot made from its chat and keeps: what TaskAdd is held to. */
		countOfBot: (bot: string): number =>
			rows(
				sql,
				Schema.Struct({ count: Schema.Int }),
				"SELECT count(*) AS count FROM automations WHERE made_by_bot = ? AND archived = 0",
				bot,
			)[0]?.count ?? 0,

		/**
		 * The automations a bot made from its chat, in one read: its title, the words of its chat
		 * step, its schedule whole (TaskChange rewrites it), whether it is on, and when it is next
		 * due. What whoami answers, instead of a page of glances and each one's versions.
		 */
		ofBot: (
			bot: string,
			at: number,
		): ReadonlyArray<{
			readonly id: string
			readonly title: string
			readonly prompt: string
			/** the model its chat step runs on, where that is not its bot's */
			readonly model?: string
			readonly on: boolean
			readonly runsAs: string
			readonly trigger: Trigger | null
			readonly ended?: true
			readonly next: string | null
		}> =>
			rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					prompt: Schema.NullOr(Schema.String),
					on: Flag,
					live: Schema.NullOr(Schema.Int),
					errorsInRow: Schema.Int,
					runsAs: Schema.NullOr(Schema.String),
					definition: Schema.NullOr(Schema.fromJsonString(Definition)),
					lastSlot: Schema.NullOr(Schema.Int),
				}),
				`SELECT a.id, a.title,
					json_extract(v.definition, '$.steps.chat.prompt') AS prompt,
					a.turned_on AS "on", a.live, a.errors_in_row AS errorsInRow,
					json_extract(v.definition, '$.bot') AS runsAs, v.definition,
					a.last_slot AS lastSlot
				FROM automations AS a
				LEFT JOIN automation_versions AS v ON v.automation = a.id AND v.number =
					CASE WHEN a.turned_on = 0 AND EXISTS (
						SELECT 1 FROM automation_versions d WHERE d.automation = a.id
							AND d.number = a.latest AND d.by = a.made_by_bot
					) THEN a.latest ELSE COALESCE(a.live, a.latest) END
				WHERE a.made_by_bot = ? AND a.archived = 0
				ORDER BY a.created_at DESC, a.id LIMIT 100`,
				bot,
			).map((row) => {
				const trigger = row.definition?.trigger
				const said = row.definition?.steps["chat"]
				const on =
					versionOn(
						standingOf({
							on: row.on === 1,
							live: row.live,
							errorsInRow: row.errorsInRow,
							archived: false,
						}),
						row.live,
					) !== null
				const nextRunAt =
					!on || trigger?.kind !== "schedule"
						? null
						: (slotsOf(trigger)(row.lastSlot ?? 0, at) ?? null)
				return {
					id: row.id,
					title: row.title,
					prompt: row.prompt ?? "",
					...(said?.kind === "chat" && said.model !== undefined ? { model: said.model } : {}),
					on,
					runsAs: row.runsAs ?? "",
					trigger: trigger ?? null,
					...(trigger?.kind === "schedule" && scheduleEnded(trigger.through, trigger.timezone, at)
						? { ended: true as const }
						: {}),
					next: nextRunAt === null ? null : new Date(nextRunAt).toISOString(),
				}
			}),

		/**
		 * Asks a member to take it over: they are told, and nothing else changes. It goes on as it was
		 * until they turn it on with a bot of theirs, which is their yes; until then there is nothing
		 * to call back.
		 */
		handOver: (id: string, to: string, actor: Actor, key: string): void => {
			personOnly("TurnOnAutomation", actor)
			const automation = existing(id)
			const person = emailOf(to)
			if (automation.archived) {
				throw refusal("Archived")
			}
			if (!doesWork(person)) {
				throw refusal("NotFound", "There is no member with that address.")
			}
			if (automation.live !== null && person === runsAsPerson(automation)) {
				throw refusal("NotAllowedHere", `It runs as ${whose.nameOf(person)} already.`)
			}
			offered(
				id,
				person,
				`${whose.nameOf(emailOf(actor.by))} asks you to take it over.`,
				actor.at,
				key,
			)
		},

		/**
		 * A member is gone, or may only look now (`why` says which): each automation that is on and runs as them turns off, since its bot is
		 * disconnected, and the member named, if one is, takes it over if they want it.
		 */
		personGone: (
			gone: { readonly email: string; readonly name: string },
			why: string,
			to: string | null,
			actor: Actor,
			key: string,
		): void => {
			if (to !== null && !doesWork(emailOf(to))) {
				throw refusal("NotFound", "There is no member with that address to hand automations to.")
			}
			for (const { id } of rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM automations WHERE turned_on = 1 ORDER BY created_at, id",
			)) {
				if (runsAsPerson(existing(id)) !== emailOf(gone.email)) {
					continue
				}
				const { name } = gone
				turned(id, false, actor, `${key}:automation:${id}`)
				stopQueued(id, `${name}, whom it ran as, ${why}.`, actor.at)
				if (to !== null) {
					offered(
						id,
						emailOf(to),
						`${name}, whom it ran as, ${why}, so it is off.`,
						actor.at,
						`${key}:${id}`,
					)
				}
			}
		},
		/**
		 * A person's secrets changed: the newest version of each automation that runs as them and
		 * names one is looked at again, so a draft that waited for a secret can be turned on once it
		 * is added, and says what is missing once it is taken away.
		 */
		secretsMoved: (person: string): void => {
			checkAgain("secrets.")
		},

		/**
		 * A new webhook address for it, by a person: the digest of its secret is kept, never the
		 * secret. The address before keeps working for HOOK_OVERLAP, then not. Answers whether this
		 * key made it now: sent again, the address is not made twice, and is never shown again.
		 */
		makeHook: (id: string, secretDigest: string, actor: Actor, key: string): boolean => {
			let made = false
			records.once(key, () => {
				personOnly("MakeAutomationHook", actor)
				made = madeHook(id, secretDigest, actor, key)
				return id
			})
			return made
		},

		/**
		 * The address a webhook draft is first saved with, made only where none was made yet: the
		 * page no longer makes one just by being opened, so opening cannot retire an address a
		 * pasted link still works by. A person alone makes one; a bot's save leaves the making to
		 * the person who turns it on. Answers whether this key made one now: sent again, nothing is
		 * made twice, and what was made is never shown again.
		 */
		makeHookIfNone: (id: string, secretDigest: string, actor: Actor, key: string): boolean => {
			let made = false
			records.once(key, () => {
				if (existing(id).hookMadeAt !== null) {
					return id
				}
				personOnly("MakeAutomationHook", actor)
				made = madeHook(id, secretDigest, actor, key)
				return id
			})
			return made
		},

		/** The digests of its addresses that work at this moment: the newest, and one just retired. */
		hookDigests: (id: string, at: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ digest: Schema.String }),
				`SELECT secret_digest AS digest FROM automation_hooks
				WHERE automation = ? AND (retired_at IS NULL OR retired_at > ?)`,
				id,
				at - HOOK_OVERLAP,
			).map((row) => row.digest),

		/**
		 * The live version's trigger: what its address starts, and how a delivery to it must be
		 * signed. Null while nothing is live: a draft's webhook takes nothing yet.
		 */
		triggerOf: (id: string): Trigger | null => {
			const automation = existing(id)
			return automation.live === null
				? null
				: (version(id, automation.live)?.definition.trigger ?? null)
		},

		/**
		 * The newest version's trigger: what a delivery is checked by while the automation is being
		 * tested — the draft's check, not the live one's — and what its webhook start is. Null
		 * before any version.
		 */
		latestTriggerOf: (id: string): Trigger | null =>
			version(id, existing(id).latest)?.definition.trigger ?? null,

		/**
		 * Why it is off, when it turned itself off after it was last turned on: what it told its
		 * person. Null while it is on, or when a person turned it off.
		 */
		offWhy: (id: string): string | null => {
			if (existing(id).on) {
				return null
			}
			const last = rows(
				sql,
				Schema.Struct({ by: Schema.String }),
				`SELECT by FROM changes WHERE type = 'automation' AND record = ? AND field = 'turned_on'
				ORDER BY seq DESC LIMIT 1`,
				id,
			)[0]
			if (last?.by !== AUTOMATIONS) {
				return null
			}
			return (
				rows(
					sql,
					Schema.Struct({ why: Schema.String }),
					`SELECT why FROM notice_causes WHERE source_type = 'automation' AND source = ?
					AND reason = 'automation_off' AND why IS NOT NULL ORDER BY at DESC, seq DESC LIMIT 1`,
					id,
				)[0]?.why ?? null
			)
		},
	}
}
