import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { FormDate } from "./AutomationDateForm.ts"
import { FormQueue } from "./AutomationQueueForm.ts"
import { WaitUnit } from "./AutomationWait.ts"
import { FormWaited, formWaited } from "./AutomationWaited.ts"
import { HeaderRow } from "./WebHeadersForm.ts"
import { EventOn } from "@kira/board/AutomationEvents"
import { RunOn } from "@kira/board/AutomationHere"
import { EventValue, Retries } from "@kira/board/Automations"
import { WebhookVerification } from "@kira/board/AutomationDefinition"
import { OPERATORS } from "@kira/board/Conditions"
import { RuleTest } from "@kira/board/RuleTests"
import { Effect, Schema } from "effect"

/** The kinds of step the form writes: each goes on to the one after it. */
export const FORM_KINDS = [
	"agent",
	"chat",
	"tool",
	"web",
	"code",
	"wait",
	"act",
	"if",
	"decide",
	"approve",
	"loop",
	"sub",
	"transform",
	"filter",
	"parallel",
	"end",
] as const

export type FormKind = (typeof FORM_KINDS)[number]

export const STEP_UI = {
	agent: { label: "Bot", group: "flow", icon: "bot", tint: "bot" },
	chat: { label: "Message a bot", group: "flow", icon: "chat", tint: null },
	tool: { label: "App action", group: "outside", icon: "plug", tint: "reach" },
	web: { label: "Web request", group: "outside", icon: "globe", tint: "reach" },
	code: { label: "Code", group: "outside", icon: "terminal", tint: "code" },
	wait: { label: "Wait", group: "flow", icon: "clock", tint: "wait" },
	end: { label: "End", group: "flow", icon: "flag", tint: null },
	act: { label: "Action in kira", group: "catalog", icon: "flow", tint: null },
	if: { label: "If", group: "flow", icon: "branch", tint: "logic" },
	decide: { label: "Decide", group: "flow", icon: "branch", tint: "logic" },
	approve: { label: "Approval", group: "flow", icon: "check", tint: "approve" },
	loop: { label: "Loop", group: "flow", icon: "flow", tint: "logic" },
	sub: { label: "Run another automation", group: "flow", icon: "flow", tint: "logic" },
	transform: { label: "Format", group: "flow", icon: "sliders", tint: "logic" },
	filter: { label: "Filter", group: "flow", icon: "branch", tint: "logic" },
	parallel: { label: "At once", group: "flow", icon: "grid4", tint: "logic" },
} as const satisfies Record<
	FormKind,
	{
		readonly label: string
		readonly group: "flow" | "outside" | "catalog"
		readonly icon: FrameIconName
		readonly tint: "bot" | "reach" | "code" | "logic" | "wait" | "approve" | null
	}
>

export const ADDABLE = FORM_KINDS.filter((kind) => STEP_UI[kind].group !== "catalog")

/** What a loop runs for each item: one step, of one of these kinds. */
export const LOOPED: ReadonlySet<FormKind> = new Set(["agent", "act", "web", "code"])

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const

const ToolRef = Schema.Struct({ connection: Schema.String, tool: Schema.String })

/** One step: every kind's fields, as typed; only its own kind's are written. */
export const FormStep = Schema.Struct({
	id: Schema.String,
	kind: Schema.Literals(FORM_KINDS),
	/** agent */
	prompt: Schema.String,
	/** web; an empty body is none */
	method: Schema.Literals(METHODS),
	url: Schema.String,
	headers: Schema.Array(HeaderRow).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	body: Schema.String,
	/** code; its tools are kept as they are */
	script: Schema.String,
	tools: Schema.Array(ToolRef),
	/** tool; an empty connection or tool is one filled in at run time; input as JSON text */
	connection: Schema.String,
	tool: Schema.String,
	/** tool; the action picked, as JSON text; empty is none picked yet */
	action: Schema.optional(Schema.String),
	input: Schema.String,
	/** wait, in seconds as typed */
	seconds: Schema.String,
	/** wait: the unit its person says it in; left out, the largest that fits */
	unit: Schema.optional(WaitUnit),
	/** end; empty is none */
	result: Schema.String,
	/** act: the door's command, and its input as JSON text in `input` */
	command: Schema.optional(Schema.String),
	/** decide: the question a model answers; approve: what the person is asked */
	question: Schema.optional(Schema.String),
	message: Schema.optional(Schema.String),
	/** loop: the list it goes through, and the most items it takes, as typed */
	items: Schema.optional(Schema.String),
	max: Schema.optional(Schema.String),
	/** sub: the automation it runs, by id */
	automation: Schema.optional(Schema.String),
	mapping: Schema.optional(Schema.String),
	requireResult: Schema.optional(Schema.String),
	/** transform (Format): what it makes, text or JSON, with `{{path | formatter}}` in it */
	template: Schema.optional(Schema.String),
	/** agent: the bot that does it, when not the automation's own; empty or none is its own */
	bot: Schema.optional(Schema.String),
	/** chat: where the word goes; "chat" (left out) is its conversation with the person */
	runsIn: Schema.optional(Schema.Literals(["chat", "local"])),
	/** chat: the model it runs on, in a chat of its own; empty or none is its bot's */
	model: Schema.optional(Schema.String),
	/** web or act: how it is tried again; kept as it was read */
	retries: Schema.optional(Retries),
})

export type FormStep = typeof FormStep.Type

/**
 * A path a step may take: the steps one of its branches holds. A branch belongs to the step named
 * `owner`; its place among that step's branches is its place here. An if's are its rules in order,
 * then Otherwise; a decide's, its answers; an approval's, Yes then No; a loop's, For each; a step
 * that can fail may hold If it fails. It either ends the run or goes on after its owner.
 */
export const FormBranch = Schema.Struct({
	owner: Schema.String,
	/** an if's rule or a decide's answer as typed; the rest are named by what they are */
	label: Schema.String,
	/** an if's rule as a comparison, when it is one; its label then says it in words */
	test: Schema.optional(RuleTest),
	rejoins: Schema.Boolean,
	steps: Schema.Array(FormStep),
})

export type FormBranch = typeof FormBranch.Type

/** Which list of steps a change is to: the form's own path, or one of a step's branches. */
export const Within = Schema.Struct({ owner: Schema.String, branch: Schema.Int })

export type Within = typeof Within.Type

export const TRIGGER_KINDS = [
	"manual",
	"schedule",
	"event",
	"date",
	"queue",
	"webhook",
	"email",
] as const

const WHEN = ["any", "created", "changed", "happens"] as const

const OPS = OPERATORS

/** A condition: the field, how it's compared, and the value, kept as its type. */
export const FormCondition = Schema.Struct({
	field: Schema.String,
	op: Schema.Literals(OPS),
	value: EventValue,
	incompleteDate: Schema.optional(Schema.Literal(true)),
})

export type FormCondition = typeof FormCondition.Type

export const FormTrigger = Schema.Struct({
	kind: Schema.Literals(TRIGGER_KINDS),
	/** by hand: the type of record it is run on; null for one that takes none */
	inputs: Schema.optional(Schema.String),
	runOn: Schema.NullOr(RunOn).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	cron: Schema.String,
	timezone: Schema.String,
	/** schedule: the one moment it runs at, as ms from the epoch; null for a schedule that repeats */
	once: Schema.NullOr(Schema.Finite).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** schedule: a missed slot runs once late, however late it is */
	through: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	catchUp: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	on: EventOn,
	/** the project it's in, by id; empty is any */
	project: Schema.String,
	when: Schema.Literals(WHEN),
	/** for "changed": the one field; empty for any */
	whenField: Schema.String,
	/** for a bot's ask that nobody answers: how long it has waited */
	waited: FormWaited.pipe(Schema.withDecodingDefaultKey(Effect.sync(() => formWaited()))),
	/** a row's: the table it is in, by id; empty is any. Saved as a condition (AutomationRowPick.ts) */
	table: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	conditions: Schema.Array(FormCondition),
	/** "Any of these": one of them must hold besides every condition above; none from before it */
	any: Schema.Array(FormCondition).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** date: which one it waits for, and how long from it */
	date: FormDate,
	/** queue: which records, and what each must be */
	queue: FormQueue,
	/** webhook: how a delivery must be signed; none is what an older draft holds, and it is not written when it is none */
	verification: Schema.optional(WebhookVerification),
})

export type FormTrigger = typeof FormTrigger.Type

export const Form = Schema.Struct({
	trigger: FormTrigger,
	steps: Schema.Array(FormStep),
	/** the branches of every step, those of steps inside branches too; left out, none */
	branches: Schema.optional(Schema.Array(FormBranch)),
	/** a sample of what a webhook or an email delivers, to pick its fields from; it is not saved with the steps */
	sample: Schema.optional(Schema.String),
	/** the last step moved, and the step it stood before, so one press can put it back; not saved */
	moved: Schema.optional(
		Schema.Struct({ step: Schema.String, before: Schema.NullOr(Schema.String) }),
	),
	/** what each step gave back in the last test, as JSON text by the step's id, to pick its fields from; not saved with the steps */
	outputs: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** where each message step posts, or the table of each step that sets cells, by the step's id, as chosen before a field of it has a value; not saved with the steps */
	places: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** where the caret is in the text field a person last used: what fills in goes there */
	caret: Schema.optional(Schema.Struct({ field: Schema.String, at: Schema.Int })),
	bot: Schema.String,
	/** dollars, as typed */
	budget: Schema.String,
	/** failed runs in a row that turn it off, as typed; empty for the usual */
	errorLimit: Schema.String,
	/** the ends of a run that are told, as their names with commas between; left out, the usual */
	tells: Schema.optional(Schema.String),
	/** the channel they are told in, by its id; left out or empty, nobody is told */
	tellsIn: Schema.optional(Schema.String),
	/** how many runs go at once, how many may wait, and what becomes of one that comes while it is busy; left out, the usual */
	atOnce: Schema.optional(Schema.String),
	queueMost: Schema.optional(Schema.String),
	whenBusy: Schema.optional(Schema.String),
})

export type Form = typeof Form.Type
