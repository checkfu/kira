import { cardOf, STEP_HELD, stepAskPrefix } from "./Approvals.ts"
import type { Approvals } from "./Approvals.ts"
import { WAITED_USUAL } from "./ApprovalsWaiting.ts"
import {
	BY_HAND,
	Definition,
	EVENT_TEXT_MOST,
	SAMPLES_READ,
	allConditionsOf,
	an,
	asKept,
	conditionsOf,
	eventProblems,
	holdsAll,
	ofRecordOnly,
	problemsOf,
	startsOn,
	tableAsked,
} from "./AutomationDefinition.ts"
import type { EventCondition, EventRow, Policies, Step, Trigger } from "./AutomationDefinition.ts"
import { toolNameOf } from "./AutomationTools.ts"
import { EVENT_FACTS, EVENT_RECORDS, EventOn, heardOn, isOn } from "./AutomationEvents.ts"
import { needsHostAt, needsHostWords } from "./AutomationLocal.ts"
import { arriving, queueMostOf } from "./AutomationPace.ts"
import {
	CHAIN_MOST,
	EVENT_FIELDS,
	LifeRow,
	PAUSED_SETTING,
	QUEUE,
	RUN,
	RunFrom,
	RunRow,
	TRIGGER_KEPT,
	hadFrom,
	retryOf,
	readsOutside,
	runFrom,
	runLifeOf,
} from "./AutomationRunTypes.ts"
import type {
	Admitted,
	AutomationRun,
	Happened,
	RunLife,
	Trigger_,
	EndedHow,
} from "./AutomationRunTypes.ts"
import { NOTIFY_USUAL, WAITING_LONG, endMessage, endWords } from "./AutomationTells.ts"
import type { CannotRun } from "./Bots.ts"
import { mayReadHome, readable } from "./Channels.ts"
import { withMessageFacts, withNewMentions } from "./ChatEvents.ts"
import { aboutChange, listOf } from "./Conditions.ts"
import { fieldsOf } from "./DataTables.ts"
import { digestOf } from "./Docs.ts"
import { ISSUE_MEMBERSHIP } from "./Issues.ts"
import { prefixHere } from "./Prefixes.ts"
import { HomeType } from "./Messages.ts"
import type { NewMessage } from "./Messages.ts"
import { waitingKey } from "./Notices.ts"
import type { AutomationNoticeReason, Line, Notices } from "./Notices.ts"
import { strictest } from "./Outward.ts"
import { DOES_WORK, emailOf } from "./People.ts"
import { reposOf } from "./ProjectRepos.ts"
import { repoName } from "./Projects.ts"
import { RECORD_VIEWS, columnsIn, compileIds } from "./Questions.ts"
import type { RecordView } from "./Questions.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { cellFields, cellsMoved, cellsNamed, columnIn, columnsInWords } from "./RowEvents.ts"
import type { SecretOf } from "./SecretRefs.ts"
import { any, rows } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"
import { dayOf, personFor } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { firstSavedOutside } from "./VersionWords.ts"
import { credentialWritten, writtenOutWords } from "./WebHeaders.ts"
import { dropUnchecked } from "./WebhookVerifySecrets.ts"
import { Schema } from "effect"
import {
	ASKS,
	AUTOMATIONS,
	VERSION,
	VersionRow,
	automationOf,
	SELECT_WITH_LIVE_ON,
	RowWithLiveOn,
	automationsActor,
	canonicalText,
	chainTo,
	standingOf,
	waitsForMention,
	withAgentWords,
} from "./AutomationRecord.ts"
import type {
	Whose,
	Automation,
	AutomationVersion,
	DraftSaved,
	Standing,
} from "./AutomationRecord.ts"

/** What a message is posted on, by the id of its place. */
const HomeRow = Schema.Struct({ type: HomeType })
const EventRecord = Schema.Record(
	Schema.String,
	Schema.Union([Schema.String, Schema.Finite, Schema.Null]),
)

/** Whether a trigger is taken in, by where its automation stands: a dry run goes while it is off. */
const admits = (standing: Standing, dry: boolean): boolean => {
	switch (standing._tag) {
		case "Archived":
			return false
		case "Off":
			return dry
		case "On":
		case "Failing":
		case "TriggerRemoved":
			return true
	}
}

/** What an automation record is kept with, and every helper its parts share: built once, handed to each part. */
const writeFrom = Schema.encodeSync(Schema.fromJsonString(RunFrom))

type EventTrigger = Extract<Definition["trigger"], { readonly kind: "event" }>
/** A trigger read as its record keeps its conditions, and why it would never start, if it wouldn't. */
interface TypedTrigger {
	readonly trigger: EventTrigger
	readonly never: string | undefined
}

/** What a record is named by, to say what to give. */
const recordWords = (on: EventOn): string =>
	on === "issue" ? "the issue's key, such as KIR-12," : `the id of the ${EVENT_RECORDS[on].noun}`

/** The steps a try runs for real: every other says what it would have done. */
const RUNS_IN_A_TRY: ReadonlySet<Step["kind"]> = new Set(["agent", "decide", "code"])

export const makeAutomationsCore = (
	sql: Sql,
	records: Records,
	approvals: Approvals,
	notices: Pick<Notices, "fromAutomation" | "automationPast" | "waitingPast">,
	botCannot: (bot: string) => { readonly why: CannotRun; readonly name: string } | null,
	whose: Whose,
	messages: {
		readonly post: (message: NewMessage, actor: Actor, key: string) => void
	},
) => {
	const read = (id: string): Automation | undefined =>
		rows(sql, RowWithLiveOn, `${SELECT_WITH_LIVE_ON} WHERE id = ?`, id).map((row) =>
			automationOf(row),
		)[0]

	const existing = (id: string): Automation => {
		const found = read(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}

	/** A person by their email, or a bot's person by the bot's id: as a change's `by` names either. */
	const personOf = (by: string): string => emailOf(whose.ownerOf(by) ?? by)

	/**
	 * A tool step answers to the strictest of what was picked for it and its tool's own policy, as
	 * it stands now: a person's pick is never looser than the tool's.
	 */
	const tooled = (definition: Definition, picked: Policies): Policies => ({
		...picked,
		...Object.fromEntries(
			Object.entries(definition.steps).flatMap(([id, step]) => {
				const tool = step.kind === "tool" ? toolNameOf(step) : null
				const own =
					step.kind === "tool" && step.connection !== null && tool !== null
						? whose.toolPolicy?.(definition.bot, step.connection, tool)
						: undefined
				return own === undefined ? [] : [[id, strictest([picked[id] ?? own, own])] as const]
			}),
		),
	})

	/**
	 * The person it acts and spends as: the one whose it is. Whoever turned it on owns it; before
	 * any version went live, the one who made it does.
	 */
	const runsAsPerson = (automation: Automation): string =>
		automation.turnedOnBy !== null
			? personOf(automation.turnedOnBy)
			: personOf(automation.createdBy)

	/** The automations that are on with a schedule: each with its trigger, and its last slot. */
	const scheduled = () =>
		rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				definition: Schema.fromJsonString(Definition),
				lastSlot: Schema.NullOr(Schema.Int),
			}),
			`SELECT automations.id, automation_versions.definition, automations.last_slot AS lastSlot
			FROM automations
			JOIN automation_versions ON automation_versions.automation = automations.id
				AND automation_versions.number = automations.live
			WHERE automations.turned_on = 1 AND automations.archived = 0`,
		).flatMap(({ id, definition, lastSlot }) => {
			if (definition.trigger.kind !== "schedule") {
				return []
			}
			return [{ id, schedule: definition.trigger, lastSlot: lastSlot ?? 0 }]
		})

	/** The records a queue matches now that it has not matched before, by id. */
	const matchingNow = (
		id: string,
		queue: Extract<Trigger, { readonly kind: "queue" }>,
		at: number,
	) => {
		const { query, binds } = compileIds(queue.view, queue.filters, at)
		const eligible = `FROM (${query}) AS candidate WHERE NOT EXISTS (
			SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ? || candidate.id
		)`
		const values = [...binds, id, QUEUE]
		return {
			count: () =>
				rows(
					sql,
					Schema.Struct({ count: Schema.Int }),
					`SELECT COUNT(*) AS count ${eligible}`,
					...values,
				)[0]?.count ?? 0,
			skip: () =>
				sql.run(
					`INSERT INTO automation_triggers (automation, key, outcome, why, at)
					SELECT ?, ? || candidate.id, 'skipped', 'It matched before the queue was turned on.', ? ${eligible}`,
					id,
					QUEUE,
					at,
					...values,
				),
			oldest: (limit: number) =>
				rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`SELECT id ${eligible} ORDER BY created_at, id LIMIT ?`,
					...values,
					limit,
				),
		}
	}

	/** Automations that are on with a queue, and when each is next to be asked: null when not. */
	const queues = () =>
		rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				definition: Schema.fromJsonString(Definition),
				due: Schema.NullOr(Schema.Int),
				asked: Schema.NullOr(Schema.Int),
				waiting: Schema.Int,
			}),
			`SELECT automations.id, automation_versions.definition, automations.queue_due AS due,
				automations.queue_asked AS asked, automations.waiting
			FROM automations
			JOIN automation_versions ON automation_versions.automation = automations.id
				AND automation_versions.number = automations.live
			WHERE automations.turned_on = 1 AND automations.archived = 0`,
		).flatMap(({ id, definition, due, asked, waiting }) =>
			definition.trigger.kind === "queue"
				? // never asked: due at once, for what already waits
					[
						{
							id,
							queue: definition.trigger,
							due: due ?? (asked === null ? 0 : null),
							room: Math.max(0, queueMostOf(definition) - waiting),
						},
					]
				: [],
		)

	/**
	 * Automations that are on with a date, how far each has looked (its last slot taken), and whether
	 * its runs waiting are at their most.
	 */
	const dated = () =>
		clocked().flatMap((each) =>
			each.trigger.kind === "date" ? [{ ...each, trigger: each.trigger }] : [],
		)

	/** The same, of those that start by a bot's ask for a yes nobody answered, and after how long. */
	const waitingOn = () =>
		clocked().flatMap((each) =>
			each.trigger.kind === "event" &&
			each.trigger.when?.kind === "happens" &&
			each.trigger.when.event === "approval_waiting"
				? [
						{
							...each,
							trigger: each.trigger,
							minutes: each.trigger.when.after ?? WAITED_USUAL,
						},
					]
				: [],
		)

	/** Every automation that is on, with how far its clock has looked. */
	const clocked = () =>
		rows(
			sql,
			Schema.Struct({
				id: Schema.String,
				definition: Schema.fromJsonString(Definition),
				lastSlot: Schema.NullOr(Schema.Int),
				waiting: Schema.Int,
			}),
			`SELECT automations.id, automation_versions.definition, automations.last_slot AS lastSlot,
				automations.waiting
			FROM automations
			JOIN automation_versions ON automation_versions.automation = automations.id
				AND automation_versions.number = automations.live
			WHERE automations.turned_on = 1 AND automations.archived = 0`,
		).map(({ id, definition, lastSlot, waiting }) => ({
			id,
			trigger: definition.trigger,
			looked: lastSlot ?? 0,
			full: waiting >= queueMostOf(definition),
			most: queueMostOf(definition),
		}))

	/** A table as a row's trigger reads it: its name and its columns. */
	const tableOf = (id: unknown) => {
		const [found] = rows(
			sql,
			Schema.Struct({ title: Schema.String, fields: Schema.String }),
			"SELECT title, fields FROM data_tables WHERE id = ?",
			String(id ?? ""),
		)
		return { title: found?.title ?? null, fields: fieldsOf(found?.fields) }
	}

	/** The people a message may name. */
	const membersNow = () =>
		rows(
			sql,
			Schema.Struct({ email: Schema.String, name: Schema.String }),
			"SELECT email, name FROM people WHERE state = 'active'",
		)

	/** Every wording a message had before the one it has now. */
	const earlierWords = (message: string): ReadonlyArray<string> =>
		rows(
			sql,
			Schema.Struct({ was: Schema.fromJsonString(Schema.NullOr(Schema.String)) }),
			"SELECT was FROM changes WHERE type = 'message' AND record = ? AND field = 'body'",
			message,
		).flatMap(({ was }) => (was === null ? [] : [was]))

	/** Records as both trigger conditions and run inputs see them, including a draft's samples. */
	const eventRecords = (
		on: EventOn,
		clause: string,
		...binds: ReadonlyArray<Bind>
	): ReadonlyArray<EventRow> => {
		const { table } = EVENT_RECORDS[on]
		if (table === null) {
			return []
		}
		const columns =
			on === "issue"
				? `*, ${ISSUE_MEMBERSHIP.cycle} AS currentCycle, ${ISSUE_MEMBERSHIP.milestone} AS currentMilestone`
				: "*"
		const found = rows(sql, EventRecord, `SELECT ${columns} FROM ${table} ${clause}`, ...binds)
		if (on === "issue") {
			return found.map(({ currentCycle, currentMilestone, ...record }) => ({
				...record,
				cycle: currentCycle ?? null,
				milestone: currentMilestone ?? null,
			}))
		}
		if (on === "row") {
			const tables = new Map(
				[...new Set(found.map((record) => record["table_id"]))].map(
					(table) => [table, tableOf(table).fields] as const,
				),
			)
			return found.map((record) => ({
				...record,
				...cellFields(record["cells"], tables.get(record["table_id"]) ?? []),
			}))
		}
		if (on !== "message" || found.length === 0) {
			return found
		}
		const members = membersNow()
		return found.map((record) => withMessageFacts(record, members))
	}

	const rowOf = (on: EventOn, id: string): EventRow | undefined =>
		eventRecords(on, "WHERE id = ?", id)[0]

	/** The project a record is part of: its own, its home's for a message, itself for a project. */
	const projectOf = (type: string, id: string, depth = 0): string | null => {
		const one = (query: string) =>
			rows(sql, Schema.Struct({ project: Schema.NullOr(Schema.String) }), query, id)[0]?.project ??
			null
		switch (type) {
			case "project":
				return id
			case "issue":
				return one("SELECT project FROM issues WHERE id = ?")
			case "doc":
				return one("SELECT project FROM docs WHERE id = ?")
			case "table":
				return one("SELECT project FROM data_tables WHERE id = ?")
			case "row":
				return one(
					"SELECT project FROM data_tables WHERE id = (SELECT table_id FROM data_rows WHERE id = ?)",
				)
			case "update":
				return one("SELECT project FROM updates WHERE id = ?")
			case "code_session":
				return one("SELECT project FROM code_sessions WHERE id = ?")
			case "channel":
				return one("SELECT project FROM channels WHERE id = ?")
			case "file": {
				const on = rows(
					sql,
					Schema.Struct({
						type: Schema.NullOr(Schema.String),
						home: Schema.NullOr(Schema.String),
					}),
					"SELECT home_type AS type, home FROM files WHERE id = ?",
					id,
				)[0]
				// on a message, the project is its thread's: one step further
				return on === undefined || on.type === null || on.home === null
					? null
					: projectOf(on.type, on.home, depth)
			}
			case "message": {
				const home = rows(
					sql,
					Schema.Struct({ type: Schema.String, home: Schema.String }),
					"SELECT home_type AS type, home FROM messages WHERE id = ?",
					id,
				)[0]
				return home === undefined || depth > 0 ? null : projectOf(home.type, home.home, depth + 1)
			}
			default:
				return null
		}
	}

	/** Whether an automation's live version starts by this kind of trigger: an address starts nothing else. */
	const startedBy = (id: string, kind: "webhook" | "email"): boolean => {
		const live = rows(
			sql,
			Schema.Struct({ definition: Schema.fromJsonString(Definition) }),
			`SELECT definition FROM automation_versions WHERE automation = ?
				AND number = (SELECT live FROM automations WHERE id = ?)`,
			id,
			id,
		)[0]
		return live?.definition.trigger.kind === kind
	}

	const version = (id: string, number: number): AutomationVersion | undefined =>
		rows(sql, VersionRow, `${VERSION} WHERE automation = ? AND number = ?`, id, number).map(
			(row) => ({ ...row, outside: row.outside === 1 }),
		)[0]

	/**
	 * Why no run of this definition could ever start here: a step needs the agent service, and this
	 * workspace has none. Null where one could. Asked before anything is turned on or queued, so a
	 * run never waits for what won't come.
	 */
	const cannotStart = (definition: Definition): string | null => {
		const needs = whose.agentService === false ? needsHostAt(definition) : undefined
		return needs === undefined ? null : `${needsHostWords(needs)}, and this workspace has none.`
	}

	/**
	 * A try sends nothing, but its bots, models and code do run, as the person it runs as and on their
	 * account. So a draft someone else wrote that has any is that person's alone to try, until they
	 * turn it on.
	 */
	const mayTry = (draft: AutomationVersion, runsAs: string, actor: Actor): void => {
		if (
			Object.values(draft.definition.steps).some((step) => RUNS_IN_A_TRY.has(step.kind)) &&
			personOf(draft.by) !== runsAs &&
			emailOf(personFor(actor)) !== runsAs
		) {
			const name = whose.nameOf(runsAs)
			throw refusal(
				"NotYours",
				`${name} didn't write this draft, and a try of it would run as ${name}: ask ${name} to try it, or duplicate the automation and give it a bot of yours.`,
			)
		}
	}

	/**
	 * Decides whether a trigger starts a run. While the automation is off nothing is recorded,
	 * so no one outside can fill its history. A key seen before is a repeat and starts nothing;
	 * keys are kept thirty days, and older ones go each time one is admitted; a key that says it
	 * holds only a while (`sameWithin`) is a repeat only that long. A schedule slot
	 * not later than the last one taken is dropped. One that comes while it is busy waits, or is
	 * skipped or dropped, as its version says (AutomationPace.ts). A chain past three, or one with
	 * its own automation before it, is dropped; so is a trigger when as many wait as may. Otherwise
	 * a run is queued, for whoever turned the live version on (or ran it by hand), marked outside
	 * if its cause is or its version reads outside content.
	 */
	const admit = (id: string, trigger: Trigger_, at: number): Admitted =>
		sql.atomically((): Admitted => {
			// paused, nothing is admitted, and nothing is kept of it
			if (paused()) {
				return { outcome: "off" }
			}
			const automation = existing(id)
			const dry = trigger.dry === true
			const chosen = trigger.version ?? automation.live
			const live = chosen === null ? undefined : version(id, chosen)
			// a dry run goes while it is off: a draft is tried before it is turned on
			if (!admits(standingOf(automation), dry) || live === undefined) {
				return { outcome: "off" }
			}
			const forPerson = trigger.forPerson ?? runsAsPerson(automation)
			if (dry && trigger.by !== undefined && live.number !== automation.live) {
				mayTry(live, forPerson, trigger.by.actor)
			}
			// a queue's keys are kept for good: a record it matched is worked once
			sql.run(
				`DELETE FROM automation_triggers WHERE automation = ? AND at < ? AND key NOT LIKE '${QUEUE}%'`,
				id,
				at - TRIGGER_KEPT,
			)
			// a key that holds only a while: a trigger under it from before then is kept, renamed
			// by when it came, so the key is free for this one
			if (trigger.sameWithin !== undefined) {
				sql.run(
					"UPDATE automation_triggers SET key = key || ':' || at WHERE automation = ? AND key = ? AND at < ?",
					id,
					trigger.key,
					at - trigger.sameWithin,
				)
			}
			if (
				any(
					sql,
					"SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?",
					id,
					trigger.key,
				)
			) {
				return { outcome: "repeat" }
			}
			const noted = (outcome: "dropped" | "skipped", why: string | null) =>
				sql.run(
					"INSERT INTO automation_triggers (automation, key, outcome, why, at) VALUES (?, ?, ?, ?, ?)",
					id,
					trigger.key,
					outcome,
					why,
					at,
				)
			const state = rows(
				sql,
				Schema.Struct({
					lastSlot: Schema.NullOr(Schema.Int),
					going: Schema.Int,
					waiting: Schema.Int,
				}),
				`SELECT last_slot AS lastSlot, waiting,
					(SELECT COUNT(*) FROM automation_runs WHERE automation = automations.id
						AND state IN ('running', 'waiting')) AS going
				FROM automations WHERE id = ?`,
				id,
			)[0]
			if (trigger.cause.kind === "schedule" && trigger.again !== true) {
				const slot = trigger.cause.slot
				if (state?.lastSlot !== null && state?.lastSlot !== undefined && slot <= state.lastSlot) {
					const why = "A slot no later than the last one taken."
					noted("dropped", why)
					return { outcome: "dropped", why }
				}
				sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", slot, id)
			}
			const before = trigger.before ?? []
			const drop = (why: string): Admitted => {
				noted("dropped", why)
				return { outcome: "dropped", why }
			}
			if (before.length >= CHAIN_MOST) {
				return drop(`A chain of runs stops at ${CHAIN_MOST}.`)
			}
			if (before.includes(id)) {
				return drop("Its own automation is among the runs before it.")
			}
			/** Drops it, and tells the person it runs as, once a day, and anew once it was turned off or on. */
			const dropTold = (why: string): Admitted => {
				told(
					id,
					"triggers_dropped",
					`It is dropping triggers: ${why}`,
					`dropped:${id}:${dayOf(at)}:${turnedAt(id)}`,
					at,
				)
				return drop(why)
			}
			const never = cannotStart(live.definition)
			if (never !== null) {
				return dropTold(never)
			}
			const busy = arriving(live.definition, {
				cause: trigger.cause.kind,
				starts: live.definition.trigger.kind,
				asked: dry || trigger.again === true,
				going: state?.going ?? 0,
				waiting: state?.waiting ?? 0,
			})
			if (busy === "skip") {
				noted("skipped", null)
				return { outcome: "skipped" }
			}
			if (busy === "drop") {
				return dropTold("It came while as many runs were going as may go at once.")
			}
			const most = queueMostOf(live.definition)
			if ((state?.waiting ?? 0) >= most) {
				return dropTold(`${most} triggers wait already.`)
			}
			const number = automation.runs + 1
			const run = `${id}.${number}`
			const budget = Math.min(trigger.budget ?? live.definition.budget, live.definition.budget)
			const outside =
				trigger.outside ||
				readsOutside(live.definition, (connection) => whose.bringsOutside?.(connection) !== false)
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person,
					outside, dry, only_step, examples, budget, depth, before, input, had_from, state, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
				run,
				id,
				number,
				live.number,
				JSON.stringify(trigger.cause),
				trigger.key,
				forPerson,
				outside ? 1 : 0,
				dry ? 1 : 0,
				trigger.only ?? null,
				trigger.examples ?? null,
				budget,
				before.length,
				JSON.stringify(before),
				trigger.input ?? null,
				trigger.from === undefined ? null : writeFrom(trigger.from),
				at,
				at,
			)
			sql.run("UPDATE automations SET runs = ?, waiting = waiting + 1 WHERE id = ?", number, id)
			// it lets one in, so what it said on a day before of dropping them is over; one day's stays its
			// day, as a busy automation lets in some and drops others
			notices.automationPast(id, ["triggers_dropped"], { before: Date.parse(dayOf(at)) })
			sql.run(
				"INSERT INTO automation_triggers (automation, key, outcome, run, at) VALUES (?, ?, 'admitted', ?, ?)",
				id,
				trigger.key,
				run,
				at,
			)
			records.created(
				"automation_run",
				run,
				{ automation: id, number, version: live.number, cause: trigger.cause, outside },
				trigger.by?.actor ?? automationsActor(at),
				trigger.by?.key ?? `admit:${run}`,
			)
			return { outcome: "admitted", run }
		})

	const runOf = (run: string): AutomationRun | undefined => {
		const row = rows(sql, RunRow, `${RUN} WHERE id = ?`, run)[0]
		return row === undefined ? undefined : runFrom(row)
	}

	/** The run whose change keys a run asks under: see `Resumes`. */
	const keyedAs = (run: string): string => {
		const known = runOf(run)
		const retried = known === undefined ? undefined : retryOf(known)
		const from = retried === undefined ? undefined : runOf(retried)
		return from !== undefined && from.version === known?.version ? keyedAs(from.id) : run
	}

	/** What a run was given when it was admitted, as kept: its body, and the automations before it. */
	const deliveredTo = (run: string) =>
		rows(
			sql,
			Schema.Struct({
				input: Schema.NullOr(Schema.String),
				before: Schema.fromJsonString(Schema.Array(Schema.String)),
			}),
			"SELECT input, before FROM automation_runs WHERE id = ?",
			run,
		)[0] ?? { input: null, before: [] }

	/** One test at a time: a test may spend, and each waits on the one before it. */
	const mustTestAlone = (id: string): void => {
		if (
			any(
				sql,
				"SELECT 1 FROM automation_runs WHERE automation = ? AND only_step IS NOT NULL AND state != 'ended'",
				id,
			)
		) {
			throw refusal("NotAllowedHere", "A test of it is still going. Wait for it to end.")
		}
	}

	/** Where a run is; undefined for a run there is none of. */
	const lifeOf = (run: string): RunLife | undefined => {
		const row = rows(
			sql,
			LifeRow,
			`SELECT state, ended_how AS endedHow, waiting_on AS waitingOn, stop_by AS stopBy,
				filtered_at AS filteredAt
			FROM automation_runs WHERE id = ?`,
			run,
		)[0]
		return row === undefined ? undefined : runLifeOf(row)
	}

	/** The step a run's row says it waits at, whatever its state. */
	const waitingOnOf = (run: string): string | null =>
		rows(
			sql,
			Schema.Struct({ waitingOn: Schema.NullOr(Schema.String) }),
			"SELECT waiting_on AS waitingOn FROM automation_runs WHERE id = ?",
			run,
		)[0]?.waitingOn ?? null

	/** Tells the person it runs as, once for each key. */
	const told = (
		id: string,
		reason: "automation_off" | "triggers_dropped",
		why: string,
		key: string,
		at: number,
	) => {
		const automation = existing(id)
		notices.fromAutomation(
			{ person: runsAsPerson(automation), automation: id, reason, why, key },
			at,
		)
	}

	/**
	 * Turns an automation on or off, every time through here. Off, it drops nothing; on, it did not
	 * turn itself off, so what told its person either is withdrawn.
	 */
	const turned = (id: string, on: boolean, actor: Actor, key: string): void => {
		records.set("automation", id, "turned_on", on, actor, key)
		notices.automationPast(id, on ? ["automation_off", "triggers_dropped"] : ["triggers_dropped"])
	}

	/** Where in the workspace's history it last turned on or off, or another version went on. */
	const turnedAt = (id: string): number =>
		rows(
			sql,
			Schema.Struct({ seq: Schema.Int }),
			`SELECT COALESCE(MAX(seq), 0) AS seq FROM changes
			WHERE type = 'automation' AND record = ? AND field IN ('turned_on', 'live')`,
			id,
		)[0]?.seq ?? 0

	/** A run is done: that the runs a person had it from failed is put right, and withdrawn. */
	const putRight = (run: AutomationRun): void => {
		let from = hadFrom(run)
		while (from !== undefined) {
			notices.automationPast(from, ["run_failed", "run_over_budget"])
			const before = runOf(from)
			from = before === undefined ? undefined : hadFrom(before)
		}
	}

	/** Whether a channel stands and everyone reads it: never a direct conversation. */
	const channelOpen = (id: string): boolean =>
		any(sql, "SELECT 1 FROM channels WHERE id = ? AND archived = 0", id) &&
		mayReadHome(sql, "channel", id, AUTOMATIONS)

	/** Tells the person a run is for, in their inbox, once for each key. */
	const toldOfRun = (
		run: AutomationRun,
		reason: AutomationNoticeReason,
		why: string,
		key: string,
		at: number,
	) =>
		notices.fromAutomation(
			{
				person: emailOf(run.forPerson),
				automation: run.automation,
				run: run.id,
				reason,
				why,
				key,
			},
			at,
		)

	/**
	 * How a run ended, told once in the channel its version names, while that channel is open. A
	 * run's end is no inbox news, an older version's inbox included, and a stop is nobody's news.
	 */
	const endTold = (run: AutomationRun, how: EndedHow, why: string | null, at: number): void => {
		const definition = version(run.automation, run.version)?.definition
		const notify = definition?.notify ?? NOTIFY_USUAL
		if (how === "stopped" || !notify.on.includes(how) || notify.to.kind !== "channel") {
			return
		}
		const said = endWords({ number: run.number, how, why, budget: definition?.budget ?? 0 })
		if (channelOpen(notify.to.channel)) {
			messages.post(
				{
					id: `msg_end_${digestOf(run.id)}`,
					homeType: "channel",
					home: notify.to.channel,
					body: endMessage(existing(run.automation), run.number, said),
				},
				// why it failed may repeat what it read
				{ ...automationsActor(at), ...(run.outside ? { outside: true } : {}) },
				`end:${run.id}:told`,
			)
		}
	}

	const settingOf = (name: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM settings WHERE name = ?",
			name,
		)[0]?.value

	/** The person's secrets whose the run is. */
	const secretsFor =
		(person: string): SecretOf =>
		(name) =>
			whose.secretOf(person, name)

	/**
	 * Whether another automation has ever been turned on, which is all a step that runs it asks: kira
	 * starts that run itself, and it may be one kira runs, or one whose copy was let go. Off, the
	 * run's step says so.
	 */
	const turnedOnOnce = (other: string): boolean =>
		any(sql, "SELECT 1 FROM automations WHERE id = ? AND live IS NOT NULL", other)

	/** What a trigger's conditions are checked against: the records' own columns, and what stands here. */
	const onRecords: Parameters<typeof eventProblems>[1] = {
		// a list is kept as JSON, starting as an empty one
		fieldOf: (type, field, table) => {
			const cell = type === "row" ? columnIn(field) : undefined
			if (cell !== undefined) {
				const column = tableOf(table).fields.find(({ id: each }) => each === cell)
				return column === undefined || column.retired
					? "none"
					: column.kind === "number" || column.kind === "date"
						? "number"
						: "value"
			}
			const column = rows(
				sql,
				Schema.Struct({ dflt: Schema.NullOr(Schema.String), type: Schema.String }),
				"SELECT dflt_value AS dflt, type FROM pragma_table_info(?) WHERE name = ?",
				(Schema.is(EventOn)(type) ? EVENT_RECORDS[type].table : null) ?? "",
				field,
			)[0]
			// what a happening says beside its record is a value too
			const about = Schema.is(EventOn)(type) && EVENT_RECORDS[type].about?.includes(field) === true
			return column === undefined
				? about
					? "value"
					: ((Schema.is(EventOn)(type) ? EVENT_FACTS[type]?.[field] : undefined) ?? "none")
				: column.dflt === "'[]'"
					? "list"
					: /^(INTEGER|REAL|NUMERIC)$/iu.test(column.type)
						? "number"
						: "value"
		},
		columnsOf: (table) => columnsInWords(tableOf(table).fields),
		issueReferenceStands: (field, value) => {
			switch (field) {
				case "project":
					return any(sql, "SELECT 1 FROM projects WHERE id = ?", value)
				case "assignee":
					return any(sql, "SELECT 1 FROM people WHERE email = ?", value)
				case "delegate":
					return any(sql, "SELECT 1 FROM bots WHERE id = ?", value)
			}
		},
		labelStands: (label) => any(sql, "SELECT 1 FROM labels WHERE id = ?", label),
		homeOf: (home) =>
			rows(
				sql,
				HomeRow,
				`SELECT 'issue' AS type FROM issues WHERE id = ?1 UNION ALL SELECT 'channel' FROM channels WHERE id = ?1
			UNION ALL SELECT 'project' FROM projects WHERE id = ?1 UNION ALL SELECT 'doc' FROM docs WHERE id = ?1
			UNION ALL SELECT 'row' FROM data_rows WHERE id = ?1 LIMIT 1`,
				home,
			)[0]?.type,
	}

	/** Why this definition can't be turned on, as the workspace stands now. */
	const checked = (id: string, definition: Definition, person: string) =>
		problemsOf(definition, {
			owner: person,
			secretOf: secretsFor(person),
			botCannot,
			botOwner: whose.ownerOf,
			childDefinition: (other) => version(other, read(other)?.live ?? 0)?.definition,
			automationStands: (other) =>
				any(sql, "SELECT 1 FROM automations WHERE id = ? AND archived = 0", other),
			turnedOnOnce,
			self: id,
			...onRecords,
			...(whose.actProblem === undefined ? {} : { actProblem: whose.actProblem }),
			...(whose.toolProblem === undefined ? {} : { toolProblem: whose.toolProblem }),
			channelOpen,
		})

	/**
	 * Saves a new version inside the caller's one change: refused if the automation is put away, the
	 * definition isn't one, or a newer version was saved since `was`.
	 */
	const saveVersion = (
		id: string,
		was: number,
		asked: Definition,
		actor: Actor,
		key: string,
		copyOf?: string,
	): DraftSaved => {
		const automation = existing(id)
		if (automation.archived) {
			throw refusal("Archived")
		}
		if (!Schema.is(Definition)(asked)) {
			throw refusal("BadInput")
		}
		if (was !== automation.latest) {
			throw refusal("Changed")
		}
		// what is saved is read by everyone here and kept in backups: a credential never gets that far
		const secret = credentialWritten(asked.steps)
		if (secret !== undefined) {
			throw refusal(
				"BadInput",
				`At ${secret.step}: ${writtenOutWords(secret.header, secret.in === "address" ? "address" : "header")}`,
			)
		}
		// SEEN: a reply posted as {"text":"…"}, the drafting step's whole output
		const definition = withAgentWords(withLabelIds(asked))
		const text = canonicalText(definition)
		const digest = digestOf(text)
		const problems = checked(id, definition, emailOf(personFor(actor)))
		const number = automation.latest + 1
		sql.run(
			`INSERT INTO automation_versions (automation, number, digest, definition, problems, by, outside, at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			id,
			number,
			digest,
			text,
			JSON.stringify(problems),
			actor.by,
			actor.untrusted === true ||
				firstSavedOutside(sql, copyOf === undefined ? [id] : [id, copyOf], text)
				? 1
				: 0,
			actor.at,
		)
		sql.run(
			"UPDATE automations SET latest_digest = ?, latest_problems = ? WHERE id = ?",
			digest,
			problems.length,
			id,
		)
		records.set("automation", id, "latest", number, actor, key)
		// the check the draft's webhook asks for stands as saved, and `latest` says so now: a name it
		// gave up, and the live version does not check by either, takes the value kept for it with it
		if (definition.trigger.kind === "webhook") {
			dropUnchecked(sql, id)
		}
		return { from: automation.latest, to: number, digest, problems, address: null }
	}

	const checkAgain = (words: string): void => {
		for (const { id } of rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`SELECT automations.id FROM automations
			JOIN automation_versions AS version ON version.automation = automations.id
				AND version.number = automations.latest
			WHERE automations.archived = 0 AND instr(version.definition, ?) > 0`,
			words,
		)) {
			const newest = version(id, existing(id).latest)
			if (newest === undefined) {
				continue
			}
			const problems = checked(id, newest.definition, runsAsPerson(existing(id)))
			sql.run(
				"UPDATE automation_versions SET problems = ? WHERE automation = ? AND number = ?",
				JSON.stringify(problems),
				id,
				newest.number,
			)
			sql.run("UPDATE automations SET latest_problems = ? WHERE id = ?", problems.length, id)
		}
	}

	const paused = (): boolean => settingOf(PAUSED_SETTING) === "1"

	/** A label's id, from its id or its name, whatever its case; undefined for none standing. */
	const labelIdOf = (label: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			"SELECT id FROM labels WHERE archived = 0 AND (id = ? OR lower(name) = lower(?)) LIMIT 1",
			label,
			label,
		)[0]?.id

	/** A label's name from its id; the id for one that is gone. */
	const labelNameOf = (label: string): string =>
		rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			"SELECT name FROM labels WHERE id = ?",
			label,
		)[0]?.name ?? label

	/** Where a record is in kira: a path, which a message or a doc keeps as a link. Null for one on nothing. */
	const linkOf = (type: string, id: string): string | null => {
		const one = (query: string) =>
			rows(
				sql,
				Schema.Struct({ type: Schema.NullOr(Schema.String), home: Schema.NullOr(Schema.String) }),
				query,
				id,
			)[0]
		switch (type) {
			case "issue": {
				const [issue] = rows(
					sql,
					Schema.Struct({ number: Schema.Int }),
					"SELECT number FROM issues WHERE id = ?",
					id,
				)
				return issue === undefined ? null : `/issue/${prefixHere(sql)}-${issue.number}`
			}
			case "doc": {
				// a design's and a whiteboard's page is named by its kind
				const doc = one("SELECT kind AS type, NULL AS home FROM docs WHERE id = ?")
				return doc === undefined ? null : `/${doc.type}/${id}`
			}
			case "project":
			case "table":
			case "row":
				return `/${type}/${id}`
			case "code_session":
				return `/code/${id}`
			case "bot":
				return "/bots"
			// where its code host shows it: kira has no page of one
			case "pull_request":
				return one("SELECT NULL AS type, url AS home FROM code_changes WHERE id = ?")?.home ?? null
			case "channel":
				return `/chat/${id}`
			case "update": {
				const update = one("SELECT NULL AS type, project AS home FROM updates WHERE id = ?")
				return update === undefined ? null : `/project/${update.home}`
			}
			// said or put on something: the page of that
			case "message":
			case "file": {
				const on = one(`SELECT home_type AS type, home FROM ${type}s WHERE id = ?`)
				return on === undefined || on.type === null || on.home === null
					? null
					: linkOf(on.type, on.home)
			}
			default:
				return null
		}
	}

	/** The automations that are on and start by an event of this type of record. */
	const listeningTo = (type: string) =>
		rows(
			sql,
			Schema.Struct({ id: Schema.String, definition: Schema.fromJsonString(Definition) }),
			`SELECT automations.id, automation_versions.definition FROM automations
			JOIN automation_versions ON automation_versions.automation = automations.id
				AND automation_versions.number = automations.live
			WHERE automations.turned_on = 1 AND automations.archived = 0`,
		).flatMap(({ id, definition }) =>
			definition.trigger.kind === "event" && EVENT_RECORDS[definition.trigger.on].type === type
				? [{ id, trigger: definition.trigger }]
				: [],
		)

	/** Whether a record is in a project. A pull request is in each project on its repository. */
	const isIn = (type: string, id: string, project: string): boolean =>
		type === "pull_request"
			? rows(
					sql,
					Schema.Struct({
						repo: Schema.String,
						more_repos: Schema.NullOr(Schema.String),
						host: Schema.String,
					}),
					`SELECT projects.repo, projects.more_repos, code_changes.repo AS host FROM projects, code_changes
					WHERE projects.id = ? AND projects.repo IS NOT NULL AND code_changes.id = ?`,
					project,
					id,
				).some(({ host, ...held }) =>
					reposOf(held).some(({ repo }) => repoName(repo).toLowerCase() === host),
				)
			: projectOf(type, id) === project

	/**
	 * The automations behind what a bot did at a moment: for each run going then that runs as that
	 * bot, the ones before it and its own. A bot at the door doesn't say which of its runs it acts
	 * in, so what it does while one goes is taken as that run's. None for anyone but a bot. `going`
	 * leaves out a run that only waits, for something a bot does as often outside its runs.
	 */
	const runsOf = (
		actor: Pick<Actor, "by" | "kind">,
		at: number,
		which: "in_flight" | "going",
	): ReadonlyArray<ReadonlyArray<string>> =>
		actor.kind !== "agent"
			? []
			: rows(
					sql,
					Schema.Struct({
						automation: Schema.String,
						before: Schema.fromJsonString(Schema.Array(Schema.String)),
					}),
					`SELECT run.automation, run.before FROM automation_runs AS run
					JOIN automation_versions AS version ON version.automation = run.automation
						AND version.number = run.version
					WHERE json_extract(version.definition, '$.bot') = ? AND run.started_at <= ?
						AND (run.state <> 'ended' OR run.ended_at >= ?)
						${which === "going" ? "AND run.state <> 'waiting'" : ""}`,
					actor.by,
					at,
					at,
				).map(({ automation, before }) => [...before, automation])

	/**
	 * The automations behind something that happened. A coding session goes on after the run that
	 * began it, and its pull request after that, so they are what was behind its beginning.
	 */
	const chainsBehind = (it: Happened): ReadonlyArray<ReadonlyArray<string>> => {
		switch (it.on) {
			case "code_session":
			case "pull_request": {
				const [began] = rows(
					sql,
					Schema.Struct({
						by: Schema.String,
						kind: Schema.Literals(["person", "agent", "system"]),
						at: Schema.Int,
					}),
					`SELECT by, kind, at FROM changes WHERE type = 'code_session' AND field = 'created'
					AND record = ${it.on === "code_session" ? "?" : "(SELECT session FROM code_changes WHERE id = ?)"}
					ORDER BY seq LIMIT 1`,
					it.record,
				)
				return began === undefined ? [] : runsOf(began, began.at, "in_flight")
			}
			default:
				// a bot asks for a yes in its chats too, while a run of its own waits an hour or a day
				return runsOf(it.actor, it.actor.at, ASKS.has(it.event) ? "going" : "in_flight")
		}
	}

	/** The keys of the issues a query names, in its order. */
	const keysOf = (query: string, id: string): ReadonlyArray<string> =>
		rows(sql, Schema.Struct({ number: Schema.Int }), query, id).map(
			({ number }) => `${prefixHere(sql)}-${number}`,
		)

	/**
	 * What is said of a record beside its own fields: how much a design or a whiteboard holds (its
	 * pages, or its shapes), and the issue a coding session is for or a pull request says it fixes,
	 * by key, as a later step names one. Of a message: its channel by name, or the issue it is a
	 * comment on, the thread it is in (its first message, itself when it begins one) and that
	 * message's words, and whom it mentions.
	 */
	const besides = (type: EventOn, record: EventRow | undefined) => {
		const id = String(record?.["id"] ?? "")
		const counted = (query: string) =>
			rows(sql, Schema.Struct({ count: Schema.Int }), query, id)[0]?.count ?? 0
		switch (type) {
			case "design":
				return {
					pages: counted(
						"SELECT COUNT(*) AS count FROM design_pages WHERE file = ? AND deleted = 0",
					),
				}
			case "whiteboard":
				return { shapes: counted("SELECT COUNT(*) AS count FROM whiteboard_shapes WHERE doc = ?") }
			case "code_session":
				return {
					issue_key:
						keysOf(
							"SELECT number FROM issues WHERE id = (SELECT issue FROM code_sessions WHERE id = ?)",
							id,
						)[0] ?? null,
				}
			case "pull_request": {
				const fixes = keysOf(
					`SELECT number FROM issues
					WHERE id IN (SELECT issue FROM code_change_fixes WHERE change = ?) ORDER BY number`,
					id,
				)
				return { issue_key: fixes[0] ?? null, fixes }
			}
			case "row": {
				const table = tableOf(record?.["table_id"])
				return {
					table: table.title,
					cells: cellsNamed(record?.["cells"], table.fields, EVENT_TEXT_MOST),
				}
			}
			case "message": {
				const home = String(record?.["home"] ?? "")
				const place = record?.["home_type"]
				const thread = String(record?.["parent"] ?? id)
				const begins = rows(
					sql,
					Schema.Struct({ body: Schema.String }),
					"SELECT body FROM messages WHERE id = ?",
					thread,
				)[0]?.body
				return {
					channel:
						place === "channel"
							? (rows(
									sql,
									Schema.Struct({ title: Schema.String }),
									"SELECT title FROM channels WHERE id = ?",
									home,
								)[0]?.title ?? null)
							: null,
					issue_key:
						place === "issue"
							? (keysOf("SELECT number FROM issues WHERE id = ?", home)[0] ?? null)
							: null,
					thread,
					thread_text: (begins ?? "").slice(0, EVENT_TEXT_MOST),
					reply: record?.["reply"] === 1,
					mentioned: record?.["mentioned"] === 1,
					mentions: listOf(record?.["mentions"]).map(String),
				}
			}
			default:
				return {}
		}
	}

	/**
	 * Whether automations may hear of a record: never what is said in a direct conversation, a file
	 * put there, or the conversation itself, which are its members' alone.
	 */
	const heardOf = (type: string, id: string): boolean => {
		const [on] = heardOn(type)
		return (
			on !== undefined &&
			// one that is gone can't say where it was said, so it is not heard of
			any(sql, `SELECT 1 FROM ${EVENT_RECORDS[on].table} WHERE id = ?`, id) &&
			any(
				sql,
				// of the record itself, so a line of no field
				`SELECT 1 FROM (SELECT ? AS type, ? AS record, '' AS field) AS line WHERE ${readable.change("line")}`,
				type,
				id,
				AUTOMATIONS,
			)
		)
	}

	/** A person's or a bot's name, as the people and the connected apps carry it; none for neither. */
	const nameBehind = (who: string): string | null =>
		rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			`SELECT name FROM people WHERE email = ?
			UNION ALL SELECT client AS name FROM bots WHERE id = ?`,
			who,
			who,
		)[0]?.name ?? null

	/**
	 * What an event run is given as its trigger's body: the record as it is after the change, the
	 * field that changed ("created" for a new one), its address in kira, and for an issue its key
	 * and its labels by name. A long text is cut, and only the fields a person would name are given.
	 */
	const eventBody = (
		line: {
			readonly type: EventOn
			readonly field: string
			/** the field's value before the change, and who made it: a try's sample has neither */
			readonly was?: unknown
			readonly actor?: Actor
			/** what a happening says beside its record, and where it was when not there */
			readonly about?: EventRow
			readonly within?: Happened["within"]
		},
		record: EventRow | undefined,
	): string => {
		const fields = Object.fromEntries(
			Object.entries(record ?? {})
				.filter(([field]) => EVENT_FIELDS.get(line.type)?.has(field) === true)
				.map(([field, value]) => [
					field,
					typeof value === "string" && value.length > EVENT_TEXT_MOST
						? `${value.slice(0, EVENT_TEXT_MOST)}…`
						: value,
				]),
		)
		const issue =
			line.type === "issue" && record !== undefined
				? {
						key: `${prefixHere(sql)}-${String(record["number"])}`,
						labels: listOf(record["labels"]).map((label) => labelNameOf(String(label))),
					}
				: {}
		const link =
			line.within !== undefined
				? linkOf(line.within.type, line.within.record)
				: record === undefined
					? null
					: linkOf(EVENT_RECORDS[line.type].type, String(record["id"]))
		// what the changed field was before, and who made the change: `{{trigger.body.was.status}}`,
		// `{{trigger.body.by_name}}`; left out of a try's sample, which is no change
		const before =
			line.actor === undefined || line.field === "created" || line.was === undefined
				? {}
				: {
						was: {
							[line.field]:
								line.type === "row" && line.field === "cells"
									? cellsNamed(
											line.was,
											tableOf(record?.["table_id"]).fields,
											EVENT_TEXT_MOST,
											"moved",
										)
									: asKept(line.was),
						},
					}
		const by =
			line.actor === undefined
				? {}
				: { by: line.actor.by, by_kind: line.actor.kind, by_name: nameBehind(line.actor.by) }
		return JSON.stringify({
			type: line.type,
			change: line.field,
			...fields,
			...issue,
			...besides(line.type, record),
			...line.about,
			...(link === null ? {} : { link }),
			...before,
			...by,
		})
	}

	/**
	 * What a queue's run is given as its trigger's body: the record it is for. An issue as an event
	 * gives it; a coding session by its view's columns and its address.
	 */
	const queueBody = (view: RecordView, id: string): string => {
		if (view === "lake_issues") {
			return eventBody({ type: "issue", field: "queue" }, rowOf("issue", id))
		}
		const [session] = rows(
			sql,
			EventRecord,
			`SELECT id, ${columnsIn(view)
				.map(([column]) => column)
				.join(", ")} FROM code_sessions WHERE id = ?`,
			id,
		)
		return JSON.stringify({
			type: RECORD_VIEWS[view],
			change: "queue",
			...session,
			link: `/code/${id}`,
		})
	}

	/**
	 * What a try of an event's automation is started with: the newest record of the kind it listens
	 * to that meets its conditions, as a real run of it would be given, so `{{trigger.body.title}}`
	 * reads as it will. Null when it starts some other way, or no record would start it yet.
	 */
	const sampleOf = (trigger: Trigger, at: number): string | null => {
		if (trigger.kind === "queue") {
			const { query, binds } = compileIds(trigger.view, trigger.filters, at)
			const [first] = rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`${query} ORDER BY created_at,id LIMIT 1`,
				...binds,
			)
			return first === undefined ? null : queueBody(trigger.view, first.id)
		}
		if (trigger.kind === "manual" && trigger.on !== undefined) {
			const { on } = trigger
			const { table, type } = EVENT_RECORDS[on]
			if (table === null) {
				return null
			}
			const newest = rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT id FROM ${table} ORDER BY created_at DESC, id LIMIT ${SAMPLES_READ}`,
			).find(({ id }) => isOn(on, rowOf(on, id)) && heardOf(type, id))
			return newest === undefined
				? null
				: eventBody({ type: on, field: BY_HAND }, rowOf(on, newest.id))
		}
		if (trigger.kind !== "event" && trigger.kind !== "date") {
			return null
		}
		const { type, came, about } = EVENT_RECORDS[trigger.on]
		// a record in its table cannot say what it was, who changed it or what happened to it: those
		// are left to a real run
		const asked = ofRecordOnly(
			trigger,
			(field) => aboutChange(field) || about?.includes(field) === true,
		)
		// a date's try is given a record that has the date
		const dateOf = trigger.kind === "date" ? trigger.field : null
		// of the table it names, however many rows other tables were given since
		const inTable = trigger.on === "row" ? tableAsked(trigger) : undefined
		const found = eventRecords(
			trigger.on,
			`${inTable === undefined ? "" : "WHERE table_id = ?"}
			ORDER BY ${came ?? "created_at"} DESC, id LIMIT ${SAMPLES_READ}`,
			...(inTable === undefined ? [] : [inTable]),
		)
		const record = found.find(
			(each) =>
				isOn(trigger.on, each) &&
				(dateOf === null || (each[dateOf] ?? null) !== null) &&
				holdsAll(asked, each) &&
				// a direct conversation is no sample either
				heardOf(type, String(each["id"])),
		)
		return record === undefined
			? null
			: eventBody(
					{
						type: trigger.on,
						field:
							trigger.kind === "date"
								? trigger.field
								: trigger.when?.kind === "changed"
									? (trigger.when.field ?? "")
									: trigger.when?.kind === "happens"
										? trigger.when.event
										: "",
					},
					record,
				)
	}

	/**
	 * Which of these triggers a change in history is one for, each with the record as it stands: a
	 * project is matched against the record's project of record; field values against the record as
	 * it now stands. Makes no run: `heard` admits them, and a bot's watch (BotWatches.ts) listens
	 * with the same matching.
	 */
	const matchLine = (
		line: Line,
		listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		heardAs: EventOn,
	) => {
		const record = rowOf(heardAs, line.record)
		const project = projectOf(line.type, line.record)
		// a write of a row's cells is one line, and a change of each column it moved
		const moved =
			line.type === "row" && line.field === "cells"
				? cellsMoved(line.was, line.now, tableOf(record?.["table_id"]).fields)
				: {}
		const changed = [line.field, ...Object.keys(moved)]
		// an edit that puts a mention in says it as posting one does, of those it newly names
		const named =
			line.type === "message" && line.field === "body" && record !== undefined
				? withNewMentions(record, earlierWords(line.record), membersNow())
				: undefined
		const matched = listening.flatMap(({ id, trigger }) => {
			const asPosted = named !== undefined && waitsForMention(trigger)
			const seen = asPosted ? named : record
			if (trigger.project !== undefined && trigger.project !== project) {
				return []
			}
			if (
				!isOn(trigger.on, seen) ||
				!(asPosted || changed.some((field) => startsOn(trigger.when, field)))
			) {
				return []
			}
			// the record as it is, with who made the change; and as it was, by rebuilding the one
			// field the change line says it was
			const facts = { ...seen, by: line.actor.by, by_kind: line.actor.kind }
			const was = { ...facts, [line.field]: asKept(line.was), ...moved }
			if (!holdsAll(trigger, facts, was)) {
				return []
			}
			// a change of the field it waits on starts it only when that change makes it hold: a
			// label taken off an issue that keeps the one asked for is no new reason to run. What
			// held before is judged on the record, not on what it was before that.
			const ofRecord = ofRecordOnly(trigger, aboutChange)
			const waited = trigger.when?.kind === "changed" ? trigger.when.field : undefined
			if (
				waited !== undefined &&
				changed.includes(waited) &&
				allConditionsOf(ofRecord).some((condition) => condition.field === waited)
			) {
				if (holdsAll(ofRecord, was)) {
					return []
				}
			}
			return [{ id, trigger, seen }]
		})
		return matched
	}

	/**
	 * Which of these triggers a happening is one for, with the record and whether its words came from
	 * outside. Makes no run: `admitHappened` admits them, and a bot's watch listens with the same
	 * matching.
	 */
	const matchHappened = (
		it: Happened,
		listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
	) => {
		if (
			listening.length === 0 ||
			it.actor.by === AUTOMATIONS ||
			!heardOf(it.on, it.record) ||
			(it.within !== undefined && !heardOf(it.within.type, it.within.record))
		) {
			return { matched: [], record: undefined, outside: false }
		}
		const record = rowOf(it.on, it.record)
		const facts = { ...record, ...it.about, by: it.actor.by, by_kind: it.actor.kind }
		const place = it.within ?? { type: it.on, record: it.record }
		// the run is given the record's words: any written from outside mark it
		const outside =
			it.actor.outside === true ||
			records.outsideAmong(EVENT_RECORDS[it.on].type, [it.record]).has(it.record) ||
			(it.within !== undefined &&
				records.outsideAmong(it.within.type, [it.within.record]).has(it.within.record))
		return {
			matched: listening.filter(
				({ trigger }) =>
					isOn(trigger.on, record) &&
					(trigger.project === undefined || isIn(place.type, place.record, trigger.project)) &&
					holdsAll(trigger, facts),
			),
			record,
			outside,
		}
	}

	/** A trigger for each of these automations that a happening is one for (see `happened`). */
	const admitHappened = (
		it: Happened,
		listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		at: number,
	): ReadonlyArray<Admitted> => {
		const { matched, record, outside } = matchHappened(it, listening)
		const chains = chainsBehind(it)
		return matched.map(({ id, trigger }) =>
			admit(
				id,
				{
					key: `happened:${it.on}:${it.record}:${it.event}:${it.key}`,
					input: eventBody(
						{
							type: trigger.on,
							field: it.event,
							actor: it.actor,
							...(it.about === undefined ? {} : { about: it.about }),
							...(it.within === undefined ? {} : { within: it.within }),
						},
						record,
					),
					cause: { kind: "event", type: trigger.on, record: it.record, field: it.event },
					outside,
					before: chainTo(id, chains),
				},
				at,
			),
		)
	}

	/**
	 * What a run by hand on a record is given, and whether its words came from outside; null for an
	 * automation that takes no record, run on none. One started by a record's event is given a
	 * record by hand as its event would give it (KIR-1389). Refused for one that takes a record and
	 * has none, or the other way round, and for a record of another type, gone, or of a direct
	 * conversation.
	 */
	const givenTo = (
		trigger: Trigger | undefined,
		record: string | undefined,
		actor?: Actor,
	): { readonly input: string; readonly outside: boolean } | null => {
		const on = trigger?.kind === "manual" || trigger?.kind === "event" ? trigger.on : undefined
		if (on === undefined) {
			if (record === undefined) {
				return null
			}
			throw refusal("NotAllowedHere", "It takes no record: run it from its own page.")
		}
		if (record === undefined) {
			const { noun } = EVENT_RECORDS[on]
			throw refusal(
				"NotAllowedHere",
				trigger?.kind === "event"
					? `It starts by itself on ${an(noun)}: give ${recordWords(on)} to run it on as \`record\`, or test it on its page.`
					: `It runs on ${an(noun)}: give ${recordWords(on)} to run it on as \`record\`, or run it from the menu of one.`,
			)
		}
		const row = rowOf(on, record)
		if (row === undefined || !isOn(on, row) || !heardOf(EVENT_RECORDS[on].type, record)) {
			throw refusal(
				"NotFound",
				`There is no ${EVENT_RECORDS[on].noun} like that to run it on: give ${recordWords(on)} as \`record\`.`,
			)
		}
		return {
			input: eventBody(
				{ type: on, field: BY_HAND, ...(actor === undefined ? {} : { actor }) },
				row,
			),
			outside: records.outsideAmong(on, [record]).has(record),
		}
	}

	/** A condition on a label, naming it by id. */
	const byLabelId = (condition: EventCondition): EventCondition => {
		if (condition.field !== "labels") {
			return condition
		}
		if ("has" in condition) {
			return { field: condition.field, has: labelIdOf(condition.has) ?? condition.has }
		}
		if ("hasNot" in condition) {
			return { field: condition.field, hasNot: labelIdOf(condition.hasNot) ?? condition.hasNot }
		}
		return condition
	}

	/**
	 * A trigger whose conditions were typed as words (a bot's watch), read as its record keeps them: a
	 * number as a number, a value of a list as one the list has, a label by its id. With it, why it
	 * would never start, if it wouldn't.
	 */
	const typedTrigger = (trigger: EventTrigger): TypedTrigger => {
		const table = tableAsked(trigger)
		const read = {
			...trigger,
			conditions: conditionsOf(trigger).map((condition) => {
				if (!("is" in condition) || typeof condition.is !== "string") {
					return condition
				}
				const { field, is } = condition
				const kept = onRecords.fieldOf?.(trigger.on, field, table)
				return kept === "list"
					? byLabelId({ field, has: is })
					: kept === "number" && Number.isFinite(Number(is))
						? { field, is: Number(is) }
						: condition
			}),
		}
		return { trigger: read, never: eventProblems(read, onRecords)[0]?.why }
	}

	/** A definition with each label an issue trigger names by name kept as its id, so a rename doesn't break it. */
	const withLabelIds = (definition: Definition): Definition => {
		const { trigger } = definition
		if (
			(trigger.kind !== "event" && trigger.kind !== "date") ||
			trigger.on !== "issue" ||
			(trigger.conditions === undefined && trigger.any === undefined)
		) {
			return definition
		}
		return {
			...definition,
			trigger: {
				...trigger,
				...(trigger.conditions === undefined
					? {}
					: { conditions: trigger.conditions.map(byLabelId) }),
				...(trigger.any === undefined ? {} : { any: trigger.any.map(byLabelId) }),
			},
		}
	}

	/** Lets go of an automation's copy on the host, live or dry, whichever it is: the next is made anew. */
	const letGoCopy = (id: string, checkfuId: string) =>
		sql.run(
			`UPDATE automations SET
				checkfu_id = CASE WHEN checkfu_id = ?1 THEN NULL ELSE checkfu_id END,
				checkfu_digest = CASE WHEN checkfu_id = ?1 THEN NULL ELSE checkfu_digest END,
				dry_checkfu_id = CASE WHEN dry_checkfu_id = ?1 THEN NULL ELSE dry_checkfu_id END,
				dry_sent = CASE WHEN dry_checkfu_id = ?1 THEN NULL ELSE dry_sent END,
				copies_gone = copies_gone + 1
			WHERE id = ?2 AND (checkfu_id = ?1 OR dry_checkfu_id = ?1)`,
			checkfuId,
			id,
		)

	/** What became of the question a run's step asked; undefined while it waits for an answer. */
	const answerTo = (
		run: AutomationRun,
		approval: string,
		node: string,
		at: number,
	): "approved" | "declined" | "expired" | undefined => {
		const state = approvals.stateAt(approval, at)
		const since = approvals.get(approval)?.askedAt ?? at
		// nobody has answered in a while: said once for each question, before its day is over
		if (state === "asked" && at - since >= WAITING_LONG) {
			toldOfRun(
				run,
				"run_waiting_long",
				`Run ${run.number} still waits for your yes at ${node.replace(/__ask$/u, "")}. With no answer within a day of asking, it fails.`,
				waitingKey(approval),
				at,
			)
		}
		if (state !== undefined && state !== "asked") {
			// answered, it was withdrawn as it was settled (Approvals.ts); expired, nobody settled it
			notices.waitingPast(approval)
		}
		return state === undefined || state === "asked"
			? undefined
			: state === "used"
				? "approved"
				: state === "denied"
					? "declined"
					: "expired"
	}

	/** Asks a run's person, under the automation's bot, for a yes to exactly what a step will send. */
	const askOfStep = (
		run: AutomationRun,
		wait: {
			readonly id: string
			readonly node: string
			readonly visit: number
			readonly message: string
			readonly input: string
			readonly branch?: string
		},
		at: number,
	) => {
		const automation = existing(run.automation)
		const live = version(run.automation, run.version)
		const { node, visit, input } = wait
		const branch = wait.branch === undefined ? {} : { branch: wait.branch }
		approvals.ask(
			{
				id: wait.id,
				bot: live?.definition.bot ?? automation.createdBy,
				for: run.forPerson,
				day: new Date(at).toISOString().slice(0, 10),
				why: "An automation's step waits for a yes before it runs.",
				held: {
					command: STEP_HELD,
					input: JSON.stringify({ run: run.id, node, visit, input, ...branch }),
					key: `${run.id}:${node}:${visit}:${input}${wait.branch === undefined ? "" : `:${wait.branch}`}`,
				},
				shown: cardOf(
					[
						`${automation.title}, run ${run.number}`,
						["step", node.replace(/__ask$/u, "")],
						["for", `${run.forPerson}${run.outside ? " (marked outside)" : ""}`],
					],
					wait.message,
				),
			},
			at,
		)
	}

	/**
	 * A once automation is off once its moment is spent and no run of it is left. Not before: a run of
	 * one that is off is never started, and one going is stopped.
	 */
	const offOnceSpent = (id: string) =>
		sql.run(
			`UPDATE automations SET turned_on = 0 WHERE id = ? AND turned_on = 1
				AND (SELECT json_extract(live.definition, '$.trigger.once') FROM automation_versions AS live
					WHERE live.automation = automations.id AND live.number = automations.live) <= last_slot
				AND NOT EXISTS (SELECT 1 FROM automation_runs
					WHERE automation = automations.id AND dry = 0 AND state != 'ended')`,
			id,
		)

	/**
	 * A run ends: when, how, and that it has. Every way a run ends comes through here, inside its
	 * caller's one write, so no row is ever ended without a how or the reverse.
	 */
	const endRun = (
		run: string,
		how: EndedHow,
		actor: Actor,
		keys: { readonly how: string; readonly state: string },
	) => {
		sql.run("UPDATE automation_runs SET ended_at = ? WHERE id = ?", actor.at, run)
		// a yes it still waits for, in any of its branches, has nothing left to let on. SEEN: a stopped run's question stayed in
		// the Inbox, and answering it did nothing
		for (const { id } of rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			"SELECT id FROM approvals WHERE state = 'asked' AND substr(id, 1, length(?)) = ?",
			stepAskPrefix(run),
			stepAskPrefix(run),
		)) {
			approvals.settle(id, "withdrawn", null, actor.at, "Its run ended first.")
		}
		notices.automationPast(run, ["run_waiting_long"])
		records.set("automation_run", run, "ended_how", how, actor, keys.how)
		records.set("automation_run", run, "state", "ended", actor, keys.state)
		const ended = runOf(run)
		if (ended !== undefined) {
			offOnceSpent(ended.automation)
		}
	}

	/** A queued run ends unstarted, saying why in the trigger kept. */
	const stopRun = (id: string, run: string, why: string, at: number) => {
		const actor = automationsActor(at)
		endRun(run, "stopped", actor, { how: `stop:${run}:how`, state: `stop:${run}` })
		sql.run("UPDATE automation_triggers SET why = ? WHERE automation = ? AND run = ?", why, id, run)
	}

	/** Whom a run gone on with, or had again, is for: the person whose the automation is. */
	const goesOnFor = (run: AutomationRun): string => runsAsPerson(existing(run.automation))

	/** Whether an automation may run as this person: a member, and no viewer. */
	const doesWork = (person: string): boolean => any(sql, `SELECT 1 WHERE ${DOES_WORK("?")}`, person)

	/** Tells a member an automation is theirs to take over, and how; see `handOver`. */
	const offered = (id: string, person: string, why: string, at: number, key: string): void =>
		notices.fromAutomation(
			{
				person,
				automation: id,
				reason: "automation_offered",
				why: `${why} Open it and turn it on with a bot of yours: from then it acts and spends as you.`,
				key: `offered:${key}`,
			},
			at,
		)

	/** Its queued runs end unstarted. */
	const stopQueued = (id: string, why: string, at: number) => {
		for (const { run } of rows(
			sql,
			Schema.Struct({ run: Schema.String }),
			// a dry run sends nothing: it goes on while the automation is off, as a draft's try does
			"SELECT id AS run FROM automation_runs WHERE automation = ? AND state = 'queued' AND dry = 0 ORDER BY number",
			id,
		)) {
			stopRun(id, run, why, at)
		}
		sql.run(
			"UPDATE automations SET waiting = (SELECT COUNT(*) FROM automation_runs WHERE automation = ? AND state = 'queued') WHERE id = ?",
			id,
			id,
		)
	}

	return {
		read,
		typedTrigger,
		existing,
		tooled,
		runsAsPerson,
		scheduled,
		matchingNow,
		queues,
		dated,
		waitingOn,
		rowOf,
		projectOf,
		startedBy,
		version,
		cannotStart,
		admit,
		runOf,
		keyedAs,
		deliveredTo,
		mustTestAlone,
		lifeOf,
		waitingOnOf,
		told,
		turned,
		putRight,
		endTold,
		settingOf,
		secretsFor,
		turnedOnOnce,
		saveVersion,
		checked,
		checkAgain,
		paused,
		listeningTo,
		runsOf,
		heardOf,
		eventBody,
		queueBody,
		sampleOf,
		matchLine,
		matchHappened,
		admitHappened,
		givenTo,
		letGoCopy,
		answerTo,
		askOfStep,
		endRun,
		offOnceSpent,
		stopRun,
		goesOnFor,
		doesWork,
		offered,
		stopQueued,
		sql,
		records,
		approvals,
		notices,
		whose,
	}
}

export type AutomationsCore = ReturnType<typeof makeAutomationsCore>
