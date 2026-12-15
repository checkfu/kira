import { STEP_HELD, stepAskPrefix } from "./Approvals.ts"
import { mayReadHome, readable } from "./Channels.ts"
import type { CannotRun } from "./Bots.ts"
import { OutwardPolicy, startingPolicy, strictest } from "./Outward.ts"
import { Effect, Schema } from "effect"
import {
	canHappen,
	EVENT_FACTS,
	EVENT_RECORDS,
	EventOn,
	Happening,
	heardOn,
	isOn,
	NEW_EVENT_FIELDS,
} from "./AutomationEvents.ts"
import {
	comeBetween,
	DATE_TRIGGER,
	dateKey,
	dateProblems,
	DATES_EVERY,
	DATES_FROM,
	nextCome,
} from "./AutomationDates.ts"
import { changedInput, inputWords } from "./AutomationFill.ts"
import { couldHold, RunOn, watchesInside } from "./AutomationHere.ts"
import type { AutomationsOnRecord } from "./AutomationHere.ts"
import { graphOf } from "./AutomationGraph.ts"
import { localSafe, needsHostAt, needsHostWords } from "./AutomationLocal.ts"
import { localStep, makeStepOutputs } from "./AutomationOutputs.ts"
import { arriving, PACE_FIELDS, queueMostOf, ROOM } from "./AutomationPace.ts"
import {
	END_REASON,
	endMessage,
	endWords,
	Notify,
	NOTIFY_USUAL,
	WAITING_LONG,
} from "./AutomationTells.ts"
import type { Translated } from "./AutomationGraph.ts"
import {
	aboutChange,
	BY_FIELDS,
	Condition,
	holdsCondition,
	listOf,
	OPERATOR_WORDS,
	fits,
	operatorOf,
	valueOf,
	WAS,
} from "./Conditions.ts"
import { isZone, nextSlot, parseCron } from "./Cron.ts"
import { formatProblemsOf } from "./AutomationFormat.ts"
import { decideProblem } from "./AutomationDecide.ts"
import { parallelProblems } from "./AutomationParallel.ts"
import { RuleTest, testProblem } from "./RuleTests.ts"
import { digestOf } from "./Docs.ts"
import { afterRules, rulesKept } from "./TriageOrder.ts"
import { prefixHere } from "./Issues.ts"
import { emailOf, personOnly } from "./People.ts"
import { RUN_ORDER, runCursor, runsAfter, runsWhere, waitsForYesOf } from "./RunList.ts"
import type { RunFilter } from "./RunList.ts"
import { repoName } from "./Projects.ts"
import type { AutomationNoticeReason, Line, Notices } from "./Notices.ts"
import { waitingKey } from "./Notices.ts"
import { withMessageFacts, withNewMentions } from "./ChatEvents.ts"
import { fieldsOf } from "./DataTables.ts"
import { cellFields, cellsMoved, cellsNamed, columnIn, columnsInWords } from "./RowEvents.ts"
import type { ColumnWords } from "./RowEvents.ts"
import { fieldAsked, subjectWords } from "./FieldWords.ts"
import { stillToGive } from "./UnpickedConditions.ts"
import { nextWaited, WAITED_USUAL, Waited, waitedBetween } from "./ApprovalsWaiting.ts"
import type { NewMessage } from "./Messages.ts"
import type { Approval, Approvals } from "./Approvals.ts"
import type { Records, RecordType } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { REMADE_AGAIN_AFTER } from "./HostedBots.ts"
import { columnsIn, compileIds, Filter, RECORD_VIEWS, RecordView } from "./Questions.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { firstSavedOutside } from "./VersionWords.ts"
import { secretProblems } from "./SecretRefs.ts"
import type { HeldSecret, SecretOf } from "./SecretRefs.ts"
import { credentialWritten, WebHeaders, writtenOutWords } from "./WebHeaders.ts"

// Automations: a trigger and steps that Checkfu runs, while Kira keeps the record and decides.
// An automation is a record at the top of the workspace (it may name a project). What it does
// is a version: one value kept by its digest. Every save makes a new draft, and nothing live
// changes until a person turns the version they were shown on. Runs, triggers and Checkfu's copy
// come in their own parts; here are the record, its versions, and on and off.

/** The most steps one automation holds. */
export const STEPS_MOST = 100
/** The most items a loop goes through. */
export const LOOP_MOST = 50
/** The longest a wait step waits, in seconds: a week. */
export const WAIT_MOST = 7 * 24 * 60 * 60
/** How many failed runs in a row turn an automation off, unless its version says. */
export const ERROR_LIMIT = 3
/** The longest text a step holds: a prompt, a script, a template. */
const STEP_TEXT = 20_000

const Text = Schema.String.check(Schema.isMaxLength(STEP_TEXT))

/** A step's name in its automation: what other steps go to. */
export const StepId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/u))
/** Where a step goes next; null ends that branch. */
const Next = Schema.NullOr(StepId)

/** A tool in a connected app: both named outright, so the yes is for something known. */
const ToolRef = Schema.Struct({ connection: Schema.String, tool: Schema.String })

/**
 * How a request is tried again when it fails, before the step's failed path is taken: `times`
 * more tries after the first, a pause of `backoffSeconds` between them. The agent service takes at
 * most three attempts of a request, so at most two more. A retry sends the same request with the
 * same change key, so one that went already is not done twice by a receiver that honours it.
 */
export const Retries = Schema.Struct({
	times: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2 })),
	backoffSeconds: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 })),
})
export type Retries = typeof Retries.Type

export const Step = Schema.Union([
	/**
	 * A session of the automation's bot, or of `bot` when it names another of the same person's:
	 * it works, then the run goes on with its summary.
	 */
	Schema.Struct({
		kind: Schema.Literal("agent"),
		prompt: Text,
		bot: Schema.optional(Schema.String),
		next: Next,
	}),
	/**
	 * An action in a connected app. Its connection and tool are named outright; null is one left
	 * to be filled in at run time, which is a problem. Only its input may be filled in then.
	 */
	Schema.Struct({
		kind: Schema.Literal("tool"),
		connection: Schema.NullOr(Schema.String),
		tool: Schema.NullOr(Schema.String),
		input: Schema.Json,
		next: Next,
		failed: Schema.optional(Next),
	}),
	/**
	 * A command of the door, run as the automation's bot for the run's person, with no model: its
	 * `input` is the command's own, and may hold templates. Which commands, and whether the input
	 * fits, are checked at save (AutomationActs.ts).
	 */
	Schema.Struct({
		kind: Schema.Literal("act"),
		command: Schema.String,
		input: Schema.Json,
		retries: Schema.optional(Retries),
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** A web request. Its host is named outright; only the path, headers and body may be filled in. */
	Schema.Struct({
		kind: Schema.Literal("web"),
		method: Schema.Literals(["GET", "POST", "PUT", "PATCH", "DELETE"]),
		url: Text,
		headers: Schema.optional(WebHeaders),
		body: Schema.optional(Text),
		retries: Schema.optional(Retries),
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** Code with no network: it reaches out only through the tools it names. */
	Schema.Struct({
		kind: Schema.Literal("code"),
		script: Text,
		tools: Schema.Array(ToolRef),
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** Paths by rule: the first whose rule holds, else `otherwise`. */
	Schema.Struct({
		kind: Schema.Literal("if"),
		// `when` is the text a person reads; with a `test` the rule is that comparison, and `when` says it
		rules: Schema.Array(Schema.Struct({ when: Text, next: Next, test: Schema.optional(RuleTest) })),
		otherwise: Next,
		/**
		 * A filter, "only continue if": its one rule's test holds and the run goes on, or the run ends
		 * as done, filtered out. It has no Otherwise.
		 */
		filter: Schema.optional(Schema.Literal(true)),
	}),
	/** Paths by a model's judgment: a question and a step for each answer. */
	Schema.Struct({
		kind: Schema.Literal("decide"),
		question: Text,
		paths: Schema.Record(Schema.String, Next),
	}),
	/**
	 * Format: makes text, or JSON when the template is JSON, from what the run holds. A `{{path}}` may
	 * be followed by formatters: `{{trigger.body.title | trim | truncate:60}}` (AutomationFormat.ts).
	 */
	Schema.Struct({ kind: Schema.Literal("transform"), template: Text, next: Next }),
	/** One step for each item of a list, at most fifty. */
	Schema.Struct({
		kind: Schema.Literal("loop"),
		items: Text,
		max: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: LOOP_MOST })),
		each: StepId,
		next: Next,
	}),
	/** A delay. */
	Schema.Struct({
		kind: Schema.Literal("wait"),
		seconds: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: WAIT_MOST })),
		next: Next,
	}),
	/** A yes or no from the person the run acts as. */
	Schema.Struct({ kind: Schema.Literal("approve"), message: Text, yes: Next, no: Next }),
	/** Another automation, run as a step. */
	Schema.Struct({ kind: Schema.Literal("sub"), automation: Id, next: Next }),
	/** Branches at once, then on together. */
	Schema.Struct({ kind: Schema.Literal("parallel"), branches: Schema.Array(StepId), next: Next }),
	/** The end, with what the run answers. */
	Schema.Struct({ kind: Schema.Literal("end"), result: Schema.optional(Text) }),
])
export type Step = typeof Step.Type
export type StepKind = Step["kind"]

/** The steps Checkfu runs today: a draft with any other cannot be turned on. */
export const STEPS_RUN: ReadonlySet<StepKind> = new Set<StepKind>([
	"agent",
	"act",
	"tool",
	"web",
	"code",
	"if",
	"decide",
	"loop",
	"wait",
	"approve",
	"sub",
	"parallel",
	"transform",
	"end",
])

/** A record's field an event trigger names. */
const FieldName = Schema.String.check(Schema.isMaxLength(64))

/** A value a field is compared with. */
export const EventValue = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null])

/**
 * Which change to a record starts an event trigger's run: its being made, a later change (to one
 * field, or to any), or either; or something that happens to it and is no change of a field, such
 * as a coding session ending. Absent, its being made or changed: what every one saved before meant.
 */
export const EventWhen = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("created") }),
	Schema.Struct({ kind: Schema.Literal("changed"), field: Schema.optional(FieldName) }),
	Schema.Struct({ kind: Schema.Literal("any") }),
	Schema.Struct({
		kind: Schema.Literal("happens"),
		event: Happening,
		/** for a bot's ask that nobody answers: how many minutes it has waited; left out, an hour */
		after: Schema.optional(Waited),
	}),
])
export type EventWhen = typeof EventWhen.Type

/**
 * A condition on the record as it is after the change (see Conditions.ts for every operator): a
 * field is a value, or a list it keeps has, or hasn't, one; `was.<field>` is the record as it was
 * before, and `by` and `by_kind` are who made the change. An issue's labels hold label ids: a label's name is taken when it is saved
 * and kept as its id.
 */
export const EventCondition = Condition
export type EventCondition = Condition

/** The most conditions an event trigger holds. */
export const CONDITIONS_MOST = 20

/** The longest text of a record an event run is given; past it, it is cut. */
export const EVENT_TEXT_MOST = 4000
/** What `trigger.body.change` says of a record an automation was run on by hand. */
const BY_HAND = "run by hand"
/** The newest records looked through for one that would start a try. */
const SAMPLES_READ = 50

/** Every condition of an event trigger: its fields, each as "is", then its conditions. */
export const conditionsOf = (trigger: {
	readonly fields?: Readonly<Record<string, typeof EventValue.Type>> | undefined
	readonly conditions?: ReadonlyArray<EventCondition> | undefined
}): ReadonlyArray<EventCondition> => [
	...Object.entries(trigger.fields ?? {}).map(([field, is]) => ({ field, is })),
	...(trigger.conditions ?? []),
]

/** What a trigger judges a record by: every condition, and a group of which one must hold. */
interface Conditioned {
	readonly fields?: Readonly<Record<string, typeof EventValue.Type>> | undefined
	readonly conditions?: ReadonlyArray<EventCondition> | undefined
	readonly any?: ReadonlyArray<EventCondition> | undefined
}

/** Every condition of a trigger and of its "any of these" group, to be checked as written. */
export const allConditionsOf = (trigger: Conditioned): ReadonlyArray<EventCondition> => [
	...conditionsOf(trigger),
	...(trigger.any ?? []),
]

/** A record's row as an event trigger reads it: each field's text, number or nothing. */
export type EventRow = Readonly<Record<string, string | number | null>>

/** A field's value as a change line gives it, as its row keeps it: a list as its JSON. */
const asKept = (value: unknown): string | number | null =>
	typeof value === "string" || typeof value === "number" || value === null
		? value
		: typeof value === "boolean"
			? value
				? 1
				: 0
			: JSON.stringify(value)

/**
 * Whether a record, as it is after a change, holds a condition; `was` is the record as it was, for a
 * `was.<field>` condition. A yes or no is kept as 1 or 0.
 */
export const holds = (
	record: EventRow | undefined,
	condition: EventCondition,
	was?: EventRow,
): boolean => holdsCondition(record, condition, was)

/**
 * Whether a record, as it is after a change, holds what a trigger asks: every one of its conditions,
 * and, when it names an "any of these" group, at least one of that group.
 */
export const holdsAll = (
	trigger: Conditioned,
	record: EventRow | undefined,
	was?: EventRow,
): boolean =>
	conditionsOf(trigger).every((condition) => holds(record, condition, was)) &&
	(trigger.any === undefined ||
		trigger.any.length === 0 ||
		trigger.any.some((condition) => holds(record, condition, was)))

/** The trigger's conditions that a stored record can answer, leaving what a change or an event says. */
const ofRecordOnly = (
	trigger: Conditioned,
	says: (field: string) => boolean,
): Pick<Conditioned, "conditions" | "any"> => ({
	conditions: conditionsOf(trigger).filter(({ field }) => !says(field)),
	any: (trigger.any ?? []).filter(({ field }) => !says(field)),
})

/**
 * Whether a change of this field ("created" for a record being made) is one that starts its run.
 * With none said, any change does, as every trigger saved before this.
 */
export const startsOn = (when: EventWhen | undefined, field: string): boolean => {
	switch (when?.kind ?? "any") {
		case "any":
			return true
		case "created":
			return field === "created"
		case "changed":
			return (
				field !== "created" &&
				(when?.kind !== "changed" || when.field === undefined || when.field === field)
			)
		// told as it happens (see `happened`), never as a line of history
		case "happens":
			return false
	}
}

/** What starts a run. */
export const Trigger = Schema.Union([
	/**
	 * By hand: the caller picks the key. With `on`, it is run on a record of that type, from the
	 * record's own menu, and its run is given that record as `trigger.body`.
	 */
	Schema.Struct({ kind: Schema.Literal("manual"), on: Schema.optional(RunOn) }),
	/** On a schedule: a cron line in a time zone. Missed slots are never caught up. */
	Schema.Struct({
		kind: Schema.Literal("schedule"),
		cron: Schema.String.check(Schema.isMaxLength(100)),
		timezone: Schema.String.check(Schema.isMaxLength(64)),
	}),
	/**
	 * Something happening in Kira: a change of one kind to a type of record, maybe in a project,
	 * holding its conditions after it. `fields` are conditions of "is", as written before
	 * `conditions` were.
	 */
	Schema.Struct({
		kind: Schema.Literal("event"),
		on: EventOn,
		project: Schema.optional(Id),
		when: Schema.optional(EventWhen),
		fields: Schema.optional(Schema.Record(Schema.String, EventValue)),
		conditions: Schema.optional(
			Schema.Array(EventCondition).check(Schema.isMaxLength(CONDITIONS_MOST)),
		),
		/** "Any of these": with it, one of these must hold besides every condition above. */
		any: Schema.optional(Schema.Array(EventCondition).check(Schema.isMaxLength(CONDITIONS_MOST))),
	}),
	/**
	 * A queue: the records a lake view's filters match. It is asked again at most once a minute
	 * after a change to a type of record it names, and each record newly matching starts one run,
	 * once.
	 */
	Schema.Struct({
		kind: Schema.Literal("queue"),
		view: RecordView,
		filters: Schema.Array(Filter).check(Schema.isMaxLength(10)),
		on: Schema.Array(
			Schema.Literals(["issue", "project", "doc", "row", "message", "code_session"]),
		).check(Schema.isMinLength(1)),
	}),
	/**
	 * A date a record holds, or so long before or after it: each record of the type, maybe in a
	 * project, holding its conditions when that moment comes, starts one run. A date moved starts
	 * another at its new moment; one unmoved never does again.
	 */
	Schema.Struct({
		...DATE_TRIGGER,
		project: Schema.optional(Id),
		conditions: Schema.optional(
			Schema.Array(EventCondition).check(Schema.isMaxLength(CONDITIONS_MOST)),
		),
		/** "Any of these": with it, one of these must hold besides every condition above. */
		any: Schema.optional(Schema.Array(EventCondition).check(Schema.isMaxLength(CONDITIONS_MOST))),
	}),
	/** A webhook: an address holding a long random secret. */
	Schema.Struct({ kind: Schema.Literal("webhook") }),
	/** An email to an address made for it. */
	Schema.Struct({ kind: Schema.Literal("email") }),
])
export type Trigger = typeof Trigger.Type

/** A trigger's kind alone, as each kind of `Trigger` names itself. */
export const TriggerKind = Schema.Union(Trigger.members.map((member) => member.fields.kind))
export type TriggerKind = typeof TriggerKind.Type

/** What an automation does: one version of it. */
export const Definition = Schema.Struct({
	trigger: Trigger,
	start: StepId,
	steps: Schema.Record(StepId, Step),
	/**
	 * The bot whose connections its steps use, and whose sessions its agent steps are. A draft may
	 * leave it empty while nobody has picked one (a workspace with no bot yet): it saves, and says
	 * "Pick who it runs as" as its one problem, which keeps it from being turned on.
	 */
	bot: Schema.String.check(Schema.isMaxLength(200)),
	/** The most one run may spend, in cents. */
	budget: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
	/** How many failed runs in a row turn it off. */
	errorLimit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
	/** Which ends of its runs are told, and where; left out, as NOTIFY_USUAL. */
	notify: Schema.optional(Notify),
	...PACE_FIELDS,
})
export type Definition = typeof Definition.Type

/** Why a draft cannot be turned on, at a step or on the whole. */
export const Problem = Schema.Struct({ step: Schema.NullOr(Schema.String), why: Schema.String })
export type Problem = typeof Problem.Type

/** A step that reaches outside: what its yes is for. */
const OUTWARD: ReadonlySet<StepKind> = new Set<StepKind>(["tool", "web", "code"])

/** The policy a person picked for each outward step when they turned a version on (Outward.ts). */
export const Policy = OutwardPolicy
export const Policies = Schema.Record(StepId, Policy)
export type Policies = typeof Policies.Type

/** What a draft with no bot says: the one thing to fix before it can be turned on. */
export const NO_BOT = "Pick who it runs as."

/** Why a version's bot can't run it, said of that bot by name, with what its person can do. */
const BOT_CANNOT: Readonly<Record<CannotRun, (name: string) => string>> = {
	Unknown: () => "Its bot isn't one this workspace has. Pick one under Runs as.",
	Disconnected: (name) =>
		`${name}'s sign-in has ended, so it can't run this. Pick another under Runs as, or connect it again.`,
	Paused: (name) =>
		`${name} is paused, so it can't run this. Resume it, or pick another under Runs as.`,
	ReadOnly: (name) =>
		`${name} may only read, so it can't run this. Let it change things, or pick another under Runs as.`,
}

/**
 * What a run that a filter stopped says of itself, in the reason kept with it: this and the step's
 * name. It is a run that is done, not one that failed.
 */
export const FILTERED = "filtered:"

/** The filter that stopped a run, from the reason kept with it; none for any other. */
export const filteredAt = (why: string | null): string | null =>
	why !== null && why.startsWith(FILTERED) ? why.slice(FILTERED.length) : null

/** A step's places to go next. */
const exitsOf = (step: Step): ReadonlyArray<string | null> => {
	switch (step.kind) {
		case "if":
			return [...step.rules.map((rule) => rule.next), step.otherwise]
		case "decide":
			return Object.values(step.paths)
		case "approve":
			return [step.yes, step.no]
		case "loop":
			return [step.each, step.next]
		case "parallel":
			return [...step.branches, step.next]
		case "end":
			return []
		case "tool":
		case "web":
		case "code":
		case "act":
			return [step.next, step.failed ?? null]
		default:
			return [step.next]
	}
}

/**
 * A URL's host, when it is named outright: https, a plain host (letters, digits, dots, dashes) with
 * a port if it has one, then a path, a query, a fragment or nothing, and nothing filled in before
 * that. A sign-in written before the host, a backslash or a host that runs on is not named: the
 * address would read as one host and go to another.
 */
const hostOf = (url: string): string | null => {
	const found = /^https:\/\/([\p{L}\p{N}.-]+(?::\d{1,5})?)(?:[/?#]|$)/u.exec(url)
	const port = found?.[1]?.split(":")[1]
	return found === null || (port !== undefined && Number(port) > 65_535) ? null : (found[1] ?? null)
}

const RESERVED_V4: ReadonlyArray<readonly [number, number, number]> = [
	// [first octet, first of the second octet's range, last of it]: the ranges the agent service never calls
	[0, 0, 255],
	[10, 0, 255],
	[100, 64, 127],
	[127, 0, 255],
	[169, 254, 254],
	[172, 16, 31],
	[192, 168, 168],
	[198, 18, 19],
]

/**
 * Whether the agent service would call a host: a name with a dot that is not local, an address
 * that is not private, loopback, carrier-grade, test or multicast. Its own rule (WebhookUrl.ts), as far as a
 * host written outright can be told by its words; a host it refuses fails every run, with no word at save.
 */
const publicHost = (host: string): boolean => {
	const name = (host.split(":")[0] ?? "").toLowerCase().replace(/\.+$/u, "")
	if (
		name === "" ||
		name === "localhost" ||
		!name.includes(".") ||
		[".localhost", ".local", ".internal", ".arpa"].some((ending) => name.endsWith(ending))
	) {
		return false
	}
	const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(name)
	if (octets === null) {
		return true
	}
	const [first = 0, second = 0, third = 0] = octets.slice(1).map(Number)
	return !(
		first >= 224 ||
		RESERVED_V4.some(([one, from, to]) => first === one && second >= from && second <= to) ||
		(first === 192 && second === 0 && (third === 0 || third === 2)) ||
		(first === 198 && second === 51 && third === 100) ||
		(first === 203 && second === 0 && third === 113)
	)
}

/** What the board knows that a definition is checked against. */
export interface Checking {
	/** Whether this bot is connected and may act. */
	/** Why its bot can't run it now, and the bot's name; null when it can. */
	readonly botCannot: (bot: string) => { readonly why: CannotRun; readonly name: string } | null
	/** Whose a bot is, as an email; none for one this workspace doesn't have. Absent, not asked. */
	readonly botOwner?: (bot: string) => string | undefined
	/** Whether this automation stands, for a sub step. */
	readonly automationStands: (id: string) => boolean
	/** Whether another automation was ever turned on, for a step that runs it; absent, not asked. */
	readonly turnedOnOnce?: (id: string) => boolean
	/** The automation being checked: a sub step may not run itself. */
	readonly self: string
	/**
	 * What a record of this type keeps in this field, for an event trigger's values: nothing, a
	 * list (one value is never equal to it), one value of words, or a number. Absent, not asked.
	 */
	readonly fieldOf?: (
		type: string,
		field: string,
		/** the table a row's trigger names, whose columns its cells are */
		table?: string,
	) => "none" | "list" | "value" | "number"
	/** A table's columns in words, for what a condition on a row's cell compares with; absent, not asked. */
	readonly columnsOf?: (table: string) => ReadonlyArray<ColumnWords>
	/** Whether a label of this id stands, for a condition on an issue's labels; absent, not asked. */
	readonly labelStands?: (id: string) => boolean
	/** Why an act step's input does not fit its command, or null; absent, not asked. */
	readonly actProblem?: (command: string, input: unknown) => string | null
	/** Whether the agent service has this bot's address, to reach Kira's own actions by; absent, not asked. */
	readonly actDoor?: (bot: string) => boolean
	/** Why a tool step can't run, or null; absent, a tool step is a problem. */
	readonly toolProblem?: (
		bot: string,
		connection: string | null,
		tool: string | null,
		input: unknown,
	) => string | null
	/** Whether a channel of this id stands and is everyone's, to tell how runs end; absent, not asked. */
	readonly channelOpen?: (id: string) => boolean
	/** A secret of the person it runs as, by its name; absent, not asked. */
	readonly secretOf?: SecretOf
}

/** A record type with its article: "an issue", "a doc". */
export const an = (noun: string): string => `${/^[aeiou]/u.test(noun) ? "an" : "a"} ${noun}`

/** Why nothing starts an automation that listens for what Kira no longer has; undefined for others. */
export const startsNothing = (trigger: Trigger): string | undefined => {
	if (trigger.kind !== "event") {
		return undefined
	}
	const { retired, noun } = EVENT_RECORDS[trigger.on]
	return retired === true
		? `It waits for ${an(noun)}, and Kira has none any more, so nothing starts it. Pick another event.`
		: undefined
}

/** Why a step that calls a connected app can't run, and what does the same in Kira. */
export const NO_APPS =
	"Kira holds no connected apps yet, so it can't run. For something in Kira, such as posting a message or changing an issue, have an agent step do it: its bot acts in Kira."

/**
 * Why a draft cannot be turned on: a step of a kind that doesn't run, a tool or host left to be
 * filled in at run time, a step that goes nowhere that is one, a sub step of itself, a bot that
 * cannot act. None is a draft that can. Connections and the tools each allows are checked here
 * once the board holds them.
 */
/** The one table a row's trigger is about: its cells are that table's columns. */
const tableAsked = (trigger: Conditioned): string | undefined =>
	conditionsOf(trigger).flatMap((condition) =>
		condition.field === "table_id" && "is" in condition && typeof condition.is === "string"
			? [condition.is]
			: [],
	)[0]

/** Why an event trigger would never start: a field its record doesn't have, or a condition of the wrong kind for what is kept there. */
const eventProblems = (
	trigger: Pick<
		Extract<Trigger, { readonly kind: "event" }>,
		"on" | "when" | "fields" | "conditions" | "any"
	>,
	checking: Checking,
	/** a date's trigger is not a change: nothing says what a record was or who made it */
	byDate = false,
): ReadonlyArray<Problem> => {
	const { fieldOf, labelStands } = checking
	if (fieldOf === undefined) {
		return []
	}
	const { on } = trigger
	const { noun } = EVENT_RECORDS[on]
	const problems: Array<Problem> = []
	const never = (why: string) => problems.push({ step: null, why })
	const table = on === "row" ? tableAsked(trigger) : undefined
	const cells = [
		...(trigger.when?.kind === "changed" ? [trigger.when.field ?? ""] : []),
		...allConditionsOf(trigger).map(({ field }) =>
			field.startsWith(WAS) ? field.slice(WAS.length) : field,
		),
	].filter((field) => columnIn(field) !== undefined)
	if (on === "row" && cells.length > 0 && table === undefined) {
		never(
			`Its trigger asks about ${cells[0]}, a column, but not of which table: add a condition that table_id is the table's id.`,
		)
		return problems
	}
	if (trigger.when?.kind === "happens") {
		if (!canHappen(on, trigger.when.event)) {
			never(`It waits for ${an(noun)} to be "${trigger.when.event}", which never happens to one.`)
		} else if (trigger.when.after !== undefined && trigger.when.event !== "approval_waiting") {
			never(
				`It says how long to wait, but "${trigger.when.event}" starts it at once: only approval_waiting waits.`,
			)
		}
	} else if (EVENT_RECORDS[on].happensOnly === true) {
		never(
			`Kira keeps no history of ${an(noun)}, so say what happens to it: when {kind:"happens", event}.`,
		)
	}
	if (trigger.when?.kind === "changed" && trigger.when.field !== undefined) {
		const changing = trigger.when.field
		// what is worked out from a record is no field of it, so nothing says when it changes
		if (fieldOf(on, changing, table) === "none" || EVENT_FACTS[on]?.[changing] !== undefined) {
			never(`It starts when ${trigger.when.field} changes, which isn't a field ${an(noun)} has.`)
		}
	}
	const columns = table === undefined ? [] : (checking.columnsOf?.(table) ?? [])
	for (const condition of allConditionsOf(trigger)) {
		const { field } = condition
		const operator = operatorOf(condition)
		const { holds } = fieldAsked(on, field, columns).words
		const waits = stillToGive(holds, operator, valueOf(condition))
		const words = OPERATOR_WORDS[operator]
		// what it was before is a column of the same record; who made the change is words
		const column = field.startsWith(WAS) ? field.slice(WAS.length) : field
		const kept = BY_FIELDS.has(field)
			? "value"
			: column !== field && EVENT_FACTS[on]?.[column] !== undefined
				? "none"
				: fieldOf(on, column, table)
		if (byDate && aboutChange(field)) {
			never(
				`Its trigger asks about ${field}, but a date is not a change: nothing says what it was or who made it, so it never starts.`,
			)
		} else if (kept === "none") {
			never(
				`Its trigger asks for ${field}, which isn't a field ${an(noun)} has, so it never starts.`,
			)
		} else if (kept === "list" && operator === "is") {
			never(
				`Its trigger compares ${field} with one value, but ${an(noun)} keeps a list there, so it never starts: ask whether it has the value.`,
			)
		} else if (kept !== "list" && (operator === "has" || operator === "hasNot")) {
			never(
				`Its trigger asks whether ${field} has a value, but ${an(noun)} keeps one value there: ask whether it is the value.`,
			)
		} else if (!fits(kept === "list" ? "list" : kept === "number" ? "number" : "text", operator)) {
			never(
				kept === "list"
					? `Its trigger asks whether ${field} ${words}, but ${an(noun)} keeps a list there, so it never starts: ask whether it has the value, or is empty.`
					: kept === "number"
						? `Its trigger asks whether ${field} ${words}, but that is a number: ask whether it is, is more than, or is less than a number.`
						: `Its trigger asks whether ${field} ${words}, but that is words, not a number: ask whether it is, contains or starts with the words.`,
			)
		} else if (waits !== undefined) {
			never(
				`Its trigger asks about ${subjectWords(on, field, columns)} and compares it with nothing: ${waits}, or take the condition out.`,
			)
		} else if (on === "issue" && field === "labels" && labelStands !== undefined) {
			const label =
				"has" in condition ? condition.has : "hasNot" in condition ? condition.hasNot : ""
			if (label !== "" && !labelStands(label)) {
				never(`No label is called "${label}".`)
			}
		}
	}
	return problems
}

export const problemsOf = (definition: Definition, checking: Checking): ReadonlyArray<Problem> => {
	const problems: Array<Problem> = []
	const names = Object.keys(definition.steps)
	if (names.length === 0) {
		problems.push({ step: null, why: "It has no steps." })
	}
	if (names.length > STEPS_MOST) {
		problems.push({ step: null, why: `It has more than ${STEPS_MOST} steps.` })
	}
	if (definition.steps[definition.start] === undefined) {
		problems.push({ step: null, why: `It starts at ${definition.start}, which isn't a step.` })
	}
	if (definition.trigger.kind === "schedule") {
		if (parseCron(definition.trigger.cron) === undefined) {
			problems.push({ step: null, why: "Its schedule isn't a cron line of five fields." })
		}
		if (!isZone(definition.trigger.timezone)) {
			problems.push({ step: null, why: "Its schedule's time zone isn't one." })
		}
	}
	if (definition.trigger.kind === "queue") {
		try {
			compileIds(definition.trigger.view, definition.trigger.filters, 0)
		} catch (error) {
			problems.push({
				step: null,
				why: isRefused(error) ? `Its queue: ${error.message}` : "Its queue can't be asked.",
			})
		}
	}
	if (definition.trigger.kind === "event") {
		const why = startsNothing(definition.trigger)
		if (why !== undefined) {
			problems.push({ step: null, why })
		}
		problems.push(...eventProblems(definition.trigger, checking))
	}
	if (
		definition.notify?.to.kind === "channel" &&
		checking.channelOpen?.(definition.notify.to.channel) === false
	) {
		problems.push({
			step: null,
			why: "The channel it tells how its runs end isn't one everyone reads. Pick another, or the inbox.",
		})
	}
	if (definition.trigger.kind === "date") {
		const { on, conditions, any } = definition.trigger
		problems.push(
			...dateProblems(definition.trigger).map((why) => ({ step: null, why })),
			...eventProblems({ on, conditions, any }, checking, true),
		)
	}
	problems.push(...parallelProblems(definition), ...formatProblemsOf(definition))
	if (checking.secretOf !== undefined) {
		problems.push(...secretProblems(definition.steps, checking.secretOf))
	}
	if (definition.bot === "") {
		problems.push({ step: null, why: NO_BOT })
	} else {
		const cannot = checking.botCannot(definition.bot)
		if (cannot !== null) {
			problems.push({ step: null, why: BOT_CANNOT[cannot.why](cannot.name) })
		}
	}
	const onHost = definition.bot !== "" && !localSafe(definition)
	for (const [name, step] of Object.entries(definition.steps)) {
		if (!STEPS_RUN.has(step.kind)) {
			problems.push({ step: name, why: `A ${step.kind} step can't run yet.` })
		}
		for (const exit of exitsOf(step)) {
			if (exit !== null && definition.steps[exit] === undefined) {
				problems.push({ step: name, why: `It goes to ${exit}, which isn't a step.` })
			}
		}
		if (step.kind === "agent" && step.bot !== undefined && step.bot !== definition.bot) {
			// each bot a step names is held to what the automation's own is: it exists, may act, and
			// is the same person's, since a run acts as one person
			const cannot = checking.botCannot(step.bot)
			const owner = checking.botOwner?.(step.bot)
			const own = checking.botOwner?.(definition.bot)
			if (cannot !== null) {
				problems.push({ step: name, why: `Done by: ${BOT_CANNOT[cannot.why](cannot.name)}` })
			} else if (owner !== undefined && own !== undefined && owner !== own) {
				problems.push({
					step: name,
					why: "Done by: that bot is not the same person's as the one this automation runs as. A run acts as one person.",
				})
			}
		}
		// SEEN: a draft with a tool step was offered to turn on and failed its every run
		if (step.kind === "tool") {
			const why =
				checking.toolProblem === undefined
					? `A tool step calls a connected app: ${NO_APPS}`
					: checking.toolProblem(definition.bot, step.connection, step.tool, step.input)
			if (why !== null) {
				problems.push({ step: name, why })
			}
		}
		// a step left blank saves and turns on, and then fails every run, or is refused when it is sent
		if (step.kind === "agent" && step.prompt.trim() === "") {
			problems.push({ step: name, why: "It has no words for the bot: write what it is to do." })
		}
		if (step.kind === "code" && step.script.trim() === "") {
			problems.push({ step: name, why: "Its code is empty." })
		}
		const unasked = step.kind === "decide" ? decideProblem(step) : null
		if (unasked !== null) {
			problems.push({ step: name, why: unasked })
		}
		if (step.kind === "decide" && definition.bot === "") {
			problems.push({
				step: name,
				why: "It is decided by the model of the bot this runs as: pick one.",
			})
		}
		// the agent service reaches Kira's own actions by the bot's address, so it is refused as it is sent
		const acts = step.kind === "loop" ? definition.steps[step.each] : step
		if (acts?.kind === "act" && onHost && checking.actDoor?.(definition.bot) === false) {
			problems.push({
				step: name,
				why: "A Kira action beside a step the agent service runs needs a bot that lives in Kira. Pick one under Runs as.",
			})
		}
		if (step.kind === "code" && step.tools.length > 0) {
			problems.push({ step: name, why: `Its code calls tools in connected apps: ${NO_APPS}` })
		}
		if (step.kind === "if" && step.filter === true) {
			if (step.rules.length !== 1 || step.rules[0]?.test === undefined) {
				problems.push({ step: name, why: "A filter has one rule, and it is a comparison." })
			}
			if (step.otherwise !== null) {
				problems.push({
					step: name,
					why: "A filter ends the run, filtered out, when its comparison does not hold: it has no Otherwise.",
				})
			}
		}
		if (step.kind === "if") {
			for (const rule of step.rules) {
				const why = rule.test === undefined ? null : testProblem(rule.test)
				if (why !== null) {
					problems.push({ step: name, why })
				}
			}
		}
		if (step.kind === "web" && hostOf(step.url) === null) {
			problems.push({
				step: name,
				why: "Its host is left to be filled in at run time, or isn't https: name it.",
			})
		}
		const named = step.kind === "web" ? hostOf(step.url) : null
		if (named !== null && !publicHost(named)) {
			problems.push({
				step: name,
				why: "Its host isn't a public one: the agent service calls only public https addresses, never localhost, a local name or a private address.",
			})
		}
		if (step.kind === "web" && step.url.includes("#")) {
			problems.push({
				step: name,
				why: "Its address has a # in it: the agent service refuses one with a fragment. Leave it out.",
			})
		}
		// the agent service tries a request again only when it is a GET or HEAD (or a tool declared
		// safe to repeat): it refuses a graph that asks it of any other, so it is said here, not there
		if (
			(step.kind === "act" || (step.kind === "web" && step.method !== "GET")) &&
			step.retries !== undefined
		) {
			problems.push({
				step: name,
				why:
					step.kind === "act"
						? "An action can't be tried again yet: the agent service retries only GET requests. Take the retries off, or take the failure down its failed path."
						: `A ${step.method} request can't be tried again: the agent service retries only GET requests. Take the retries off.`,
			})
		}
		if (step.kind === "act") {
			const why = checking.actProblem?.(step.command, step.input) ?? null
			if (why !== null) {
				problems.push({ step: name, why })
			}
		}
		if (step.kind === "sub") {
			if (step.automation === checking.self) {
				problems.push({ step: name, why: "It runs itself." })
			} else if (!checking.automationStands(step.automation)) {
				problems.push({ step: name, why: "It runs an automation that isn't here." })
			}
		}
	}
	return [...problems, ...unsendableOf(definition, checking, problems)]
}

/**
 * What would stop this flow being sent to the agent service, for the steps nothing is said of yet:
 * a person hears it as they save, not once they turn it on. A flow Kira runs itself is never sent.
 */
const unsendableOf = (
	definition: Definition,
	checking: Checking,
	said: ReadonlyArray<Problem>,
): ReadonlyArray<Problem> => {
	if (definition.steps[definition.start] === undefined || localSafe(definition)) {
		return []
	}
	const made = graphOf(
		definition,
		checking.turnedOnOnce ?? (() => true),
		startingPolicies(definition),
		checking.secretOf === undefined ? { dry: true } : { secretOf: checking.secretOf },
	)
	const steps = new Set(said.map(({ step }) => step))
	return "graph" in made
		? []
		: made.problems.filter(({ step }) => step === null || !steps.has(step))
}

/**
 * Each outward step of a definition, with which of its inputs are fixed and which are filled in
 * at run time: what the turn-on screen shows, and what its policy starts as.
 */
export const outwardOf = (
	definition: Definition,
): ReadonlyArray<{ readonly step: string; readonly kind: StepKind; readonly fixed: boolean }> =>
	Object.entries(definition.steps).flatMap(([step, value]) => {
		if (!OUTWARD.has(value.kind)) {
			return []
		}
		const text = JSON.stringify(value)
		return [{ step, kind: value.kind, fixed: !text.includes("{{") }]
	})

/** The policies a version starts with: always for a step with fixed inputs, ask unless marked for the rest. */
export const startingPolicies = (definition: Definition): Policies =>
	Object.fromEntries(
		outwardOf(definition).map((each) => [each.step, startingPolicy("step", each)] as const),
	)

/** How deep a chain goes: a run started by a run started by a run, and no further. */
export const CHAIN_MOST = 3
/** How long a trigger's key is kept, so a repeat delivery is dropped: thirty days. */
export const TRIGGER_KEPT = 30 * 24 * 60 * 60 * 1000
/** How long the same body again is the same delivery, a sender's retry. After it, the same body is news. */
export const BODY_SAME_WITHIN = 10 * 60 * 1000

/** A webhook delivery or an email as it is known: by the sender's own key (an email's Message-ID), or by the digest of what it carried. */
export const Delivery = Schema.Union([
	Schema.TaggedStruct("Named", { key: Schema.String }),
	Schema.TaggedStruct("Carried", { digest: Schema.String }),
])
export type Delivery = typeof Delivery.Type

/** What started a run. */
export const Cause = Schema.Union([
	/** Run by hand by a person, or by a bot for its person. */
	Schema.Struct({ kind: Schema.Literal("manual") }),
	/** A schedule's slot, as a moment. */
	Schema.Struct({ kind: Schema.Literal("schedule"), slot: Schema.Int }),
	/** A change in Kira: which record, and which of its fields. */
	Schema.Struct({
		kind: Schema.Literal("event"),
		type: Schema.String,
		record: Schema.String,
		field: Schema.String,
	}),
	/** A date a record holds that came, or the moment so long from it: which record and date. */
	Schema.Struct({
		kind: Schema.Literal("date"),
		type: Schema.String,
		record: Schema.String,
		field: Schema.String,
	}),
	/** A webhook delivery. */
	Schema.Struct({ kind: Schema.Literal("webhook") }),
	/** An email to its address. */
	Schema.Struct({ kind: Schema.Literal("email") }),
	/** Something an earlier run did. */
	Schema.Struct({ kind: Schema.Literal("run"), run: Schema.String }),
])
export type Cause = typeof Cause.Type

/** What became of a trigger: a run, dropped and why, skipped, a repeat, or nothing while off. */
export const Admitted = Schema.Union([
	Schema.Struct({ outcome: Schema.Literal("admitted"), run: Schema.String }),
	Schema.Struct({ outcome: Schema.Literal("dropped"), why: Schema.String }),
	Schema.Struct({ outcome: Schema.Literal("skipped") }),
	Schema.Struct({ outcome: Schema.Literal("repeat") }),
	Schema.Struct({ outcome: Schema.Literal("off") }),
])
export type Admitted = typeof Admitted.Type

/** What became of a trigger that was kept: one that repeats, or meets an automation that is off, is not. */
const KeptOutcome = Schema.Literals(["admitted", "dropped", "skipped"])

/** How a run ended. Over its budget counts as failed. */
export const EndedHow = Schema.Literals(["done", "failed", "stopped", "over_budget"])
export type EndedHow = typeof EndedHow.Type

/** A trigger as kept: its key and what became of it. */
export const TriggerKept = Schema.Struct({
	key: Schema.String,
	outcome: KeptOutcome,
	why: Schema.NullOr(Schema.String),
	run: Schema.NullOr(Schema.String),
	at: Schema.Int,
})
export type TriggerKept = typeof TriggerKept.Type

/** Something that happened, as whoever saw it tells automations (see `happened`). */
export interface Happened {
	readonly on: EventOn
	readonly record: string
	readonly event: Happening
	/** What tells this time from another of the same: said twice with one key, it is one. */
	readonly key: string
	/** What it says beside the record. */
	readonly about?: EventRow
	/** Where it happened, when that is not the record: its project and its link are that one's. */
	readonly within?: { readonly type: "message"; readonly record: string }
	readonly actor: Actor
}

/** A trigger to admit: its key, its cause, and what came before it. */
export interface Trigger_ {
	readonly key: string
	readonly cause: Cause
	/** Its cause came from outside: a webhook, an email, an outside record, a marked run. */
	readonly outside: boolean
	/** For a run started by a run: the automations before it, nearest last. */
	readonly before?: ReadonlyArray<string>
	/** A try of a version that is not live: whom that one runs as. Otherwise, whom the live one does. */
	readonly forPerson?: string
	/** A smaller budget for this run; never more than the version's. A retry keeps the one it had. */
	readonly budget?: number
	/** What was delivered with it, as JSON: a webhook's body. */
	readonly input?: string
	/** A dry run: every outward step says what it would have sent instead of sending it. */
	readonly dry?: boolean
	/** The version it runs, when not the live one: a draft, run dry. */
	readonly version?: number
	/** A test: the step it stops after. */
	readonly only?: string
	/** A person's command that made it, as a retry is: its first line is theirs, under their key. */
	readonly by?: { readonly actor: Actor; readonly key: string }
	/** A delivery run again, by a person: its schedule slot was taken by the run before it. */
	readonly again?: boolean
	/**
	 * A key that is the same delivery only this long: an older trigger under it keeps its row,
	 * under a key of its own.
	 */
	readonly sameWithin?: number
}

/**
 * The kinds of step a test may stop after: those with one way on. A step that chooses a way (if,
 * decide, approve), holds others (loop, at once), runs another automation, or ends the run is
 * tested by trying the whole draft.
 */
export const STOPS_AFTER: ReadonlySet<Step["kind"]> = new Set([
	"agent",
	"act",
	"tool",
	"web",
	"code",
	"transform",
	"wait",
])

/**
 * A definition that stops after one step: that step's ways on are closed, and everything before
 * it is as it was, so the step is given what the steps before it really gave. What no step leads
 * to any more is left out: SEEN, the host refuses a workflow with a step nothing leads to.
 */
export const upTo = (definition: Definition, step: string): Definition => {
	const at = definition.steps[step]
	if (at === undefined || !STOPS_AFTER.has(at.kind) || !("next" in at)) {
		return definition
	}
	const cut: Definition["steps"] = {
		...definition.steps,
		[step]: { ...at, next: null, ...("failed" in at ? { failed: null } : {}) },
	}
	const reached = new Set<string>()
	const walk = [definition.start]
	for (let name = walk.pop(); name !== undefined; name = walk.pop()) {
		const here = cut[name]
		if (here !== undefined && !reached.has(name)) {
			reached.add(name)
			walk.push(...exitsOf(here).filter((next) => next !== null))
		}
	}
	return {
		...definition,
		steps: Object.fromEntries(Object.entries(cut).filter(([name]) => reached.has(name))),
	}
}

/**
 * Whether a version reaches outside content on its own: a web request does, and so does a tool of a
 * connection that may bring words from outside (a person says it does not, or it does: the default).
 */
const readsOutside = (
	definition: Definition,
	bringsOutside: (connection: string) => boolean,
): boolean =>
	Object.values(definition.steps).some(
		(step) =>
			step.kind === "web" ||
			(step.kind === "tool" && (step.connection === null || bringsOutside(step.connection))),
	)

/**
 * One step of a run as a person reads it: what went wrong there and what it gave back, as Checkfu
 * ran it, and what the step is, as its version wrote it. Checkfu keeps no step's filled-in input:
 * `written` is the step before anything was filled in, `filled` the same filled in by Kira, and
 * the page says which it shows.
 */
export const TraceStep = Schema.Struct({
	step: Schema.String,
	failed: Schema.NullOr(Schema.String),
	output: Schema.NullOr(Schema.Json),
	/** which kind of step it is; null for one Kira put in (a yes before an outward step) */
	kind: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the step as its version wrote it, as text: its `{{…}}` are not filled in */
	written: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the same with what Kira holds filled in, credentials hidden; null when nothing was */
	filled: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** false for a step of the version this run never came to */
	reached: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
	/** how long it took, where Checkfu timed it */
	tookMs: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the tokens its model read and wrote, where it used one */
	tokens: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what that cost, in millionths of a dollar */
	micros: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the way out it took, as Checkfu names it */
	went: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what kind of failure it was, in Checkfu's word, where it says */
	failedAs: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the loop or at-once step it stands inside; null on the run's own path */
	within: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** which of its loop's items this time was for, from 1, of how many; null outside a loop */
	item: Schema.NullOr(Schema.Struct({ at: Schema.Int, of: Schema.Int })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
})
export type TraceStep = typeof TraceStep.Type

/** A run to read the steps of: its run on Checkfu, the version it ran, and what started it. */
export interface Traced {
	/** its run on Checkfu; none for a run Kira ran itself, whose steps are in `ran` */
	readonly checkfuRun: string | null
	/** the steps of a run Kira ran itself, from its own table; null for one on Checkfu */
	readonly ran: ReadonlyArray<TraceStep> | null
	readonly definition: Definition | null
	readonly run: AutomationRun
	/** the body it started with, as kept: a webhook's, an event's, a person's; null with none */
	readonly input: string | null
}

/** What one outward step of a dry run would have done. */
export const DryStep = Schema.Struct({ step: Schema.String, would: Schema.Json })
export type DryStep = typeof DryStep.Type

export const AutomationRun = Schema.Struct({
	id: Schema.String,
	automation: Id,
	number: Schema.Int,
	version: Schema.Int,
	cause: Cause,
	triggerKey: Schema.String,
	forPerson: Schema.String,
	outside: Schema.Boolean,
	/** A dry run: its outward steps said what they would have sent; it counts toward no errors. */
	dry: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** A dry run's answer: what each outward step would have sent, as Checkfu gave it back. */
	result: Schema.NullOr(Schema.Array(DryStep)).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** The step a test of a draft stops after; null for a run of the whole of it. */
	only: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	budget: Schema.Int,
	spent: Schema.Int,
	depth: Schema.Int,
	state: Schema.Literals(["queued", "running", "waiting", "ended"]),
	endedHow: Schema.NullOr(EndedHow),
	/** Why it failed, in words, when it did and Kira could tell. */
	why: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	createdAt: Schema.Int,
	startedAt: Schema.NullOr(Schema.Int),
	endedAt: Schema.NullOr(Schema.Int),
	/** Kira ran its steps itself, without the agent service: `why` is in Kira's own plain words. */
	inKira: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type AutomationRun = typeof AutomationRun.Type

/** A run as a record: nothing about it is edited, only facts the server learns. */
export const automationRunType = (): RecordType => ({
	name: "automation_run",
	table: "automation_runs",
	fields: {},
	facts: ["state", "ended_how", "spent", "checkfu_run", "waiting_on", "stop_by"],
})

/** What a run started with, as its page shows it; `theirs`, from a server before every member read it. */
export const StartedWith = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("input"), words: Schema.String }),
	Schema.Struct({ kind: Schema.Literal("nothing") }),
	Schema.Struct({ kind: Schema.Literal("theirs") }),
])
export type StartedWith = typeof StartedWith.Type

/** One run with what it started with. */
export const RunRead = Schema.Struct({
	run: AutomationRun,
	started: StartedWith,
	/** It was stopped here, and the agent service has not stopped it yet: it may still be spending. */
	stillOnHost: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type RunRead = typeof RunRead.Type

/** A run as the workspace's runs list it: with its automation's title, and what it waits on. */
export const RunListed = Schema.Struct({
	...AutomationRun.fields,
	title: Schema.String,
	/** the step it waits at, while it waits */
	waitingOn: Schema.NullOr(Schema.String),
})
export type RunListed = typeof RunListed.Type

const RunRow = Schema.Struct({
	...AutomationRun.fields,
	cause: Schema.fromJsonString(Cause),
	outside: Flag,
	dry: Flag,
	inKira: Flag,
	result: Schema.NullOr(Schema.fromJsonString(Schema.Array(DryStep))),
})
/** A run as the list reads it, with the keys it is ordered by: the next page starts after them. */
const RunFound = Schema.Struct({
	...RunRow.fields,
	title: Schema.String,
	waitingOn: Schema.NullOr(Schema.String),
	endedRank: Schema.Int,
	whenRank: Schema.Int,
})
/** A run as its row holds it, its flags as yes or no. */
const runFrom = (row: typeof RunRow.Type): AutomationRun => ({
	...row,
	outside: row.outside === 1,
	dry: row.dry === 1,
	inKira: row.inKira === 1,
})
/** Whether Kira ran a run's steps itself: it started, and has no run on the host. */
const IN_KIRA = "(started_at IS NOT NULL AND checkfu_run IS NULL) AS inKira"
const RUN = `SELECT id, automation, number, version, cause, trigger_key AS triggerKey, for_person AS forPerson,
	outside, dry, result, only_step AS only, budget, spent, depth, state, ended_how AS endedHow, why,
	created_at AS createdAt, started_at AS startedAt, ended_at AS endedAt, ${IN_KIRA} FROM automation_runs`

/**
 * What Checkfu holds of an automation, as one value: the live version's digest and the policies it
 * was turned on with, since a yes asked for is part of the workflow.
 */
/**
 * The agent on Checkfu a version's agent steps run as, as part of what was sent: "|" and its bot's
 * own agent once a bot that lives in Kira has one there; nothing for a bot that connects from
 * outside, whose steps run as Kira's own agent. A twin sent before its bot had one is sent again.
 */
const runsAs = (definition: string) =>
	`COALESCE('|' || (SELECT agent FROM hosted_bots WHERE bot = json_extract(${definition}, '$.bot')
		AND agent IS NOT NULL AND vault IS NOT NULL), '')
		|| COALESCE((SELECT group_concat(hosted_bots.agent || '@' || hosted_bots.updated_at, ',') FROM json_each(${definition}, '$.steps') AS step
			JOIN hosted_bots ON hosted_bots.bot = json_extract(step.value, '$.bot')
				AND hosted_bots.agent IS NOT NULL AND hosted_bots.vault IS NOT NULL
			WHERE json_extract(step.value, '$.kind') = 'agent'
				AND json_extract(step.value, '$.bot') IS NOT json_extract(${definition}, '$.bot')), '')
		|| COALESCE((SELECT group_concat(link.id || ':' || link.state || ':' || link.owner || ':'
				|| COALESCE(tool.policy, '-') || ':' || COALESCE(tool.archived, '-'), ',')
			FROM json_each(${definition}, '$.steps') AS call
			JOIN connections AS link ON link.id = json_extract(call.value, '$.connection')
			LEFT JOIN connection_tools AS tool ON tool.connection = link.id
				AND tool.name = json_extract(call.value, '$.tool')
			WHERE json_extract(call.value, '$.kind') = 'tool'), '')`
/**
 * Where the agent service keeps each secret a version names: part of what was sent, so one added
 * again or taken away sends the version again. Nothing for a version that names none.
 */
const secretsOf = (definition: string) =>
	`COALESCE((SELECT '|secrets:' || group_concat(kept.pair, ',') FROM (
		SELECT secret.name || '=' || secret.credential AS pair FROM automation_secrets AS secret
		WHERE secret.owner = (SELECT lower(owner) FROM bots WHERE id = json_extract(${definition}, '$.bot'))
			AND instr(${definition}, 'secrets.' || secret.name) > 0
		ORDER BY secret.name) AS kept), '')`
const LIVE =
	"(SELECT live.definition FROM automation_versions AS live WHERE live.automation = automations.id AND live.number = automations.live)"
/**
 * How Kira writes what it sends. Raise it when the same version would be written another way, and
 * every automation that is on is sent again. 2: an act step's headers got through the door.
 */
const WRITTEN = "|written:2"
const SENT = `(automations.live_digest || '|' || automations.policies || ${runsAs(LIVE)} || ${secretsOf(LIVE)} || '${WRITTEN}')`

/** The pause as Workspace settings shows it. */
export interface Pause {
	readonly paused: boolean
	readonly by: string | null
	readonly at: number | null
	readonly stopped: number
}

/** Where the pause switch is kept, and what a run by hand is told while it is on. */
const PAUSED_SETTING = "automations_paused"
/** Who last paused or let them go again, and when. */
const PAUSED_BY = "automations_paused_by"
const PAUSED_AT = "automations_paused_at"
const PAUSED = "Automations are paused in Workspace settings."
/** After a version's digest: what the dry twin holds is that version's dry graph. */
const DRY = "|dry"
/** What a test adds to what its dry twin holds: the step the run stops after. `run` is the run. */
const ONLY = `COALESCE('|only:' || run.only_step, '')`
/** Turning on a queue: work what matches already too, or only what matches from now. */
export const Backlog = Schema.Literals(["work", "only_new"])
export type Backlog = typeof Backlog.Type

/** A queue's trigger key, before the record it matched. */
const QUEUE = "queue:"
/** How often a queue may be asked: once a minute. */
export const QUEUE_EVERY = 60_000
/** A child run's trigger key, before its parent run, step and visit. */
const CHILD = "run:"
/** How long the dry copy of a try that failed is kept on the agent service, for its retry. */
export const TRY_KEPT = 24 * 60 * 60_000
/** A run an act step started: its key is the change key the request carried. */
const ACTED = "act:"
/** A retry's trigger key, before the run it retries: what the runner knows it by. */
export const RETRY = "retry:"
/**
 * What a retry adds to what its automation's copy holds: a retry is sent the workflow with what the
 * run it retries had done kept (AutomationResume.ts), for that one run. `run` is the run.
 */
const RESUMES = `CASE WHEN run.trigger_key LIKE '${RETRY}%' THEN '|' || run.trigger_key ELSE '' END`
/** Something of the run an automation starts next on its live copy; null when none waits to. */
const ofNext = (what: string) =>
	`(SELECT ${what} FROM automation_runs AS run
		LEFT JOIN automation_runs AS was ON run.trigger_key = '${RETRY}' || was.id
		WHERE run.automation = automations.id AND run.state = 'queued' AND run.dry = 0
			AND run.version = automations.live AND ${ROOM}
		ORDER BY run.created_at, run.id LIMIT 1)`
const SENT_NEXT = `(${SENT} || COALESCE(${ofNext(RESUMES)}, ''))`
/** How the key of a run again begins: the run it was, then the caller's key, so it can be done twice. */
export const AGAIN = "again:"

/** The run a person had this one from, by a retry or by running it again; undefined for one of its own. */
const hadFrom = (run: AutomationRun): string | undefined => {
	const key = run.triggerKey
	return key.startsWith(RETRY)
		? key.slice(RETRY.length)
		: key.startsWith(AGAIN)
			? key.slice(AGAIN.length).split(":")[0]
			: undefined
}

/** The UTC day a moment falls on. */
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)

/** What an approval holds when a run's step waits for it: the yes or no goes to the run. */
export { STEP_HELD }

/** How long an address just replaced still works, so a sender being changed drops nothing. */
export const HOOK_OVERLAP = 10 * 60 * 1000

/**
 * Where a run is, each state its own variant, read off its columns here and nowhere else.
 *
 * - Queued: admitted, not yet taken by Checkfu.
 * - Running, or Waiting at a step (`on`) for a person or a time.
 * - Stopping: a person stopped it while it was going; Checkfu is being told, and it ends stopped.
 * - Ended, and how. A run that ended keeps who stopped it, but it is over: it reads Ended.
 */
export type RunLife =
	| { readonly _tag: "Queued" }
	| { readonly _tag: "Running" }
	| { readonly _tag: "Waiting"; readonly on: string | null }
	| { readonly _tag: "Stopping"; readonly by: string }
	| { readonly _tag: "Ended"; readonly how: string | null }

export const runLifeOf = (row: {
	readonly state: AutomationRun["state"]
	readonly endedHow: string | null
	readonly waitingOn: string | null
	readonly stopBy: string | null
}): RunLife => {
	if (row.state === "ended") {
		return { _tag: "Ended", how: row.endedHow }
	}
	if (row.state === "queued") {
		return { _tag: "Queued" }
	}
	if (row.stopBy !== null) {
		return { _tag: "Stopping", by: row.stopBy }
	}
	return row.state === "waiting" ? { _tag: "Waiting", on: row.waitingOn } : { _tag: "Running" }
}

/** Whether a run is with Checkfu: taken, and not over. */
export const isGoing = (life: RunLife): boolean =>
	life._tag === "Running" || life._tag === "Waiting" || life._tag === "Stopping"

const LifeRow = Schema.Struct({
	state: AutomationRun.fields.state,
	endedHow: Schema.NullOr(EndedHow),
	waitingOn: Schema.NullOr(Schema.String),
	stopBy: Schema.NullOr(Schema.String),
})

/** A retry about to start, and the run it goes on from, as Checkfu knows it. */
export interface Resumes {
	readonly run: string
	readonly from: string
	/**
	 * The run whose change keys it asks under, so that nothing done is done again: the first of the
	 * runs it retries, back to where the version changed. In another version a step of the same name
	 * may be another action, which must not be taken as done.
	 */
	readonly keyedAs: string
}

/** What the runner has to do: see `work`. */
export interface Work {
	readonly send: ReadonlyArray<{
		readonly id: string
		/** the bot its agent steps are sessions of */
		readonly bot: string
		readonly title: string
		readonly digest: string
		readonly checkfuId: string | null
		/** how many copies of it were let go before: the next one's key says so */
		readonly copiesGone: number
		readonly translated: Translated
		/** the run it starts next, when that is a retry: what it goes on from is put in what is sent */
		readonly resumes: Resumes | null
	}>
	/**
	 * Dry twins to send: the dry graph of the version an automation's next run tries. A graph Checkfu
	 * cannot run ends that run as failed, counted toward nothing.
	 */
	readonly drySend: ReadonlyArray<{
		readonly id: string
		readonly bot: string
		readonly run: string
		readonly title: string
		readonly digest: string
		readonly checkfuId: string | null
		/** how many copies of it were let go before: the next one's key says so */
		readonly copiesGone: number
		readonly translated: Translated
		readonly resumes: Resumes | null
	}>
	readonly start: ReadonlyArray<{
		readonly run: AutomationRun
		readonly checkfuId: string
		/** what a webhook delivered, as JSON */
		readonly input: string | null
	}>
	/**
	 * Runs of automations whose steps all need no agent service, which Kira runs itself: queued
	 * ones to start (`fresh`), and the ones going or waiting. Never in `start` or `follow`.
	 */
	readonly local: ReadonlyArray<{
		readonly run: AutomationRun
		readonly definition: Definition
		/** what a webhook delivered, as JSON */
		readonly input: string | null
		/** queued: to be started now */
		readonly fresh: boolean
		/** the automation is on, or the run is a try */
		readonly on: boolean
		/** a person asked it to stop */
		readonly stopBy: string | null
	}>
	/** Automations are paused: runs going are stopped, and none starts. */
	readonly paused: boolean
	/** Who paused them: each run stopped by the pause is recorded as stopped for them. */
	readonly pausedBy: string | null
	readonly follow: ReadonlyArray<{
		readonly run: string
		readonly checkfuRun: string
		readonly budget: number
		readonly on: boolean
		/** a person asked it to stop: it is cancelled, and ends stopped for them */
		readonly stopBy: string | null
	}>
	/** Runs that are over here and still going on the host, which failed to stop them: asked again. */
	readonly unstopped: ReadonlyArray<{
		readonly run: string
		readonly checkfuRun: string
		/** when the host first would not stop it */
		readonly since: number
	}>
}

/**
 * The fields of each record an event run is given: what a person would name, as its page and the
 * door show it. Listed, not left out, so a column added later stays Kira's own until it is named
 * here. SEEN: an issue's whole row led with original, status_before, archived_with, old_key,
 * counter and two ranks.
 */
export const EVENT_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map<
	string,
	ReadonlySet<string>
>([
	...NEW_EVENT_FIELDS,
	[
		"issue",
		new Set([
			"id",
			"number",
			"title",
			"description",
			"status",
			"priority",
			"assignee",
			"project",
			"parent",
			"delegate",
			"due",
			"estimate",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"project",
		new Set([
			"id",
			"title",
			"description",
			"status",
			"priority",
			"lead",
			"start",
			"target",
			"repo",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"doc",
		new Set([
			"id",
			"title",
			"text",
			"kind",
			"home",
			"project",
			"created_by",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"row",
		new Set([
			"id",
			"table_id",
			"cells",
			"assignee",
			"created_by",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"message",
		new Set([
			"id",
			"home_type",
			"home",
			"parent",
			"author",
			"by",
			"body",
			"resolved",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
])

/** How far back the latest missed slot is looked for first: two days, then from the last one taken. */
const LATEST_FROM = 2 * 24 * 60 * 60 * 1000

/** Who admits triggers and queues runs: Kira itself. */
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

const canonicalText = (definition: Definition): string =>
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
])
export type Standing = typeof Standing.Type

/** The one place an automation's standing is worked out from what is kept of it. */
export const standingOf = (automation: {
	readonly on: boolean
	readonly live: number | null
	readonly errorsInRow: number
	readonly archived: boolean
}): Standing => {
	if (automation.archived) {
		return { _tag: "Archived" }
	}
	if (!automation.on || automation.live === null) {
		return { _tag: "Off" }
	}
	return automation.errorsInRow > 0
		? { _tag: "Failing", version: automation.live, inRow: automation.errorsInRow }
		: { _tag: "On", version: automation.live }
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
})
export type NewAutomation = typeof NewAutomation.Type

export const AutomationField = Schema.Literals(["title", "description", "project", "archived"])
export type AutomationField = typeof AutomationField.Type

/** What a save answers: the version it made, from which, and what stands in its way. */
export const DraftSaved = Schema.Struct({
	from: Schema.Int,
	to: Schema.Int,
	digest: Schema.String,
	problems: Schema.Array(Problem),
})
export type DraftSaved = typeof DraftSaved.Type

const FIELDS = {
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
	// archived, it is off: an archive turns it off in the same step
	follow: (record, field, to) => {
		if (field === "archived" && to === true) {
			sql.run("UPDATE automations SET turned_on = 0 WHERE id = ?", record["id"] ?? null)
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
	 * whether Kira runs it itself, its steps needing no agent service; false when absent, so an app
	 * newer than its server says what it said before
	 */
	local: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})
export type AutomationGlance = typeof AutomationGlance.Type

const DAY = 86_400_000
/** When the month of a moment began, UTC. */
const monthOf = (at: number): number => {
	const day = new Date(at)
	return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)
}

const Row = Schema.Struct({
	...Automation.fields,
	on: Flag,
	archived: Flag,
})
const automationOf = (row: typeof Row.Type): Automation => {
	const on = row.on === 1
	const archived = row.archived === 1
	return { ...row, on, archived, standing: standingOf({ ...row, on, archived }) }
}
const SELECT = `SELECT id, title, description, project, latest, latest_digest AS latestDigest,
	latest_problems AS latestProblems, live, live_digest AS liveDigest, turned_on AS "on",
	turned_on_by AS turnedOnBy, error_limit AS errorLimit, errors_in_row AS errorsInRow, runs,
	archived, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt
	FROM automations`

const VersionRow = Schema.Struct({
	...AutomationVersion.fields,
	definition: Schema.fromJsonString(Definition),
	problems: Schema.fromJsonString(Schema.Array(Problem)),
	outside: Flag,
})
const VERSION = `SELECT automation, number, digest, definition, problems, by, outside, at FROM automation_versions`

/** Whose a bot is, and what a person is called: what decides and says who an automation runs as. */
export interface Whose {
	/** a bot's person, by its id; undefined for anything that isn't a bot of this workspace */
	readonly ownerOf: (bot: string) => string | undefined
	/** one of a person's secrets, by its name, and where the agent service keeps its value */
	readonly secretOf: (person: string, name: string) => HeldSecret | undefined
	/** a person's name, by their email, or the email when they have none */
	readonly nameOf: (person: string) => string
	/** why an act step's input does not fit its command, or null (AutomationActs.ts); absent, not asked */
	readonly actProblem?: (command: string, input: unknown) => string | null
	/** whether the agent service has this bot's address, for an act step; absent, not asked */
	readonly actDoor?: (bot: string) => boolean
	/**
	 * why a tool step can't run (AutomationTools.ts), or null; the policy the tool's own is, when
	 * it is one a person confirmed. Absent, not asked, and a tool step is a problem.
	 */
	readonly toolProblem?: (
		bot: string,
		connection: string | null,
		tool: string | null,
		input: unknown,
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
const waitsForMention = (trigger: Extract<Trigger, { readonly kind: "event" }>): boolean =>
	trigger.on === "message" &&
	trigger.when?.kind === "created" &&
	conditionsOf(trigger).some(
		(condition) => condition.field === "mentioned" && "is" in condition && condition.is === true,
	)

/** What is told of a bot's ask for a yes: what it made is of the moment it asked. */
const ASKS: ReadonlySet<Happening> = new Set(["asked_approval", "approval_waiting"])

/** Why a version that never went live is not tried by someone else: it would act as the person named. */
const triesAsWords = (name: string): string =>
	`This version runs as ${name}, who hasn't turned it on: only ${name} can try it. To try it yourself, save it as a draft that runs as a bot of yours.`
/** Why a version of someone else's is not turned on as it is: it would act and spend as them. */
const turnsOnAsWords = (name: string): string =>
	`This version runs as ${name}. Turn it on with a bot of yours: it then acts and spends as you.`
/** Why a failed run is not gone on with once the automation is someone else's. */
const ranAsWords = (name: string): string =>
	`That run was for ${name}, whom it no longer runs as, and a retry goes on from what it had. Run it again from the start instead.`

/**
 * The chain a trigger of this automation comes at the end of: one that already holds it, which
 * `admit` drops, or else the longest, which it counts.
 */
const chainTo = (id: string, chains: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<string> =>
	chains.find((chain) => chain.includes(id)) ??
	chains.reduce<ReadonlyArray<string>>(
		(longest, chain) => (chain.length > longest.length ? chain : longest),
		[],
	)

/** A page of the workspace's runs, and where the next one starts; null when there is none. */
export interface RunsPage {
	readonly entries: ReadonlyArray<RunListed>
	readonly cursor: string | null
}

export const makeAutomations = (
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
		rows(sql, Row, `${SELECT} WHERE id = ?`, id).map(automationOf)[0]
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
	 * The person an automation acts and spends as: whose its newest version's bot is, as its page
	 * says "Runs as". Before its first version, or with a bot this workspace doesn't have, the
	 * person who saved that version, or who made it.
	 */
	/**
	 * A tool step answers to the strictest of what was picked for it and its tool's own policy, as
	 * it stands now: a person's pick is never looser than the tool's.
	 */
	const tooled = (definition: Definition, picked: Policies): Policies => ({
		...picked,
		...Object.fromEntries(
			Object.entries(definition.steps).flatMap(([id, step]) => {
				const own =
					step.kind === "tool" && step.connection !== null && step.tool !== null
						? whose.toolPolicy?.(definition.bot, step.connection, step.tool)
						: undefined
				return own === undefined ? [] : [[id, strictest([picked[id] ?? own, own])] as const]
			}),
		),
	})
	/** The person a version acts and spends as: its bot's. */
	const versionRunsAs = (each: AutomationVersion): string => {
		const owner = whose.ownerOf(each.definition.bot)
		return owner === undefined ? personOf(each.by) : emailOf(owner)
	}
	/**
	 * The person it acts and spends as: the one its live version runs as, whoever has saved a draft
	 * since; before any version went live, the one its newest draft runs as.
	 */
	const runsAsPerson = (automation: Automation): string => {
		const acting = version(automation.id, automation.live ?? automation.latest)
		if (acting === undefined) {
			return personOf(automation.createdBy)
		}
		// a bot nobody here has: whoever turned it on answers for it
		return whose.ownerOf(acting.definition.bot) === undefined &&
			automation.live !== null &&
			automation.turnedOnBy !== null
			? personOf(automation.turnedOnBy)
			: versionRunsAs(acting)
	}
	const mustBe = (person: string, actor: Actor, words: (name: string) => string): void => {
		if (emailOf(actor.for ?? actor.by) !== person) {
			throw refusal("NotYours", words(whose.nameOf(person)))
		}
	}
	/**
	 * Any member may read an automation and its runs, save a draft of it, run it, stop it and put it
	 * away. What nobody does for someone else is have new words act as them: a version acts and
	 * spends as its bot's person, so it is that person who turns it on, or tries it before it was on.
	 * This is that rule for a try.
	 */
	const mustTryAs = (automation: Automation, each: AutomationVersion, actor: Actor): void => {
		if (each.number !== automation.live) {
			mustBe(versionRunsAs(each), actor, triesAsWords)
		}
	}
	/** The automations that are on with a schedule: each with its line read, and its last slot. */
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
			const cron = parseCron(definition.trigger.cron)
			return cron === undefined
				? []
				: [{ id, cron, timezone: definition.trigger.timezone, lastSlot: lastSlot ?? 0 }]
		})
	/** The records a queue matches now that it has not matched before, by id. */
	const matchingNow = (
		id: string,
		queue: Extract<Trigger, { readonly kind: "queue" }>,
		at: number,
	): ReadonlyArray<string> => {
		const { query, binds } = compileIds(queue.view, queue.filters, at)
		return rows(sql, Schema.Struct({ id: Schema.String }), query, ...binds)
			.map((row) => row.id)
			.filter(
				(record) =>
					!any(
						sql,
						"SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?",
						id,
						`${QUEUE}${record}`,
					),
			)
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
			}),
			`SELECT automations.id, automation_versions.definition, automations.queue_due AS due,
				automations.queue_asked AS asked
			FROM automations
			JOIN automation_versions ON automation_versions.automation = automations.id
				AND automation_versions.number = automations.live
			WHERE automations.turned_on = 1 AND automations.archived = 0`,
		).flatMap(({ id, definition, due, asked }) =>
			definition.trigger.kind === "queue"
				? // never asked: due at once, for what already waits
					[
						{
							id,
							queue: definition.trigger,
							due: due ?? (asked === null ? 0 : null),
							most: queueMostOf(definition),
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
	/**
	 * Records with what is worked out from each beside its own fields: a message's mentions, a row's
	 * cells, each a field of its own.
	 */
	const withFacts = (on: EventOn, found: ReadonlyArray<EventRow>): ReadonlyArray<EventRow> => {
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
	/** A record's whole row, as its conditions and its run's body read it. */
	const rowOf = (on: EventOn, id: string): EventRow | undefined =>
		withFacts(
			on,
			rows(
				sql,
				Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null])),
				`SELECT * FROM ${EVENT_RECORDS[on].table} WHERE id = ?`,
				id,
			),
		)[0]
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
			case "error":
				return one("SELECT project FROM error_groups WHERE id = ?")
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
			if ((!automation.on && !dry) || automation.archived || live === undefined) {
				return { outcome: "off" }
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
			// whoever asked for it: a run uses the connections of its own bot's person, and no one else's
			const forPerson = trigger.forPerson ?? runsAsPerson(automation)
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person,
					outside, dry, only_step, budget, depth, before, input, state, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`,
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
				budget,
				before.length,
				JSON.stringify(before),
				trigger.input ?? null,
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
		const from =
			known?.triggerKey.startsWith(RETRY) === true
				? runOf(known.triggerKey.slice(RETRY.length))
				: undefined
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
			`SELECT state, ended_how AS endedHow, waiting_on AS waitingOn, stop_by AS stopBy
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
	 * How a run ended, told once where its version says: a message in a channel, or a notice to the
	 * person it ran for. A channel put away since is no reason for a failure to go unheard: the
	 * person is told, and told that too. A stop is nobody's news.
	 */
	const endTold = (run: AutomationRun, how: EndedHow, why: string | null, at: number): void => {
		const definition = version(run.automation, run.version)?.definition
		const notify = definition?.notify ?? NOTIFY_USUAL
		if (how === "stopped" || !notify.on.includes(how)) {
			return
		}
		const said = endWords({ number: run.number, how, why, budget: definition?.budget ?? 0 })
		if (notify.to.kind === "channel" && channelOpen(notify.to.channel)) {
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
			return
		}
		toldOfRun(
			run,
			END_REASON[how],
			notify.to.kind === "channel" ? `${said} The channel it tells is gone.` : said,
			`end:${run.id}:told`,
			at,
		)
	}
	const settingOf = (name: string): string | undefined =>
		rows(
			sql,
			Schema.Struct({ value: Schema.String }),
			"SELECT value FROM settings WHERE name = ?",
			name,
		)[0]?.value
	/** A bot's person's secrets; `or` is whose they are while it names no bot this workspace has. */
	const secretsFor =
		(definition: Definition, or: string): SecretOf =>
		(name) =>
			whose.secretOf(emailOf(whose.ownerOf(definition.bot) ?? or), name)
	/**
	 * Whether another automation has ever been turned on, which is all a step that runs it asks: Kira
	 * starts that run itself, and it may be one Kira runs, or one whose copy was let go. Off, the
	 * run's step says so.
	 */
	const turnedOnOnce = (other: string): boolean =>
		any(sql, "SELECT 1 FROM automations WHERE id = ? AND live IS NOT NULL", other)
	/** Why this definition can't be turned on, as the workspace stands now. */
	const checked = (id: string, definition: Definition, person: string) =>
		problemsOf(definition, {
			secretOf: secretsFor(definition, person),
			botCannot,
			botOwner: whose.ownerOf,
			automationStands: (other) =>
				any(sql, "SELECT 1 FROM automations WHERE id = ? AND archived = 0", other),
			turnedOnOnce,
			self: id,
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
					Schema.is(EventOn)(type) ? EVENT_RECORDS[type].table : "",
					field,
				)[0]
				// what a happening says beside its record is a value too
				const about =
					Schema.is(EventOn)(type) && EVENT_RECORDS[type].about?.includes(field) === true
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
			labelStands: (label) => any(sql, "SELECT 1 FROM labels WHERE id = ?", label),
			...(whose.actProblem === undefined ? {} : { actProblem: whose.actProblem }),
			...(whose.actDoor === undefined ? {} : { actDoor: whose.actDoor }),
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
		// it acts and spends as its bot's person: a bot of someone else's would act as them
		const owner = whose.ownerOf(asked.bot)
		// a bot it ran as already may stay: the draft acts as that bot's person once they turn it on
		const standing = any(
			sql,
			"SELECT 1 FROM automation_versions WHERE automation = ? AND json_extract(definition, '$.bot') = ?",
			id,
			asked.bot,
		)
		if (owner !== undefined && !standing && emailOf(owner) !== emailOf(actor.for ?? actor.by)) {
			throw refusal(
				"NotYours",
				`That bot is ${whose.nameOf(emailOf(owner))}'s: an automation runs as a bot of the person who saves it. Pick one of yours.`,
			)
		}
		// SEEN: a reply posted as {"text":"…"}, the drafting step's whole output
		const definition = withAgentWords(withLabelIds(asked))
		const text = canonicalText(definition)
		const digest = digestOf(text)
		const problems = checked(id, definition, emailOf(actor.for ?? actor.by))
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
		return { from: automation.latest, to: number, digest, problems }
	}
	/** Someone else's version as a bot of the actor's runs it: the same steps, saved as the next one. */
	const repinned = (
		id: string,
		asked: AutomationVersion,
		bot: string | undefined,
		actor: Actor,
		key: string,
	): AutomationVersion => {
		if (bot === undefined) {
			throw refusal("NotYours", turnsOnAsWords(whose.nameOf(versionRunsAs(asked))))
		}
		const owner = whose.ownerOf(bot)
		if (owner === undefined || emailOf(owner) !== emailOf(actor.by)) {
			throw refusal("NotYours", "That bot isn't yours. Pick one of your own.")
		}
		const saved = saveVersion(id, asked.number, { ...asked.definition, bot }, actor, `${key}:as`)
		const [problem] = saved.problems
		const mine = version(id, saved.to)
		if (problem !== undefined || mine === undefined) {
			throw refusal(
				"NotAllowedHere",
				`It can't run as you yet. ${problem?.why ?? ""} Open it as a new draft to put that right.`,
			)
		}
		return mine
	}
	/**
	 * The newest version of each automation whose steps hold these words is looked at again, and what
	 * is wrong with it kept as it is now. With `person`, only of those that run as them.
	 */
	const checkAgain = (words: string, person?: string): void => {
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
			const runsAs = newest === undefined ? undefined : versionRunsAs(newest)
			if (
				newest === undefined ||
				runsAs === undefined ||
				(person !== undefined && runsAs !== emailOf(person))
			) {
				continue
			}
			const problems = checked(id, newest.definition, person ?? runsAs)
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
	/** Where a record is in Kira: a path, which a message or a doc keeps as a link. Null for one on nothing. */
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
			case "error":
				return `/${type}/${id}`
			case "code_session":
				return `/code/${id}`
			case "deploy":
				return "/deploys"
			case "bot":
				return "/bots"
			// where its code host shows it: Kira has no page of one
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
					Schema.Struct({ repo: Schema.String, host: Schema.String }),
					`SELECT projects.repo, code_changes.repo AS host FROM projects, code_changes
					WHERE projects.id = ? AND projects.repo IS NOT NULL AND code_changes.id = ?`,
					project,
					id,
				).some(({ repo, host }) => repoName(repo).toLowerCase() === host)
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
				`SELECT 1 FROM (SELECT ? AS type, ? AS record) AS line WHERE ${readable.change("line")}`,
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
	 * field that changed ("created" for a new one), its address in Kira, and for an issue its key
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
			Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null])),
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
			const [first] = rows(sql, Schema.Struct({ id: Schema.String }), query, ...binds)
			return first === undefined ? null : queueBody(trigger.view, first.id)
		}
		if (trigger.kind === "manual" && trigger.on !== undefined) {
			const { on } = trigger
			const { table, type } = EVENT_RECORDS[on]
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
		const { table, type, came, about } = EVENT_RECORDS[trigger.on]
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
		const found = rows(
			sql,
			Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null])),
			`SELECT * FROM ${table} ${inTable === undefined ? "" : "WHERE table_id = ?"}
			ORDER BY ${came ?? "created_at"} DESC, id LIMIT ${SAMPLES_READ}`,
			...(inTable === undefined ? [] : [inTable]),
		)
		const record = withFacts(trigger.on, found).find(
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
	 * automation that takes no record, run on none. Refused for one that takes a record and has
	 * none, or the other way round, and for a record of another type, gone, or of a direct
	 * conversation.
	 */
	const givenTo = (
		trigger: Trigger | undefined,
		record: string | undefined,
		actor?: Actor,
	): { readonly input: string; readonly outside: boolean } | null => {
		const on = trigger?.kind === "manual" ? trigger.on : undefined
		if (on === undefined) {
			if (record === undefined) {
				return null
			}
			throw refusal("NotAllowedHere", "It takes no record: run it from its own page.")
		}
		if (record === undefined) {
			const { noun } = EVENT_RECORDS[on]
			throw refusal("NotAllowedHere", `It runs on ${an(noun)}: run it from the menu of one.`)
		}
		const row = rowOf(on, record)
		if (row === undefined || !isOn(on, row) || !heardOf(EVENT_RECORDS[on].type, record)) {
			throw refusal("NotFound")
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
				shown: [
					`${automation.title}, run ${run.number}`,
					`step: ${node.replace(/__ask$/u, "")}`,
					`for: ${run.forPerson}${run.outside ? " (marked outside)" : ""}`,
					"",
					wait.message,
				].join("\n"),
			},
			at,
		)
	}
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
	}
	/** A queued run ends unstarted, saying why in the trigger kept. */
	const stopRun = (id: string, run: string, why: string, at: number) => {
		const actor = automationsActor(at)
		endRun(run, "stopped", actor, { how: `stop:${run}:how`, state: `stop:${run}` })
		sql.run("UPDATE automation_triggers SET why = ? WHERE automation = ? AND run = ?", why, id, run)
	}
	/**
	 * Whom a run gone on with, or had again, is for: the person of the version it tried, who alone
	 * tries one that is not live, or the person the automation runs as now.
	 */
	const goesOnFor = (run: AutomationRun, actor: Actor): string => {
		const automation = existing(run.automation)
		const tried = run.dry ? version(run.automation, run.version) : undefined
		if (tried === undefined || tried.number === automation.live) {
			return runsAsPerson(automation)
		}
		mustTryAs(automation, tried, actor)
		return versionRunsAs(tried)
	}
	const isMember = (person: string): boolean =>
		any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", person)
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
		get: read,
		version,

		/** Automations, the newest first; archived ones only when asked for. */
		/** What each step of a run Kira runs itself took in and gave back. */
		outputs: makeStepOutputs(sql),
		list: (archived = false): ReadonlyArray<Automation> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE archived = ? ORDER BY created_at DESC, id LIMIT 500`,
				archived ? 1 : 0,
			).map(automationOf),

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
				}),
				`SELECT a.id, v.definition, a.turned_on AS "on", a.last_slot AS lastSlot,
					a.queue_due AS queueDue, a.queue_asked AS queueAsked,
					last.number AS lastNumber, last.ended_how AS lastHow, last.ended_at AS lastAt,
					(SELECT COALESCE(SUM(spent), 0) FROM automation_runs
						WHERE automation = a.id AND created_at >= ?) AS spentToday,
					(SELECT COALESCE(SUM(spent), 0) FROM automation_runs
						WHERE automation = a.id AND created_at >= ?) AS spentMonth,
					(SELECT MAX(ended_at) FROM automation_runs
						WHERE automation = a.id AND state = 'ended' AND dry = 1) AS lastTestAt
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
				const cron = trigger?.kind === "schedule" ? parseCron(trigger.cron) : undefined
				const nextRunAt = !row.on
					? null
					: trigger?.kind === "schedule" && cron !== undefined
						? (nextSlot(cron, trigger.timezone, Math.max(row.lastSlot ?? 0, at)) ?? null)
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
		/** The person its newest version would act and spend as, turned on as it is. */
		draftRunsAs: (automation: Automation): string => {
			const newest = version(automation.id, automation.latest)
			return newest === undefined ? runsAsPerson(automation) : versionRunsAs(newest)
		},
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
					if (
						project !== null &&
						!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", project)
					) {
						throw refusal("NotFound")
					}
					const description = given.description ?? ""
					sql.run(
						`INSERT INTO automations (id, title, description, project, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						given.id,
						given.title,
						description,
						project,
						actor.by,
						actor.at,
						actor.at,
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
			as?: string,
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
					const shown = versionRunsAs(asked) === me ? asked : repinned(id, asked, as, actor, key)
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
								secretOf: secretsFor(shown.definition, ""),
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
							backlog ?? (waiting.length > queueMostOf(shown.definition) ? "only_new" : "work")
						if (choice === "only_new") {
							for (const record of waiting) {
								sql.run(
									`INSERT INTO automation_triggers (automation, key, outcome, why, at)
									VALUES (?, ?, 'skipped', 'It matched before the queue was turned on.', ?)`,
									id,
									`${QUEUE}${record}`,
									actor.at,
								)
							}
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

		admit,

		/**
		 * How many records the queue of a version matches now that it never matched before: what
		 * turning it on would start, if the person works the backlog. Null for a version with no queue.
		 */
		queueMatching: (id: string, number: number, at: number): number | null => {
			const trigger = version(id, number)?.definition.trigger
			return trigger?.kind === "queue" ? matchingNow(id, trigger, at).length : null
		},

		/**
		 * The automations that are on and are for this record: run by hand on one of its type, or
		 * started by what happens to it or, for a channel or a table, in it. A queue counts while the
		 * record is in it. One in a direct conversation, or gone, has none.
		 */
		onRecord: (on: RunOn, id: string, at: number): AutomationsOnRecord => {
			const record = rowOf(on, id)
			const { type } = EVENT_RECORDS[on]
			if (record === undefined || !isOn(on, record) || !heardOf(type, id)) {
				return { runs: [], watches: [] }
			}
			const project = projectOf(type, id)
			const watching = ({ trigger }: Definition): boolean => {
				if (trigger.kind === "queue") {
					if (RECORD_VIEWS[trigger.view] !== on) {
						return false
					}
					const { query, binds } = compileIds(trigger.view, trigger.filters, at)
					return any(sql, `SELECT 1 FROM (${query}) WHERE id = ?`, ...binds, id)
				}
				if (trigger.kind !== "event" && trigger.kind !== "date") {
					return false
				}
				const conditions = conditionsOf(trigger)
				return (
					(trigger.project === undefined || trigger.project === project) &&
					(watchesInside(on, id, trigger, conditions) ||
						(EVENT_RECORDS[trigger.on].type === type &&
							isOn(trigger.on, record) &&
							couldHold(conditions, record)))
				)
			}
			const live = rows(
				sql,
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					definition: Schema.fromJsonString(Definition),
				}),
				`SELECT automations.id, automations.title, automation_versions.definition FROM automations
				JOIN automation_versions ON automation_versions.automation = automations.id
					AND automation_versions.number = automations.live
				WHERE automations.turned_on = 1 AND automations.archived = 0
				ORDER BY automations.title, automations.id`,
			)
			const named = (those: typeof live) => those.map(({ id, title }) => ({ id, title }))
			return {
				runs: named(
					live.filter(
						({ definition: { trigger } }) => trigger.kind === "manual" && trigger.on === on,
					),
				),
				watches: named(live.filter(({ definition }) => watching(definition))),
			}
		},

		/**
		 * Which of these event triggers a change in history is one for, as the automations match them
		 * (the same events, conditions, project and rules about direct conversations), making no run.
		 * `words` is what the record says, as a run is given it; `outside`, whether any of it was
		 * written from outside. A bot's watch listens with this (BotWatches.ts).
		 */
		matching: (
			line: Line,
			listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		): ReadonlyArray<{
			readonly id: string
			readonly words: string
			readonly outside: boolean
		}> => {
			const [heardAs] = heardOn(line.type)
			if (
				heardAs === undefined ||
				line.actor.by === AUTOMATIONS ||
				(line.type !== "code_session" && !heardOf(line.type, line.record))
			) {
				return []
			}
			const outside =
				line.actor.outside === true ||
				records.outsideAmong(line.type, [line.record]).has(line.record)
			return matchLine(line, listening, heardAs).map(({ id, trigger, seen }) => ({
				id,
				outside,
				words: eventBody(
					{ type: trigger.on, field: line.field, was: line.was, actor: line.actor },
					seen,
				),
			}))
		},

		/** The same for something that happened to a thing and is no line of its history. */
		matchingHappened: (
			it: Happened,
			listening: ReadonlyArray<ReturnType<typeof listeningTo>[number]>,
		): ReadonlyArray<{
			readonly id: string
			readonly words: string
			readonly outside: boolean
		}> => {
			const { matched, record, outside } = matchHappened(it, listening)
			return matched.map(({ id, trigger }) => ({
				id,
				outside,
				words: eventBody(
					{
						type: trigger.on,
						field: it.event,
						actor: it.actor,
						...(it.about === undefined ? {} : { about: it.about }),
						...(it.within === undefined ? {} : { within: it.within }),
					},
					record,
				),
			}))
		},

		/**
		 * A change in Kira, as its line in history: each automation that is on and listens for it
		 * gets a trigger, keyed by the change, so a line told twice starts one run. A project is
		 * matched against the record's project of record; field values against the record as it
		 * now stands. Kira's own admitting is never a trigger.
		 */
		heard: (line: Line): ReadonlyArray<Admitted> => {
			const [heardAs] = heardOn(line.type)
			if (line.actor.by === AUTOMATIONS) {
				return []
			}
			// what is said in a direct conversation is its members' alone: no automation hears it,
			// nor is asked to look again because of it. No event is on a coding session yet, but a
			// queue of them is asked again as they change.
			if (line.type !== "code_session" && !heardOf(line.type, line.record)) {
				return []
			}
			// a queue naming this type is asked again, at most once a minute
			for (const each of queues()) {
				if (each.due === null && each.queue.on.some((type) => type === line.type)) {
					sql.run(
						"UPDATE automations SET queue_due = MAX(?, COALESCE(queue_asked, 0) + ?) WHERE id = ?",
						line.actor.at,
						QUEUE_EVERY,
						each.id,
					)
				}
			}
			if (heardAs === undefined) {
				return []
			}
			const listening = listeningTo(line.type)
			if (listening.length === 0) {
				return []
			}
			const chains = runsOf(line.actor, line.actor.at, "in_flight")
			const matched = matchLine(line, listening, heardAs)
			// a new issue goes through Triage's rules in their order, and stops at the first that says so
			const running =
				line.type === "issue" && line.field === "created"
					? afterRules(matched, rulesKept(sql))
					: matched
			// the run is given the record's words: any written from outside mark it, whoever made this change
			const outside =
				line.actor.outside === true ||
				(running.length > 0 && records.outsideAmong(line.type, [line.record]).has(line.record))
			return running.map(({ id, trigger, seen }) =>
				admit(
					id,
					{
						// one run for each change: an ask that writes several fields of a record at
						// once writes them all at the same moment
						key: `event:${line.type}:${line.record}:${line.actor.at}`,
						// SEEN: a run on a new bug had no title or key to reply to
						input: eventBody(
							{ type: trigger.on, field: line.field, was: line.was, actor: line.actor },
							seen,
						),
						cause: { kind: "event", type: trigger.on, record: line.record, field: line.field },
						outside,
						before: chainTo(id, chains),
					},
					line.actor.at,
				),
			)
		},

		/**
		 * Something that happened to a thing and is no line of its history (see `Happening`): each
		 * automation that is on and waits for it gets a trigger, under the key it is told with, so one
		 * told twice starts one run. What it says beside the record, such as which check failed, is
		 * read by the conditions and given to the run.
		 */
		happened: (it: Happened): ReadonlyArray<Admitted> =>
			admitHappened(
				it,
				listeningTo(it.on).filter(
					({ trigger }) => trigger.when?.kind === "happens" && trigger.when.event === it.event,
				),
				it.actor.at,
			),

		/** When an open ask will next have waited as long as an automation that is on says; null with none. */
		nextWaiting: (now: number): number | null =>
			paused()
				? null
				: waitingOn().reduce<number | null>((soonest, { minutes, looked, full }) => {
						const come = nextWaited(sql, minutes, looked)
						if (come === null) {
							return soonest
						}
						const due = full ? Math.max(come, now + DATES_EVERY) : come
						return soonest === null ? due : Math.min(soonest, due)
					}, null),

		/**
		 * Each ask for a yes that had waited as long as an automation says since it last looked, and is
		 * open still, starts one run of it. One answered before this is no longer open. It stops short
		 * of the waiting cap rather than drop one, and goes on from there the next time.
		 */
		tendWaiting: (now: number): ReadonlyArray<Admitted> =>
			paused() || whose.askWaiting === undefined
				? []
				: waitingOn().flatMap(({ id, trigger, minutes, looked, most }) => {
						const admitted: Array<Admitted> = []
						let upToHere = now
						for (const { approval, moment } of waitedBetween(sql, minutes, looked, now)) {
							if (any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", id, most)) {
								upToHere = moment - 1
								break
							}
							const { turnedOnBy, createdBy } = existing(id)
							const it = whose.askWaiting?.(approval, turnedOnBy ?? createdBy)
							admitted.push(...(it === undefined ? [] : admitHappened(it, [{ id, trigger }], now)))
						}
						sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", upToHere, id)
						return admitted
					}),

		/** When a queue is next to be asked; null with none waiting to be. */
		nextQueue: (): number | null =>
			queues().reduce<number | null>(
				(soonest, each) =>
					each.due === null ? soonest : soonest === null ? each.due : Math.min(soonest, each.due),
				null,
			),

		/**
		 * Each queue whose time has come is asked: each record it matches that it never matched
		 * before starts one run. It stops short of the waiting cap rather than drop a match, and is
		 * asked again in a minute for the rest. While automations are paused, none is asked.
		 */
		tendQueues: (now: number): ReadonlyArray<Admitted> => {
			if (paused()) {
				return []
			}
			return queues().flatMap((each) => {
				if (each.due === null || each.due > now) {
					return []
				}
				const { query, binds } = compileIds(each.queue.view, each.queue.filters, now)
				const matched = rows(sql, Schema.Struct({ id: Schema.String }), query, ...binds)
				sql.run(
					"UPDATE automations SET queue_asked = ?, queue_due = NULL WHERE id = ?",
					now,
					each.id,
				)
				const admitted: Array<Admitted> = []
				for (const { id: record } of matched) {
					const key = `${QUEUE}${record}`
					if (
						any(
							sql,
							"SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?",
							each.id,
							key,
						)
					) {
						continue
					}
					if (
						any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", each.id, each.most)
					) {
						sql.run("UPDATE automations SET queue_due = ? WHERE id = ?", now + QUEUE_EVERY, each.id)
						break
					}
					admitted.push(
						admit(
							each.id,
							{
								key,
								cause: {
									kind: "event",
									type: RECORD_VIEWS[each.queue.view],
									record,
									field: "queue",
								},
								input: queueBody(each.queue.view, record),
								// its words go to the run: any written from outside mark it so
								outside: records.outsideAmong(RECORD_VIEWS[each.queue.view], [record]).has(record),
							},
							now,
						),
					)
				}
				return admitted
			})
		},

		/**
		 * When a date next comes for any automation that is on; null with none ahead, or while they
		 * are paused. One is looked at once a minute at most, and one whose runs waiting are at their
		 * most is looked at again in a minute, or as soon as one of them starts.
		 */
		nextDate: (now: number): number | null =>
			paused()
				? null
				: dated().reduce<number | null>((soonest, each) => {
						const come = nextCome(sql, each.trigger, Math.max(each.looked, now - DATES_FROM))
						if (come === null) {
							return soonest
						}
						const due = each.full
							? Math.max(come, now + DATES_EVERY)
							: Math.max(come, each.looked + DATES_EVERY)
						return soonest === null ? due : Math.min(soonest, due)
					}, null),

		/**
		 * Each date that came since it was last looked at starts one run for its record, if the record
		 * holds its conditions now. One missed by more than two days is left. It stops short of the
		 * waiting cap rather than drop one, and goes on from there the next time.
		 */
		tendDates: (now: number): ReadonlyArray<Admitted> => {
			if (paused()) {
				return []
			}
			return dated().flatMap(({ id, trigger, looked, most }) => {
				const admitted: Array<Admitted> = []
				// looked all the way to now, unless it stops at the cap
				let upToHere = now
				for (const come of comeBetween(sql, trigger, Math.max(looked, now - DATES_FROM), now)) {
					if (trigger.project !== undefined && trigger.project !== projectOf(trigger.on, come.id)) {
						continue
					}
					const record = rowOf(trigger.on, come.id)
					if (!holdsAll(trigger, record)) {
						continue
					}
					const key = dateKey(trigger, come)
					// several records share a moment: one already admitted is passed over next time
					if (
						any(sql, "SELECT 1 FROM automation_triggers WHERE automation = ? AND key = ?", id, key)
					) {
						continue
					}
					if (any(sql, "SELECT 1 FROM automations WHERE id = ? AND waiting >= ?", id, most)) {
						upToHere = come.moment - 1
						break
					}
					admitted.push(
						admit(
							id,
							{
								key,
								input: eventBody({ type: trigger.on, field: trigger.field }, record),
								cause: { kind: "date", type: trigger.on, record: come.id, field: trigger.field },
								// its words go to the run: any written from outside mark it so
								outside: records.outsideAmong(trigger.on, [come.id]).has(come.id),
							},
							now,
						),
					)
				}
				sql.run("UPDATE automations SET last_slot = ? WHERE id = ?", upToHere, id)
				return admitted
			})
		},

		/** When the next schedule slot of any automation that is on falls; null with none. */
		nextScheduled: (): number | null =>
			scheduled().reduce<number | null>((soonest, each) => {
				const due = nextSlot(each.cron, each.timezone, each.lastSlot)
				return due === undefined ? soonest : soonest === null ? due : Math.min(soonest, due)
			}, null),

		/**
		 * Each schedule whose slot has come gets a trigger for its latest slot by now: slots missed
		 * while nothing was awake are never caught up.
		 */
		tendSchedules: (now: number): ReadonlyArray<Admitted> =>
			scheduled().flatMap((each) => {
				const first = nextSlot(each.cron, each.timezone, Math.max(each.lastSlot, now - LATEST_FROM))
				const from =
					first !== undefined && first <= now
						? first
						: nextSlot(each.cron, each.timezone, each.lastSlot)
				if (from === undefined || from > now) {
					return []
				}
				let slot = from
				for (
					let next = nextSlot(each.cron, each.timezone, slot);
					next !== undefined && next <= now;
				) {
					slot = next
					next = nextSlot(each.cron, each.timezone, slot)
				}
				return [
					admit(
						each.id,
						{
							key: `slot:${new Date(slot).toISOString()}`,
							cause: { kind: "schedule", slot },
							outside: false,
						},
						now,
					),
				]
			}),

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
			const kept = runsWhere(filter, emailOf(actor.for ?? actor.by))
			const after = runsAfter(page.after)
			const found = rows(
				sql,
				RunFound,
				`SELECT run.*, automations.title, runs.waiting_on AS waitingOn,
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
			const waits = waitsForYesOf(emailOf(actor.for ?? actor.by))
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
		 * in history says who asked.
		 */
		runNow: (
			id: string,
			actor: Actor,
			key: string,
			how: {
				readonly dry?: boolean
				readonly version?: number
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
			if (asked !== undefined) {
				mustTryAs(existing(id), asked, actor)
			}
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
			}
			const tried = asked?.definition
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
					outside: actor.outside === true || given?.outside === true,
					...(asked === undefined || asked.number === existing(id).live
						? {}
						: { forPerson: versionRunsAs(asked) }),
					by: { actor, key },
					dry,
					...(how.version === undefined ? {} : { version: how.version }),
					...(how.step === undefined ? {} : { only: how.step }),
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
			// a run Kira runs itself may be marked waiting for a person while it takes a step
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
		child: (parent: string, step: string, visit: number, at: number, branch?: string): Admitted => {
			const key = `${CHILD}${parent}:${step}:${visit}${branch === undefined ? "" : `:${branch}`}`
			const known = runOf(parent)
			const sub =
				known === undefined
					? undefined
					: version(known.automation, known.version)?.definition.steps[step]
			if (known === undefined || sub?.kind !== "sub") {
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
					outside: known.outside,
					forPerson: known.forPerson,
					before: [...(kept?.before ?? []), known.automation],
					dry: known.dry,
					...(kept?.input === null || kept?.input === undefined ? {} : { input: kept.input }),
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
				throw refusal("NotAllowedHere", "It hasn't started, so it has no steps yet.")
			}
			return {
				checkfuRun: found.checkfuRun,
				ran: found.checkfuRun === null ? here.map(localStep) : null,
				definition: found.definition,
				run: ran,
				input: found.input,
			}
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
				started: words === null ? { kind: "nothing" } : { kind: "input", words },
			}
		},

		/**
		 * Runs an ended run's delivery again from the start, by a person: a new run of the live
		 * version with what the old one was given, or with `changed` in its place. A try stays a
		 * try, of the version it tried, as a retry's does. Marked outside when the old run was,
		 * whatever was changed. What became of it, as Run now says it.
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
			const forPerson = goesOnFor(before, actor)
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
					outside: before.outside,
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
					const forPerson = goesOnFor(failed, actor)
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
					if (failed.triggerKey.startsWith(RETRY) && failed.startedAt === null) {
						throw refusal(
							"NotAllowedHere",
							"That retry never started. Run it again from the start instead.",
						)
					}
					const next = version(
						failed.automation,
						failed.dry ? failed.version : (automation.live ?? 0),
					)
					// what a run had done is kept where it ran: in Kira, or on the agent service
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

		/** Cents its runs made since the first of this month, UTC, have spent. */
		spentMonth: (id: string, at: number): number =>
			rows(
				sql,
				Schema.Struct({ spent: Schema.Int }),
				"SELECT COALESCE(SUM(spent), 0) AS spent FROM automation_runs WHERE automation = ? AND created_at >= ?",
				id,
				monthOf(at),
			)[0]?.spent ?? 0,
		/**
		 * A person's secrets changed: the newest version of each automation that runs as them and
		 * names one is looked at again, so a draft that waited for a secret can be turned on once it
		 * is added, and says what is missing once it is taken away.
		 */
		secretsMoved: (person: string): void => {
			checkAgain("secrets.", person)
		},

		/** The policies the live version was turned on with. */
		policies: (id: string): Policies =>
			rows(
				sql,
				Schema.Struct({ policies: Schema.fromJsonString(Policies) }),
				"SELECT policies FROM automations WHERE id = ?",
				id,
			)[0]?.policies ?? {},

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
			if (!isMember(person)) {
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
		 * A member is gone: each automation that is on and runs as them turns off, since its bot is
		 * disconnected, and the member named, if one is, takes it over if they want it.
		 */
		personGone: (
			gone: { readonly email: string; readonly name: string },
			to: string | null,
			actor: Actor,
			key: string,
		): void => {
			if (to !== null && !isMember(emailOf(to))) {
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
				stopQueued(id, `${name}, whom it ran as, was removed.`, actor.at)
				if (to !== null) {
					offered(
						id,
						emailOf(to),
						`${name}, whom it ran as, was removed, so it is off.`,
						actor.at,
						`${key}:${id}`,
					)
				}
			}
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
			// a flow with no step that needs the agent service has no twin there: Kira runs it
			const send = twins
				.filter(({ definition }) => !localSafe(definition))
				.map(({ definition, policies, next, from, ...twin }) => {
					// a connection that stopped working, or a tool taken away, since it was turned on: it is
					// not sent, and so turns off in words, not at some later send
					const stopped = Object.entries(definition.steps).flatMap(([step, value]) => {
						const why =
							value.kind === "tool"
								? whose.toolProblem?.(definition.bot, value.connection, value.tool, value.input)
								: null
						return why === null || why === undefined ? [] : [{ step, why }]
					})
					return {
						...twin,
						bot: definition.bot,
						resumes:
							next === null || from === null ? null : { run: next, from, keyedAs: keyedAs(next) },
						translated:
							stopped.length > 0
								? { problems: stopped }
								: graphOf(definition, turnedOnOnce, tooled(definition, policies), {
										// the bot's person alone: with no such person, no secret
										secretOf: secretsFor(definition, ""),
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
				LEFT JOIN automation_runs AS was ON run.trigger_key = '${RETRY}' || was.id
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
					run.ended_at AS endedAt, 0 AS inKira, run.input,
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
			const LocalRow = Schema.Struct({
				...RunRow.fields,
				definition: Schema.fromJsonString(Definition),
				input: Schema.NullOr(Schema.String),
				on: Flag,
				stopBy: Schema.NullOr(Schema.String),
			})
			const localSelect = `SELECT run.id, run.automation, run.number, run.version, run.cause, run.trigger_key AS triggerKey,
					run.for_person AS forPerson, run.outside, run.dry, run.result, run.only_step AS only, run.budget, run.spent,
					run.depth, run.state, run.ended_how AS endedHow, run.why, run.created_at AS createdAt,
					run.started_at AS startedAt, run.ended_at AS endedAt, run.started_at IS NOT NULL AS inKira,
					run.input, run.stop_by AS stopBy,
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
			].flatMap(({ definition, input, on, stopBy, fresh, ...run }) =>
				localSafe(definition)
					? [{ run: runFrom(run), definition, input, fresh, on: on === 1, stopBy }]
					: [],
			)
			return {
				local,
				paused: stopped,
				pausedBy: stopped ? (settingOf(PAUSED_BY) ?? null) : null,
				send,
				drySend: stopped ? [] : drySend,
				// while automations are paused, queued runs wait
				start: (stopped ? [] : start).map(({ checkfuId, input, ...run }) => ({
					run: runFrom(run),
					checkfuId,
					input,
				})),
				follow: follow.map((each) => ({ ...each, on: each.on === 1 })),
				unstopped: rows(
					sql,
					Schema.Struct({ run: Schema.String, checkfuRun: Schema.String, since: Schema.Int }),
					"SELECT run, checkfu_run AS checkfuRun, since FROM host_runs_to_stop ORDER BY since, checkfu_run",
				),
			}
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
				const automation = existing(id)
				if (automation.archived) {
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
				made = true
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
		 * A delivery to its address, already checked: a trigger keyed by the delivery, marked
		 * outside, carrying what was delivered. One the sender named is the same delivery for as
		 * long as triggers are kept; one known only by what it carried, for BODY_SAME_WITHIN, since
		 * the same words much later are a new thing that happened. While it is off, nothing is
		 * recorded.
		 */
		delivered: (id: string, delivery: Delivery, input: string, at: number): Admitted =>
			startedBy(id, "webhook")
				? admit(
						id,
						{
							// the keys kept before deliveries had a type: a trigger from then still matches
							key:
								delivery._tag === "Named"
									? `webhook:key:${delivery.key}`
									: `webhook:body:${delivery.digest}`,
							cause: { kind: "webhook" },
							outside: true,
							input,
							...(delivery._tag === "Carried" ? { sameWithin: BODY_SAME_WITHIN } : {}),
						},
						at,
					)
				: { outcome: "off" },

		/**
		 * The automation an email address is for, by the digest of its secret: on, started by email,
		 * and its address the newest or one just retired. The digest is found, not compared: what a
		 * sender could learn from how long it takes is of a digest, which says nothing of the secret.
		 */
		mailedTo: (digest: string, at: number): string | undefined =>
			rows(
				sql,
				Schema.Struct({ automation: Schema.String }),
				`SELECT automation FROM automation_hooks
				WHERE secret_digest = ? AND (retired_at IS NULL OR retired_at > ?)`,
				digest,
				at - HOOK_OVERLAP,
			)
				.map((row) => row.automation)
				.find((id) => {
					const automation = existing(id)
					return (
						automation.on &&
						automation.live !== null &&
						version(id, automation.live)?.definition.trigger.kind === "email"
					)
				}),

		/**
		 * An email to its address, already found to be its own: a trigger marked outside, carrying
		 * what the email said. One email is one trigger however many times it is sent on: it is known
		 * by its Message-ID, or by what it carried when it has none.
		 */
		mailed: (id: string, delivery: Delivery, input: string, at: number): Admitted =>
			startedBy(id, "email")
				? admit(
						id,
						{
							key:
								delivery._tag === "Named"
									? `email:key:${delivery.key}`
									: `email:body:${delivery.digest}`,
							cause: { kind: "email" },
							outside: true,
							input,
							...(delivery._tag === "Carried" ? { sameWithin: BODY_SAME_WITHIN } : {}),
						},
						at,
					)
				: { outcome: "off" },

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
			const asked = rows(
				sql,
				Schema.Struct({
					approval: Schema.NullOr(Schema.String),
					approvalFor: Schema.NullOr(Schema.String),
				}),
				"SELECT approval, approval_for AS approvalFor FROM automation_runs WHERE id = ?",
				run,
			)[0]
			const visit = `${wait.node}:${wait.visit}`
			if (asked?.approvalFor === `${visit}:sent`) {
				return undefined
			}
			const step = `${visit}:${input}`
			if (asked?.approvalFor === step && asked.approval !== null) {
				return answerTo(known, asked.approval, wait.node, at)
			}
			if (asked?.approval !== null && asked?.approval !== undefined) {
				// the same step, asked about a different input: that yes is not for this one
				approvals.settle(asked.approval, "withdrawn", null, at, "The step's input changed.")
			}
			const id = `${stepAskPrefix(run)}${wait.node}_${wait.visit}_${input}`
			askOfStep(known, { ...wait, id, input }, at)
			sql.run(
				"UPDATE automation_runs SET approval = ?, approval_for = ? WHERE id = ?",
				id,
				step,
				run,
			)
			return undefined
		},

		/**
		 * When the yes a run waits for next needs looking at, read only: now when none is asked yet or
		 * it is answered, else the sooner of its expiry and the time a long wait is told; none for a
		 * run that waits for no yes.
		 */
		yesDue: (run: string, at: number): number | undefined => {
			const asked = rows(
				sql,
				Schema.Struct({ approval: Schema.NullOr(Schema.String) }),
				"SELECT approval FROM automation_runs WHERE id = ?",
				run,
			)[0]
			if (asked?.approval === null || asked?.approval === undefined) {
				return at
			}
			const life = approvals.life(asked.approval, at)
			if (life === undefined || life._tag === "Settled") {
				return at
			}
			// the time a long wait is told, while it is still ahead; after it, only the expiry, or the
			// clock would be due at once, over and over, until the yes expires
			const since = approvals.get(asked.approval)?.askedAt ?? at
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
				sql.run(
					"UPDATE automation_runs SET approval = NULL, approval_for = ? WHERE id = ?",
					`${wait.node}:${wait.visit}:sent`,
					run,
				)
			}
		},

		/** Whether automations are paused in Workspace settings. */
		paused,

		/**
		 * The pause as history tells it: who paused and when, and how many runs going it stopped for
		 * them since. While not paused, who last let them go again, if anyone.
		 */
		pausing: (): Pause => {
			const by = settingOf(PAUSED_BY)
			const at = Number(settingOf(PAUSED_AT) ?? 0)
			const stopped =
				by === undefined || !paused()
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
			return { paused: paused(), by: by ?? null, at: by === undefined ? null : at, stopped }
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
		 * A run Kira runs itself begins: it is going, as one on the host is, with no run of the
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
						`mirror:${run}:on:${at}`,
					)
				}
				if (seen.spent > known.spent) {
					records.set(
						"automation_run",
						run,
						"spent",
						seen.spent,
						actor,
						`mirror:${run}:spent:${at}`,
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
		) =>
			sql.atomically(() => {
				const known = runOf(run)
				const life = lifeOf(run)
				if (known === undefined || life === undefined || life._tag === "Ended") {
					return
				}
				if (
					(how === "failed" || (how === "done" && filteredAt(why ?? null) !== null)) &&
					why !== undefined &&
					why.trim() !== ""
				) {
					sql.run("UPDATE automation_runs SET why = ? WHERE id = ?", why.trim().slice(0, 500), run)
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
				if (filteredAt(why ?? null) === null) {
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
export type Automations = ReturnType<typeof makeAutomations>
