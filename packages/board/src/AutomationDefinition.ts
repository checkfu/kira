import type { CannotRun } from "./Bots.ts"
import {
	actionOfStep,
	apiOperationOf,
	methodEffectOf,
	stricterEffectOf,
	ToolAction,
} from "./AutomationTools.ts"
import { OutwardPolicy, startingPolicy } from "./Outward.ts"
import { emailOf } from "./People.ts"
import { Effect, Schema } from "effect"
import { canHappen, EVENT_FACTS, EVENT_RECORDS, EventOn, Happening } from "./AutomationEvents.ts"
import { DATE_TRIGGER, dateProblems } from "./AutomationDates.ts"
import { RunOn } from "./AutomationHere.ts"
import { graphOf } from "./AutomationGraph.ts"
import { localSafe, needsHostAt, needsHostWords, returnsLocally } from "./AutomationLocal.ts"
import { PACE_FIELDS } from "./AutomationPace.ts"
import { Notify } from "./AutomationTells.ts"
import {
	aboutChange,
	BY_FIELDS,
	Condition,
	holdsCondition,
	OPERATOR_WORDS,
	fits,
	operatorOf,
	valueOf,
	WAS,
} from "./Conditions.ts"
import { cronFault, cronFaultWords, isZone } from "./Cron.ts"
import { formatProblemsOf } from "./AutomationFormat.ts"
import { parallelProblems } from "./AutomationParallel.ts"
import { RuleTest, testProblem } from "./RuleTests.ts"
import { columnIn } from "./RowEvents.ts"
import type { ColumnWords } from "./RowEvents.ts"
import { fieldAsked, PLACE_WORDS, subjectWords } from "./FieldWords.ts"
import { Model } from "./HostedBotTypes.ts"
import { HomeType } from "./Messages.ts"
import { stillToGive } from "./UnpickedConditions.ts"
import { Waited } from "./ApprovalsWaiting.ts"
import { isRefused } from "./Refused.ts"
import { compileIds, Filter, RecordView } from "./Questions.ts"
import { DayText, Id } from "./Values.ts"
import { secretProblems, secretsIn } from "./SecretRefs.ts"
import type { SecretOf } from "./SecretRefs.ts"
import { HeaderName, WebHeaders } from "./WebHeaders.ts"

/** The most steps one automation holds. */
export const STEPS_MOST = 100

/** The most connected apps one automation may call: the agent service takes no more for one. */
const CONNECTIONS_PER_AUTOMATION = 16
/** The most items a loop goes through. */
export const LOOP_MOST = 50
/** The longest a wait step waits, in seconds: a week. */
export const WAIT_MOST = 7 * 24 * 60 * 60
/** How many failed runs in a row turn an automation off, unless its version says. */
export const ERROR_LIMIT = 3
/** The longest text a step holds: a prompt, a script, a template. */
const STEP_TEXT = 20_000

const Text = Schema.String.check(Schema.isMaxLength(STEP_TEXT))
const reserved = new Set([
	"body",
	"automation",
	"run",
	"cause",
	"for",
	"outside",
	"constructor",
	"prototype",
	"secrets",
])
const InputName = Schema.String.check(
	Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/u),
	Schema.makeFilter((name) => !reserved.has(name)),
)
export const InputNames = Schema.Array(InputName).check(
	Schema.isMinLength(1),
	Schema.isMaxLength(20),
	Schema.isUnique(),
)
export const InputMap = Schema.Array(
	Schema.Struct({
		name: InputName,
		kind: Schema.Literals(["literal", "path"]),
		value: Text,
	}),
).check(Schema.isMinLength(1), Schema.isMaxLength(20))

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
		/** the action picked: null until one is; a problem at the step until then */
		action: Schema.optional(Schema.NullOr(ToolAction)),
		/** kept for stored MCP steps: decode-default from the action */
		tool: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	/**
	 * A word to the bot whose chat it is: the message is queued into that bot's conversation with
	 * the person the run is for (runsIn "chat", the default) or started as a chat of its own for
	 * this run ("local"). `bot` names the hosted bot whose chat it is; left out, the automation's
	 * own. It waits for the bot's answer, as an approval waits: what it said is the step's output.
	 * With a `model` it is always a chat of its own, on that model: one conversation keeps one model.
	 */
	Schema.Struct({
		kind: Schema.Literal("chat"),
		prompt: Text,
		bot: Schema.optional(Schema.String),
		runsIn: Schema.Literals(["chat", "local"]).pipe(
			Schema.optional,
			Schema.withDecodingDefaultType(Effect.succeed("chat" as const)),
		),
		queue: Schema.optional(Schema.Literal(true)),
		model: Schema.optional(Model),
		next: Next,
	}),
	/** A yes or no from the person the run acts as. */
	Schema.Struct({ kind: Schema.Literal("approve"), message: Text, yes: Next, no: Next }),
	/** Another automation, run as a step. */
	Schema.Struct({
		kind: Schema.Literal("sub"),
		automation: Id,
		mapping: Schema.optional(InputMap),
		requireResult: Schema.optional(Schema.Literal(true)),
		next: Next,
	}),
	/** Branches at once, then on together. */
	Schema.Struct({ kind: Schema.Literal("parallel"), branches: Schema.Array(StepId), next: Next }),
	/** The end, with what the run answers. */
	Schema.Struct({ kind: Schema.Literal("end"), result: Schema.optional(Text) }),
])
export type Step = typeof Step.Type
export type StepKind = Step["kind"]

/** The steps that run a model, whose spending a run's budget counts: a budget of 0 stops them. */
export const SPENDS: ReadonlySet<StepKind> = new Set<StepKind>(["agent", "decide", "code"])

/** Whether a definition has a step that spends, so that its budget can stop it. */
export const spends = (definition: { readonly steps: Readonly<Record<string, Step>> }): boolean =>
	Object.values(definition.steps).some((step) => SPENDS.has(step.kind))

/** The steps Checkfu runs today: a draft with any other cannot be turned on. */
export const STEPS_RUN: ReadonlySet<StepKind> = new Set<StepKind>([
	"agent",
	"act",
	"chat",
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
export const BY_HAND = "run by hand"
/** The newest records looked through for one that would start a try. */
export const SAMPLES_READ = 50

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
export const asKept = (value: unknown): string | number | null =>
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
export const ofRecordOnly = (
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

/** How old a delivery a checked signature still takes, in seconds: senders retry, and clocks drift. */
export const VERIFY_TOLERANCE = 5 * 60

/** The check that asks nothing of a delivery: whatever is sent to the address starts a run. */
export const NO_SIGNATURE_CHECK = { _tag: "None" } as const

/**
 * How a delivery to the address must be signed, as one of the schemes senders come with. `None`
 * asks nothing. Each other case names the person's secret whose value does the signing, written
 * the way a step writes one (`{{secrets.NAME}}`), and its scheme:
 *
 * - `Header`: the sender's own header, the secret's HMAC of the body in hex (SHA-256 or SHA-1).
 *   Where the delivery says its time in a Date header, it must be no older than `tolerance`. That
 *   header is the sender's own and is not signed, so a sender that leaves it out dates nothing:
 *   this scheme alone stops no replay of a delivery taken once, and neither does the next.
 * - `SharedToken`: a token the person shares with the sender, sent as it is in the header the
 *   person names. It signs nothing and dates nothing: anyone who holds the token, or one delivery
 *   sent with it, can send it again. The body digest tells the same words apart from new ones
 *   for a while (Automations.ts), and that is all it gives; a sender that means to be safe from
 *   replays signs with one of the schemes below.
 * - `StandardWebhooks`: the reference webhook signing scheme — webhook-id, webhook-timestamp and
 *   webhook-signature headers, the signature `v1,` then the base64 HMAC-SHA256 of
 *   "id.timestamp.body", the time within `VERIFY_TOLERANCE`. Its id is signed, so a delivery is
 *   known by it and sent again is the one it was.
 * - `GitHub`: the reference code host's signature header, "sha256=" then the hex HMAC-SHA256 of
 *   the body. Its id header is not signed, so a delivery is known by its body.
 * - `Stripe`: the reference payments provider's signature header, "t=<time>,v1=<hex>" signing
 *   "time.body", the time within `VERIFY_TOLERANCE`. Its event id is in the signed body, so a
 *   delivery is known by it.
 */
export const WebhookVerification = Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Header", {
		secretRef: Schema.String,
		header: HeaderName,
		algorithm: Schema.Literals(["sha256", "sha1"]),
		tolerance: Schema.optional(
			Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 86_400 })),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(VERIFY_TOLERANCE))),
	}),
	Schema.TaggedStruct("SharedToken", { secretRef: Schema.String, header: HeaderName }),
	Schema.TaggedStruct("StandardWebhooks", { secretRef: Schema.String }),
	Schema.TaggedStruct("GitHub", { secretRef: Schema.String }),
	Schema.TaggedStruct("Stripe", { secretRef: Schema.String }),
])
export type WebhookVerification = typeof WebhookVerification.Type

/**
 * The schemes a delivery may be checked by, as a person picks one: `name` is said wherever one
 * is picked, and `setup` says where its secret goes. One list — the schema's tags above, the
 * builder's picker and its words read it — so a sender's name is written here and nowhere else.
 */
export const WEBHOOK_VERIFY_WORDS = [
	{
		_tag: "None",
		name: "No check",
		setup: "Whatever is sent to its address starts a run.",
	},
	{
		_tag: "Header",
		name: "A header it signs with",
		setup:
			"In the sender's settings for its webhook, set the header it signs in, and paste the value of the secret you picked as its signing secret. Set Content-Type to application/json.",
	},
	{
		_tag: "SharedToken",
		name: "A shared token",
		setup:
			"Make a secret of the token, and have the sender send its value as it is in the header you name here. It proves the sender holds the token and nothing more: a delivery sent once can be sent again by anyone who saw it. A sender that signs its deliveries is safer: pick the scheme it signs with.",
	},
	{
		_tag: "StandardWebhooks",
		name: "Standard Webhooks",
		setup:
			"In the sender: the endpoint's settings. Set Content-Type to application/json and paste the value of the secret you picked as the endpoint's secret.",
	},
	{
		_tag: "GitHub",
		name: "GitHub",
		setup:
			"In GitHub: the repository's Settings → Webhooks. Set Content-Type to application/json and paste the value of the secret you picked as the webhook's secret.",
	},
	{
		_tag: "Stripe",
		name: "Stripe",
		setup:
			"In Stripe: Developers → Webhooks. Set the endpoint's signing secret to the value of the secret you picked.",
	},
] as const satisfies ReadonlyArray<{
	readonly _tag: WebhookVerification["_tag"]
	readonly name: string
	readonly setup: string
}>

/** What starts a run. */
export const Trigger = Schema.Union([
	/**
	 * By hand: the caller picks the key. With `on`, it is run on a record of that type, from the
	 * record's own menu, and its run is given that record as `trigger.body`.
	 */
	Schema.Struct({
		kind: Schema.Literal("manual"),
		inputs: Schema.optional(InputNames),
		on: Schema.optional(RunOn),
	}),
	/**
	 * On a schedule: a cron line in a time zone. A missed slot is never caught up, unless
	 * `catchUp`: then it is run once, late, while it is no more than MISSED_AFTER late. With
	 * `once`, the moment itself: it runs then, once, and turns itself off.
	 */
	Schema.Struct({
		kind: Schema.Literal("schedule"),
		cron: Schema.String.check(Schema.isMaxLength(100)),
		timezone: Schema.String.check(Schema.isMaxLength(64)),
		/** Inclusive final day in the schedule’s time zone. */
		through: Schema.optional(DayText),
		/** the one moment it runs at, as ms from the epoch; left out for a schedule that repeats */
		once: Schema.NullOr(Schema.Finite).pipe(
			Schema.optional,
			Schema.withDecodingDefaultType(Effect.succeed(null)),
		),
		/** a missed slot runs once late, while it is no more than MISSED_AFTER late */
		catchUp: Schema.Boolean.pipe(
			Schema.optional,
			Schema.withDecodingDefaultType(Effect.succeed(false)),
		),
	}).check(
		Schema.makeFilter(
			(schedule) =>
				schedule.through === undefined ||
				typeof schedule.once !== "number" ||
				"A one-time reminder cannot have a final day.",
		),
	),
	/**
	 * Something happening in kira: a change of one kind to a type of record, maybe in a project,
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
	/**
	 * A webhook: an address holding a long random secret. How a delivery must be signed is said
	 * with it, and is nothing when it is not: an address from before checks nothing, as it always
	 * was.
	 */
	Schema.Struct({
		kind: Schema.Literal("webhook"),
		verification: Schema.optional(WebhookVerification).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(NO_SIGNATURE_CHECK)),
		),
	}),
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
	/** Which ends of its runs are told, in which channel; left out, as NOTIFY_USUAL: none. */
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

/** What an agent step that names no bot, on an automation with no default, says at its step. */
const NO_STEP_BOT = "Pick which bot it asks."

/** Why a version's bot can't run it, said of that bot by name, with what its person can do. */
const BOT_CANNOT: Readonly<Record<CannotRun, (name: string) => string>> = {
	Unknown: () => "Its bot isn't one this workspace has.",
	Disconnected: (name) =>
		`${name}'s sign-in has ended, so it can't run this. Pick another under Runs as, or connect it again.`,
	Paused: (name) =>
		`${name} is paused, so it can't run this. Resume it, or pick another under Runs as.`,
	ReadOnly: (name) =>
		`${name} may only read, so it can't run this. Let it change things, or pick another under Runs as.`,
}

export const mappingProblem = (
	parent: Definition,
	at: string,
	sub: Extract<Step, { kind: "sub" }>,
	child: Definition | undefined,
	known = true,
): string | undefined => {
	const names = child?.trigger.kind === "manual" ? child.trigger.inputs : undefined
	const mapping = sub.mapping ?? []
	if (names === undefined && mapping.length === 0) {
		return undefined
	}
	if (!localSafe(parent) || (child !== undefined && !localSafe(child))) {
		return "Mapped inputs require two local automations."
	}
	if (
		known &&
		(names === undefined ||
			mapping.length !== names.length ||
			names.some((name) => !mapping.some((field) => field.name === name)))
	) {
		return names === undefined
			? "Remove the mapping or choose a manual automation with required inputs."
			: "Map each required input once: " + names.join(", ") + "."
	}
	for (const field of mapping) {
		if (field.kind === "literal") {
			continue
		}
		const match = /^nodes\.([a-z][a-z0-9_]*)\.output(?:\.[a-zA-Z0-9_-]+)*$/u.exec(field.value)
		if (/^trigger\.body(?:\.[a-zA-Z0-9_-]+)*$/u.test(field.value)) {
			continue
		}
		const source = match?.[1]
		if (source === undefined || parent.steps[source] === undefined || source === at) {
			return "Choose a trigger field or earlier step output for " + field.name + "."
		}
		const pending = [parent.start]
		const seen = new Set<string>()
		for (const id of pending) {
			if (id === at) {
				return "The step " + source + " must run before input " + field.name + " is read."
			}
			const step = parent.steps[id]
			if (id !== source && !seen.has(id) && step !== undefined) {
				seen.add(id)
				for (const next of exitsOf(step)) {
					if (next !== null) {
						pending.push(next)
					}
				}
			}
		}
	}
	return undefined
}

/** A step's places to go next. */
export const exitsOf = (step: Step): ReadonlyArray<string | null> => {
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

/** Whether a run that works out can end at this step: it is an end, a filter, or one of its ways on is none. */
const endsHere = (step: Step): boolean => {
	switch (step.kind) {
		case "end":
			return true
		case "if":
			return step.filter === true || exitsOf(step).includes(null)
		case "tool":
		case "web":
		case "code":
		case "act":
			// a failure that goes nowhere fails the run: it is no way to finish
			return step.next === null
		default:
			return exitsOf(step).includes(null)
	}
}

/**
 * The steps from the start round which no run can finish: every step they reach goes on to another,
 * so a run goes round until its cap. Empty when some path ends, or when the start is no step.
 */
const roundWithNoWayOut = (definition: Definition): ReadonlyArray<string> => {
	const reached: Array<string> = []
	const queue = [definition.start]
	for (const name of queue) {
		const step = definition.steps[name]
		if (step === undefined) {
			return []
		}
		if (reached.includes(name)) {
			continue
		}
		if (endsHere(step)) {
			return []
		}
		reached.push(name)
		queue.push(...exitsOf(step).filter((exit) => exit !== null))
	}
	return reached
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
	/** Why its bot can't run it now, and the bot's name; null when it can. */
	readonly botCannot: (bot: string) => { readonly why: CannotRun; readonly name: string } | null
	/** Whose a bot is, as an email; none for one this workspace doesn't have. Absent, not asked. */
	readonly botOwner?: (bot: string) => string | undefined
	/**
	 * The person whose the automation is, as an email: its owner. A step's bot must be theirs,
	 * since a run acts as its owner. Absent, not asked.
	 */
	readonly owner?: string
	readonly childDefinition?: (id: string) => Definition | undefined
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
	readonly issueReferenceStands?: (
		field: "project" | "assignee" | "delegate",
		value: string,
	) => boolean
	/** What a message's home of this id is, for a condition on a message's home; absent, not asked. */
	readonly homeOf?: (id: string) => HomeType | undefined
	/** Why an act step's input does not fit its command, or null; absent, not asked. */
	readonly actProblem?: (command: string, input: Schema.Json) => string | null
	/** Why a tool step can't run, or null; absent, a tool step is a problem. */
	readonly toolProblem?: (
		bot: string,
		connection: string | null,
		action: ToolAction | null,
		input: unknown,
		/** whom the run acts as; absent, not asked */
		person: string | undefined,
	) => string | null
	/** Whether a channel of this id stands and is everyone's, to tell how runs end; absent, not asked. */
	readonly channelOpen?: (id: string) => boolean
	/** A secret of the person it runs as, by its name; absent, not asked. */
	readonly secretOf?: SecretOf
}

/** A record type with its article: "an issue", "a doc". */
export const an = (noun: string): string => `${/^[aeiou]/u.test(noun) ? "an" : "a"} ${noun}`

/** Why nothing starts an automation that listens for what kira no longer has; undefined for others. */
export const startsNothing = (trigger: Trigger): string | undefined => {
	if (trigger.kind !== "event") {
		return undefined
	}
	const { retired, noun } = EVENT_RECORDS[trigger.on]
	return retired === true
		? `It waits for ${an(noun)}, and kira has none any more, so nothing starts it. Pick another event.`
		: undefined
}

/** Why a step that calls a connected app can't run, and what does the same in kira. */
export const NO_APPS =
	"kira holds no connected apps yet, so it can't run. Connect an app under Connections. For something in kira, such as posting a message or changing an issue, add its action from the step menu."

export const tableAsked = (trigger: Conditioned): string | undefined =>
	conditionsOf(trigger).flatMap((condition) =>
		condition.field === "table_id" && "is" in condition && typeof condition.is === "string"
			? [condition.is]
			: [],
	)[0]

/** Why an event trigger would never start: a field its record doesn't have, or a condition of the wrong kind for what is kept there. */
export const eventProblems = (
	trigger: Pick<
		Extract<Trigger, { readonly kind: "event" }>,
		"on" | "when" | "fields" | "conditions" | "any"
	>,
	checking: Pick<
		Checking,
		"fieldOf" | "columnsOf" | "labelStands" | "homeOf" | "issueReferenceStands"
	>,
	/** a date's trigger is not a change: nothing says what a record was or who made it */
	byDate = false,
): ReadonlyArray<Problem> => {
	const { fieldOf, labelStands, homeOf } = checking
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
			`kira keeps no history of ${an(noun)}, so say what happens to it: when {kind:"happens", event}.`,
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
		} else if (on === "issue") {
			const asked =
				"is" in condition
					? [condition.is]
					: "isNot" in condition
						? [condition.isNot]
						: "in" in condition
							? condition.in
							: []
			for (const value of asked) {
				if (
					holds._tag === "Choice" &&
					(typeof value !== "string" || !Object.hasOwn(holds.words, value))
				) {
					never(
						`Unknown ${field} "${String(value)}". Choose one of ${Object.keys(holds.words).join(", ")}.`,
					)
				} else if (
					(column === "project" || column === "assignee" || column === "delegate") &&
					value !== null &&
					(typeof value !== "string" || checking.issueReferenceStands?.(column, value) === false)
				) {
					const need =
						column === "project"
							? "project id"
							: column === "assignee"
								? "person's email"
								: "bot id"
					never(`Unknown ${field} "${String(value)}". Give a ${need}.`)
				}
			}
		} else if (
			on === "message" &&
			field === "home" &&
			"is" in condition &&
			typeof condition.is === "string" &&
			homeOf !== undefined
		) {
			const home = homeOf(condition.is)
			// every one of its conditions must hold: a place of one kind asked to be of another never is
			const asked = (trigger.conditions ?? []).flatMap((each) =>
				each.field === "home_type" && "is" in each && typeof each.is === "string" ? [each.is] : [],
			)
			const other = asked.find((kind) => kind !== home)
			if (home === undefined) {
				never(
					`Nothing here is "${condition.is}" for a message to be posted on, so it never starts: name an issue by its key or a channel by its name.`,
				)
			} else if (other !== undefined) {
				never(
					`It asks for a message on ${Schema.is(HomeType)(other) ? PLACE_WORDS[other] : `"${other}"`}, but the place it names is ${PLACE_WORDS[home]}, so it never starts: take one of the two out.`,
				)
			}
		}
	}
	return problems
}

/** The most a decision's question may be: the agent service's own. */
const QUESTION_MOST = 4096
/**
 * Why a draft cannot be turned on: a step of a kind that doesn't run, a tool or host left to be
 * filled in at run time, a step that goes nowhere that is one, a sub step of itself, a bot that
 * cannot act. None is a draft that can. Connections and the tools each allows are checked here
 * once the board holds them.
 */

/** The steps that act as the automation's bot, with its connections, its model and its name. */
const AS_ITS_BOT: ReadonlySet<Step["kind"]> = new Set(["tool", "act", "decide"])

/**
 * Why a step may not act as the automation's bot, or null: a bot is one person's, and what it holds
 * is theirs, so it serves only a run that acts as them. (An agent or chat step may name a bot of its
 * own, and is asked about that one.)
 */
export const othersBotProblem = (
	step: Step,
	bot: string,
	{ owner, botOwner }: Pick<Checking, "owner" | "botOwner">,
): string | null => {
	const its = AS_ITS_BOT.has(step.kind) && bot !== "" ? botOwner?.(bot) : undefined
	return its === undefined || owner === undefined || emailOf(its) === emailOf(owner)
		? null
		: "It acts as the automation's bot, which is someone else's. A run acts as one person: pick a bot of the person it runs as."
}

export const problemsOf = (definition: Definition, checking: Checking): ReadonlyArray<Problem> => {
	const problems: Array<Problem> = []
	if (definition.trigger.kind === "manual" && definition.trigger.inputs !== undefined) {
		const needs = needsHostAt(definition)
		if (definition.trigger.on !== undefined) {
			problems.push({
				step: null,
				why: "Required inputs go only with an automation that appears nowhere in particular: clear them, or change where it appears.",
			})
		} else if (needs !== undefined) {
			problems.push({
				step: null,
				why: `${needsHostWords(needs)}, so it can't have required inputs. Clear them, or take that step out.`,
			})
		}
	}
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
	const apps = new Set(
		Object.values(definition.steps).flatMap((step) =>
			step.kind === "tool" && typeof step.connection === "string" && step.connection !== ""
				? [step.connection]
				: [],
		),
	)
	if (apps.size > CONNECTIONS_PER_AUTOMATION) {
		problems.push({
			step: null,
			why: `It calls ${apps.size} connected apps, and one automation takes at most ${CONNECTIONS_PER_AUTOMATION}.`,
		})
	}
	if (definition.trigger.kind === "schedule") {
		const fault = cronFault(definition.trigger.cron)
		if (fault !== null) {
			problems.push({
				step: null,
				why: `Its schedule isn't a cron line: ${cronFaultWords(fault)}.`,
			})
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
			why: "The channel it tells how its runs end isn't one everyone reads. Pick another, or tell nobody.",
		})
	}
	if (definition.trigger.kind === "date") {
		const { on, conditions, any } = definition.trigger
		problems.push(
			...dateProblems(definition.trigger).map((why) => ({ step: null, why })),
			...eventProblems({ on, conditions, any }, checking, true),
		)
	}
	// the agent service refuses any path back to a step, so it says this of a flow sent there
	const circle = localSafe(definition) ? roundWithNoWayOut(definition) : []
	if (circle.length > 0) {
		problems.push({
			step: null,
			why: `Its steps go round in a circle with no way out (${circle.join(", ")}): one of them must end, or lead to an end step.`,
		})
	}
	problems.push(...parallelProblems(definition), ...formatProblemsOf(definition))
	if (checking.secretOf !== undefined) {
		problems.push(...secretProblems(definition.steps, checking.secretOf))
	}
	// the signature check names a secret of the person's: one that isn't theirs verifies nothing
	const verification =
		definition.trigger.kind === "webhook" ? definition.trigger.verification : undefined
	const named =
		verification === undefined || verification._tag === "None"
			? undefined
			: secretsIn(verification.secretRef)[0]
	if (named !== undefined && checking.secretOf?.(named) === undefined) {
		problems.push({
			step: null,
			why: "Its webhook's signing secret isn't one of your secrets: pick one you keep.",
		})
	}
	if (definition.bot === "") {
		// an agent step that names no bot of its own has nothing to ask: said at the step
		for (const [name, step] of Object.entries(definition.steps)) {
			if (step.kind === "agent" && (step.bot === undefined || step.bot === "")) {
				problems.push({ step: name, why: NO_STEP_BOT })
			}
		}
	} else {
		const cannot = checking.botCannot(definition.bot)
		if (cannot !== null) {
			problems.push({ step: null, why: BOT_CANNOT[cannot.why](cannot.name) })
		}
	}
	for (const [name, step] of Object.entries(definition.steps)) {
		if (step.kind === "loop" && step.each === name) {
			problems.push({ step: name, why: "A loop cannot run itself for each item." })
		}
		if (!STEPS_RUN.has(step.kind)) {
			problems.push({ step: name, why: `A ${step.kind} step can't run yet.` })
		}
		for (const exit of exitsOf(step)) {
			if (exit !== null && definition.steps[exit] === undefined) {
				problems.push({ step: name, why: `It goes to ${exit}, which isn't a step.` })
			}
		}
		if (step.kind === "agent") {
			// each bot a step asks — its own, or the automation's default — must exist, may act,
			// and belongs to the person whose the automation is: a run acts as its owner, one person
			const bots =
				step.bot !== undefined && step.bot !== ""
					? [step.bot]
					: definition.bot === ""
						? []
						: [definition.bot]
			for (const bot of bots) {
				const cannot = checking.botCannot(bot)
				if (cannot !== null) {
					problems.push({ step: name, why: `Done by: ${BOT_CANNOT[cannot.why](cannot.name)}` })
				} else if (checking.owner !== undefined) {
					const owner = checking.botOwner?.(bot)
					if (owner !== undefined && emailOf(owner) !== emailOf(checking.owner)) {
						problems.push({
							step: name,
							why: "Done by: that bot is not the person whose this automation is. A run acts as one person.",
						})
					}
				}
			}
		}
		// SEEN: a draft with a tool step was offered to turn on and failed its every run
		if (step.kind === "tool") {
			const why =
				checking.toolProblem === undefined
					? `A tool step calls a connected app: ${NO_APPS}`
					: // with no bot named only the workspace's connections are the step's to call
						checking.toolProblem(
							definition.bot,
							step.connection,
							actionOfStep(step),
							step.input,
							checking.owner,
						)
			if (why !== null) {
				problems.push({ step: name, why })
			}
		}
		const theirs = othersBotProblem(step, definition.bot, checking)
		if (theirs !== null) {
			problems.push({ step: name, why: theirs })
		}
		// a step left blank saves and turns on, and then fails every run, or is refused when it is sent
		if (step.kind === "agent" && step.prompt.trim() === "") {
			problems.push({ step: name, why: "It has no words for the bot: write what it is to do." })
		}
		if (step.kind === "chat") {
			if (step.prompt.trim() === "") {
				problems.push({ step: name, why: "It has no words for the bot: write what to say." })
			}
			// the bot whose chat it is: the step's own, else the automation's; neither, nothing to ask
			const bots =
				step.bot !== undefined && step.bot !== ""
					? [step.bot]
					: definition.bot === ""
						? []
						: [definition.bot]
			if (bots.length === 0) {
				problems.push({ step: name, why: NO_STEP_BOT })
			}
			for (const bot of bots) {
				const cannot = checking.botCannot(bot)
				if (cannot !== null) {
					problems.push({ step: name, why: `Said to: ${BOT_CANNOT[cannot.why](cannot.name)}` })
				} else if (checking.owner !== undefined) {
					const owner = checking.botOwner?.(bot)
					if (owner !== undefined && emailOf(owner) !== emailOf(checking.owner)) {
						problems.push({
							step: name,
							why: "Said to: that bot is not the person whose this automation is. A run acts as one person.",
						})
					}
				}
			}
		}
		if (step.kind === "code" && step.script.trim() === "") {
			problems.push({ step: name, why: "Its code is empty." })
		}
		if (step.kind === "decide" && step.question.length > QUESTION_MOST) {
			problems.push({
				step: name,
				why: `Its question is over ${QUESTION_MOST} characters: the agent service reads no more.`,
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
			} else {
				const child = checking.childDefinition?.(step.automation)
				if (
					step.requireResult &&
					(!localSafe(definition) ||
						(checking.childDefinition !== undefined && !returnsLocally(child)))
				) {
					problems.push({
						step: name,
						why: "To use a result, both automations must run locally and the other must have an End step with a result.",
					})
				}
				const why = mappingProblem(
					definition,
					name,
					step,
					child,
					checking.childDefinition !== undefined,
				)
				if (why !== undefined) {
					problems.push({ step: name, why })
				}
			}
		}
	}
	return [...problems, ...unsendableOf(definition, checking, problems)]
}

/**
 * What would stop this flow being sent to the agent service, for the steps nothing is said of yet:
 * a person hears it as they save, not once they turn it on. A flow kira runs itself is never sent.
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
): ReadonlyArray<{
	readonly step: string
	readonly kind: StepKind
	readonly fixed: boolean
	readonly effect?: "read" | "write" | "destructive"
}> =>
	Object.entries(definition.steps).flatMap(([step, value]) => {
		if (!OUTWARD.has(value.kind)) {
			return []
		}
		const text = JSON.stringify(value)
		// an API action's snapshot says its effect, beside what its method says: a step starts at the
		// stricter of the two, so a DELETE said to read still waits as the destructive one it is
		const operation =
			value.kind === "tool" && value.action !== null && value.action !== undefined
				? apiOperationOf(value.action)
				: null
		const effect =
			operation === null
				? undefined
				: stricterEffectOf(methodEffectOf(operation.method), operation.effect)
		return [
			{
				step,
				kind: value.kind,
				fixed: !text.includes("{{"),
				...(effect === undefined ? {} : { effect }),
			},
		]
	})

/** The policies a version starts with: always for a step with fixed inputs, ask unless marked for the rest. */
export const startingPolicies = (definition: Definition): Policies =>
	Object.fromEntries(
		outwardOf(definition).map(
			(each) =>
				[
					each.step,
					startingPolicy("step", {
						fixed: each.fixed,
						...(each.effect === undefined ? {} : { effect: each.effect }),
					}),
				] as const,
		),
	)
