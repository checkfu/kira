import type { ToolAction } from "./AutomationTools.ts"
import type { Approval } from "./Approvals.ts"
import { Definition, Problem, TriggerKind, conditionsOf } from "./AutomationDefinition.ts"
import type { Trigger } from "./AutomationDefinition.ts"
import type { Happening } from "./AutomationEvents.ts"
import { EndedHow } from "./AutomationRunTypes.ts"
import type { Happened, RunListed } from "./AutomationRunTypes.ts"
import type { OutwardPolicy } from "./Outward.ts"
import type { RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import type { HeldSecret } from "./SecretRefs.ts"
import { Flag, any } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { Effect, Schema } from "effect"

// Automations: a trigger and steps that Checkfu runs, while kira keeps the record and decides.
// An automation is a record at the top of the workspace (it may name a project). What it does
// is a version: one value kept by its digest. Every save makes a new draft, and nothing live
// changes until a person turns the version they were shown on. Runs, triggers and Checkfu's copy
// come in their own parts; here are the record, its versions, and on and off.

/** Who admits triggers and queues runs: kira itself. */
export const AUTOMATIONS = "automations"
export const automationsActor = (at: number): Actor => ({
	by: AUTOMATIONS,
	kind: "system",
	for: null,
	door: "system",
	at,
})

/** A definition as stored and digested: its fields in the schema's order. */
/** `{{nodes.<step>.output}}` alone, as a person or bot writes what a step gave back. */
const WHOLE_OUTPUT = /\{\{\s*nodes\.([A-Za-z0-9_-]+)\.output\s*\}\}/gu

const readDefinition = Schema.decodeSync(Schema.fromJsonString(Definition))

/**
 * A definition whose texts take what an agent step answered by its words: an agent step gives
 * back `{text}`, and its whole output in a text reads as that JSON.
 */
export const withAgentWords = (definition: Definition): Definition => {
	const text = JSON.stringify(definition)
	const said = text.replaceAll(WHOLE_OUTPUT, (whole, id: string) =>
		definition.steps[id]?.kind === "agent" ? `{{nodes.${id}.output.text}}` : whole,
	)
	return said === text ? definition : readDefinition(said)
}

export const canonicalText = (definition: Definition): string =>
	JSON.stringify(Schema.encodeSync(Definition)(definition))

/**
 * Where an automation stands, one state at a time:
 * - Archived: put away; nothing of it runs.
 * - Off: no version runs. Never turned on, turned off by a person, or by itself after failing.
 * - On: this version runs when its trigger fires.
 * - Failing: on, and its last runs failed, this many in a row. At its limit it turns itself off.
 */
export const Standing = Schema.Union([
	Schema.TaggedStruct("Archived", {}),
	Schema.TaggedStruct("Off", {}),
	Schema.TaggedStruct("On", { version: Schema.Int }),
	Schema.TaggedStruct("Failing", { version: Schema.Int, inRow: Schema.Int }),
	/** on, and its live version starts from a trigger no product offers any more */
	Schema.TaggedStruct("TriggerRemoved", {}),
])
export type Standing = typeof Standing.Type

/** What a trigger may once have been on, and no product offers any more. */
/** Why a failed run is not gone on with once the automation is someone else's. */
export const ranAsWords = (name: string): string =>
	`That run was for ${name}, whom it no longer runs as, and a retry goes on from what it had. Run it again from the start instead.`

export const REMOVED_ON: ReadonlySet<string> = new Set(["error", "deploy"])

/** The chain of automations `id` waits behind: the one it names, else the longest waiting. */
export const chainTo = (
	id: string,
	chains: ReadonlyArray<ReadonlyArray<string>>,
): ReadonlyArray<string> =>
	chains.find((chain) => chain.includes(id)) ??
	chains.reduce<ReadonlyArray<string>>(
		(longest, chain) => (chain.length > longest.length ? chain : longest),
		[],
	)

/** The one place an automation's standing is worked out from what is kept of it. `liveOn` is
 * what its live version's trigger is on, when it is an event one: a trigger on what no product
 * offers any more stands as removed, and starts nothing. */
export const standingOf = (
	automation: {
		readonly on: boolean
		readonly live: number | null
		readonly errorsInRow: number
		readonly archived: boolean
	},
	liveOn?: string | null,
): Standing => {
	if (automation.archived) {
		return { _tag: "Archived" }
	}
	if (!automation.on || automation.live === null) {
		return { _tag: "Off" }
	}
	if (liveOn !== undefined && liveOn !== null && REMOVED_ON.has(liveOn)) {
		return { _tag: "TriggerRemoved" }
	}
	return automation.errorsInRow > 0
		? { _tag: "Failing", version: automation.live, inRow: automation.errorsInRow }
		: { _tag: "On", version: automation.live }
}

/**
 * The version that is on, as its standing says: the one that runs (On, Failing), or the live one
 * whose trigger no product offers any more, which is on and starts nothing. None while it is off
 * or archived.
 */
export const versionOn = (standing: Standing, live: number | null): number | null => {
	switch (standing._tag) {
		case "On":
		case "Failing":
			return standing.version
		case "TriggerRemoved":
			return live
		case "Archived":
		case "Off":
			return null
	}
}

export const Automation = Schema.Struct({
	id: Id,
	title: Title,
	description: Description,
	project: Schema.NullOr(Id),
	/** The newest version's number: 0 before the first draft. */
	latest: Schema.Int,
	latestDigest: Schema.NullOr(Schema.String),
	/** How many problems the newest version has: it can be turned on only with none. */
	latestProblems: Schema.Int,
	/** The version that is on, or was last on; null before any was. */
	live: Schema.NullOr(Schema.Int),
	liveDigest: Schema.NullOr(Schema.String),
	on: Schema.Boolean,
	/** The person who turned the live version on: its runs are for them. */
	turnedOnBy: Schema.NullOr(Schema.String),
	errorLimit: Schema.Int,
	errorsInRow: Schema.Int,
	runs: Schema.Int,
	/** When its webhook address was last made; null before one was. */
	hookMadeAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The bot that made it from its chat, when one did; null when a person made it. */
	madeByBot: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	archived: Schema.Boolean,
	/**
	 * Where it stands. Null only in an answer from a board before this was sent: its reader works
	 * it out with `standingOf`, the same way.
	 */
	standing: Schema.NullOr(Standing).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Automation = typeof Automation.Type

export const AutomationVersion = Schema.Struct({
	automation: Id,
	number: Schema.Int,
	digest: Schema.String,
	definition: Definition,
	problems: Schema.Array(Problem),
	/** Who saved it: a person, or a bot for its person. */
	by: Schema.String,
	/** Its words are from a bot its person doesn't trust: the turn-on screen says so plainly. */
	outside: Schema.Boolean,
	at: Schema.Int,
})
export type AutomationVersion = typeof AutomationVersion.Type

export const NewAutomation = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	project: Schema.optional(Schema.NullOr(Id)),
	/**
	 * Its first version, saved in the same change: an automation a person writes is made by their
	 * first save, so one they leave unwritten is never made at all.
	 */
	definition: Schema.optional(Definition),
	/** The automation it is a copy of: words it saves unchanged keep the mark they have there. */
	copyOf: Schema.optional(Id),
	/** The bot that made it from its chat; left out, a person made it. */
	madeByBot: Schema.optional(Schema.NullOr(Schema.String)),
})
export type NewAutomation = typeof NewAutomation.Type

export const AutomationField = Schema.Literals(["title", "description", "project", "archived"])
export type AutomationField = typeof AutomationField.Type

/** What a save answers: the version it made, from which, and what stands in its way. A draft
 * whose webhook start has no address yet is given one at its first save; `address` is the one
 * made by this save, said the once, and null when there is none to say. Absent from an answer an
 * older server gave, and it reads as null. */
export const DraftSaved = Schema.Struct({
	from: Schema.Int,
	to: Schema.Int,
	digest: Schema.String,
	problems: Schema.Array(Problem),
	address: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type DraftSaved = typeof DraftSaved.Type

export const FIELDS = {
	title: Title,
	description: Description,
	project: Schema.NullOr(Id),
	archived: Schema.Boolean,
} satisfies Record<AutomationField, Schema.Codec<Value>>

export const automationType = (sql: Sql): RecordType => ({
	name: "automation",
	table: "automations",
	fields: FIELDS,
	// what only the server writes: a new draft, and turning a version on or off
	facts: ["latest", "live", "turned_on", "hook_made_at"],
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound")
		}
	},
	// archived, it is off: an archive turns it off in the same step, and its webhook address
	// takes nothing more, so the signing secret's value kept for its check goes with it
	follow: (record, field, to) => {
		if (field === "archived" && to === true) {
			sql.run("UPDATE automations SET turned_on = 0 WHERE id = ?", record["id"] ?? null)
			sql.run("DELETE FROM webhook_verify_secrets WHERE automation = ?", record["id"] ?? null)
		}
	},
})

/** What the list says of an automation beyond its own fields: its bot, how it last ran, when it runs next, and what it spent today. */
export const AutomationGlance = Schema.Struct({
	id: Id,
	/** the live version's bot, or the newest version's before one was on */
	bot: Schema.NullOr(Schema.String),
	/** its newest ended run that was not a try */
	lastRun: Schema.NullOr(Schema.Struct({ number: Schema.Int, endedHow: EndedHow, at: Schema.Int })),
	/** on, when its schedule's next slot or its queue's next ask falls; null when nothing is planned */
	nextRunAt: Schema.NullOr(Schema.Int),
	/** cents its runs made since midnight UTC have spent */
	spentToday: Schema.Int,
	/** cents its runs made since the first of this month, UTC, have spent */
	spentMonth: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	/**
	 * the kind of trigger of the version `bot` is read from: the live version's, or the newest
	 * version's before one was on; null before any version. Defaults to null when absent, so an app
	 * newer than its server reads a glance without it
	 */
	trigger: Schema.NullOr(TriggerKind).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * when its newest ended test (a dry run) ended; null with none. A test is not a run, so
	 * `lastRun` leaves it out. Defaults to null when absent, as `trigger` does
	 */
	lastTestAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * whether kira runs it itself, its steps needing no agent service; false when absent, so an app
	 * newer than its server says what it said before
	 */
	local: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** the bot that made it from its chat, when one did; null when a person made it */
	madeByBot: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type AutomationGlance = typeof AutomationGlance.Type

export const DAY = 86_400_000
/** When the month of a moment began, UTC. */
export const monthOf = (at: number): number => {
	const day = new Date(at)
	return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)
}

export const Row = Schema.Struct({
	...Automation.fields,
	on: Flag,
	archived: Flag,
})
export const RowWithLiveOn = Schema.Struct({
	...Row.fields,
	liveOn: Schema.NullOr(Schema.String),
})
export const automationOf = (
	row: typeof Row.Type & { readonly liveOn?: string | null },
): Automation => {
	const on = row.on === 1
	const archived = row.archived === 1
	return { ...row, on, archived, standing: standingOf({ ...row, on, archived }, row.liveOn) }
}

export const SELECT = `SELECT id, title, description, project, latest, latest_digest AS latestDigest,
	latest_problems AS latestProblems, live, live_digest AS liveDigest, turned_on AS "on",
	turned_on_by AS turnedOnBy, error_limit AS errorLimit, errors_in_row AS errorsInRow, runs,
	made_by_bot AS madeByBot, hook_made_at AS hookMadeAt, archived, created_by AS createdBy,
	created_at AS createdAt, updated_at AS updatedAt
	FROM automations`

/** The record's read, with what the live version's event trigger is on: a trigger no product
 * offers any more reads so its automation can stand as removed. */
export const SELECT_WITH_LIVE_ON = SELECT.replace(
	"\tFROM automations",
	`, (SELECT json_extract(v.definition, '$.trigger.on') FROM automation_versions v
		WHERE v.automation = automations.id AND v.number = automations.live) AS liveOn
	FROM automations`,
)

export const VersionRow = Schema.Struct({
	...AutomationVersion.fields,
	definition: Schema.fromJsonString(Definition),
	problems: Schema.fromJsonString(Schema.Array(Problem)),
	outside: Flag,
})
export const VERSION = `SELECT automation, number, digest, definition, problems, by, outside, at FROM automation_versions`

/** Whose a bot is, and what a person is called: what decides and says who an automation runs as. */
export interface Whose {
	/** a bot's person, by its id; undefined for anything that isn't a bot of this workspace */
	readonly ownerOf: (bot: string) => string | undefined
	/** one of a person's secrets, by its name, and where the agent service keeps its value */
	readonly secretOf: (person: string, name: string) => HeldSecret | undefined
	/** a person's name, by their email, or the email when they have none */
	readonly nameOf: (person: string) => string
	/** why an act step's input does not fit its command, or null (AutomationActs.ts); absent, not asked */
	readonly actProblem?: (command: string, input: Schema.Json) => string | null
	/**
	 * why a tool step can't run (AutomationTools.ts), or null; the policy the tool's own is, when
	 * it is one a person confirmed. Absent, not asked, and a tool step is a problem.
	 */
	readonly toolProblem?: (
		bot: string,
		connection: string | null,
		action: ToolAction | null,
		input: unknown,
		/** whom the run acts as; absent, not asked */
		person: string | undefined,
	) => string | null
	readonly toolPolicy?: (bot: string, connection: string, tool: string) => OutwardPolicy | undefined
	/** whether what a connection reads may carry words from outside; absent, it may */
	readonly bringsOutside?: (connection: string) => boolean
	/**
	 * an open ask for a yes, as a run for this person is told it (ApprovalWords.ts), as happening to
	 * the bot that asks; absent, none is told
	 */
	readonly askWaiting?: (approval: Approval, person: string) => Happened
	/** whether this workspace has an agent service; absent, it has */
	readonly agentService?: boolean
}

/** Whether a trigger is "a message mentions somebody": one a later edit that names them is too. */
export const waitsForMention = (trigger: Extract<Trigger, { readonly kind: "event" }>): boolean =>
	trigger.on === "message" &&
	trigger.when?.kind === "created" &&
	conditionsOf(trigger).some(
		(condition) => condition.field === "mentioned" && "is" in condition && condition.is === true,
	)

/** What is told of a bot's ask for a yes: what it made is of the moment it asked. */
export const ASKS: ReadonlySet<Happening> = new Set(["asked_approval", "approval_waiting"])

/** A page of the workspace's runs, and where the next one starts; null when there is none. */
export interface RunsPage {
	readonly entries: ReadonlyArray<RunListed>
	readonly cursor: string | null
}
