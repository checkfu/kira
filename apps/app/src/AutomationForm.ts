import { OPERATORS, operatorOf, valueAsKept } from "@kira/board/Conditions"
import { FieldKind } from "@kira/board/DataTables"
import type { ColumnWords } from "@kira/board/RowEvents"
import { pickInChat } from "./AutomationChatPick.ts"
import { conditionsWithTable, pickTable, tableApart } from "./AutomationRowPick.ts"
import { conditionWith, newCondition, waitsFor } from "./AutomationConditionForm.ts"
import { startedWords, subjectWords } from "@kira/board/FieldWords"
import { isWaiting, pickApp, pickEvent, startsPicked, whenOf } from "./AutomationEventPick.ts"
import { FormWaited, formWaited, WAITED_WRONG, waitedMinutes } from "./AutomationWaited.ts"
import { EVENT_BESIDES, EventOn } from "@kira/board/AutomationEvents"
import { RunOn } from "@kira/board/AutomationHere"
import type { Definition, EventCondition, Step, Trigger } from "@kira/board/Automations"
import {
	conditionsOf,
	Definition as DefinitionSchema,
	EVENT_FIELDS,
	EventValue,
	LOOP_MOST,
	Retries,
} from "@kira/board/Automations"
import { Effect, Option, Schema } from "effect"
import {
	editedHeaders,
	headerRows,
	HeaderRow,
	HeadersEdit,
	unwrittenHeaders,
	withHeaders,
} from "./WebHeadersForm.ts"
import { paceOf, paceWritten } from "./AutomationPaceFields.ts"
import { notifyOf, tellsOf } from "./AutomationTells.ts"
import { isDayField } from "@kira/board/AutomationDates"
import { columnsIn, RECORD_VIEWS } from "@kira/board/Questions"
import {
	BLANK_DATE,
	DATE_SIDES,
	DATE_UNITS,
	dateFor,
	dateOn,
	dateUnwritten,
	FormDate,
	formDate,
	offsetOf,
} from "./AutomationDateForm.ts"
import { actProblem, actOf } from "@kira/board/AutomationActs"
import { outputFields } from "./AutomationSample.ts"
import { waitSeconds, WaitUnit } from "./AutomationWait.ts"
import { RuleTest, testWords } from "@kira/board/RuleTests"
import { unwrittenTest } from "./RuleTestForm.ts"
import { catalogAction } from "@kira/board/ActCatalog"
import { actFieldsOf, inputForCommand, withFieldText } from "./AutomationActForm.ts"
import {
	allSteps,
	branchesHeld,
	locate,
	stepsIn,
	withBranch,
	withoutBranch,
	withoutStep,
	withSteps,
	stepNumbers,
	stepsRunBefore,
	withPathAfter,
} from "./AutomationFormPaths.ts"
import { BRANCHES_MOST } from "@kira/board/AutomationParallel"
import {
	AT_ONCE,
	FAILED,
	FOR_EACH,
	OTHERWISE,
	flowOf,
	payloadOf,
	stepsOf,
} from "./AutomationTree.ts"
import type { FlowBranch, FlowStep, Payload } from "./AutomationTree.ts"
import {
	BLANK_QUEUE,
	editedQueue,
	FormQueue,
	formQueue,
	QueueEdit,
	writeQueue,
} from "./AutomationQueueForm.ts"

// An automation's definition as a form a person fills in: what starts it, its steps one after the
// other, its bot and what a run may spend. The form holds what the definition holds, as text where
// a person types it; a definition it can't hold (one that loops back) is written as text
// instead, and says why.

/** The kinds of step the form writes: each goes on to the one after it. */
export const FORM_KINDS = [
	"agent",
	"tool",
	"web",
	"code",
	"wait",
	"end",
	"act",
	"if",
	"decide",
	"approve",
	"loop",
	"sub",
	"transform",
	"filter",
	"parallel",
] as const
export type FormKind = (typeof FORM_KINDS)[number]

/** The kinds a person adds here. A tool step needs a connected app, which Kira doesn't hold yet. */
export const ADDABLE: ReadonlyArray<FormKind> = [
	"agent",
	"web",
	"code",
	"wait",
	"if",
	"decide",
	"approve",
	"loop",
	"sub",
	"transform",
	"filter",
	"parallel",
	"end",
]

/** How each kind is called where a person picks one. */
export const KIND_WORDS = {
	agent: "Bot",
	tool: "Tool in a connected app",
	web: "Web request",
	code: "Code",
	wait: "Wait",
	end: "End",
	act: "Action in Kira",
	if: "If",
	decide: "Decide",
	approve: "Approval",
	loop: "Loop",
	sub: "Run another automation",
	transform: "Format",
	filter: "Filter",
	parallel: "At once",
} as const satisfies Record<FormKind, string>

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const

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
	/** transform (Format): what it makes, text or JSON, with `{{path | formatter}}` in it */
	template: Schema.optional(Schema.String),
	/** agent: the bot that does it, when not the automation's own; empty or none is its own */
	bot: Schema.optional(Schema.String),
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

const TRIGGER_KINDS = ["manual", "schedule", "event", "date", "queue", "webhook", "email"] as const
const WHEN = ["any", "created", "changed", "happens"] as const
const OPS = OPERATORS

/** A condition: the field, how it's compared, and the value, kept as its type. */
export const FormCondition = Schema.Struct({
	field: Schema.String,
	op: Schema.Literals(OPS),
	value: EventValue,
})
export type FormCondition = typeof FormCondition.Type

export const FormTrigger = Schema.Struct({
	kind: Schema.Literals(TRIGGER_KINDS),
	/** by hand: the type of record it is run on; null for one that takes none */
	runOn: Schema.NullOr(RunOn).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	cron: Schema.String,
	timezone: Schema.String,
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
	/** where the caret is in the text field a person last used: what fills in goes there */
	caret: Schema.optional(Schema.Struct({ field: Schema.String, at: Schema.Int })),
	bot: Schema.String,
	/** dollars, as typed */
	budget: Schema.String,
	/** failed runs in a row that turn it off, as typed; empty for the usual */
	errorLimit: Schema.String,
	/** the ends of a run that are told, as their names with commas between; left out, the usual */
	tells: Schema.optional(Schema.String),
	/** the channel they are told in, by its id; left out or empty, the inbox */
	tellsIn: Schema.optional(Schema.String),
	/** how many runs go at once, how many may wait, and what becomes of one that comes while it is busy; left out, the usual */
	atOnce: Schema.optional(Schema.String),
	queueMost: Schema.optional(Schema.String),
	whenBusy: Schema.optional(Schema.String),
})
export type Form = typeof Form.Type

/** A step of a kind with nothing filled in. */
export const blankStep = (id: string, kind: FormKind): FormStep => ({
	id,
	kind,
	prompt: "",
	method: "GET",
	url: "",
	headers: [],
	body: "",
	script: "",
	tools: [],
	connection: "",
	tool: "",
	input: "{}",
	seconds: "60",
	result: "",
	command: "",
	question: "",
	message: "",
	items: "",
	max: "10",
	automation: "",
})

/** The paths a new step of a kind starts with: an if has a rule and its otherwise, a decide two answers. */
export const blankBranches = (id: string, kind: FormKind): ReadonlyArray<FormBranch> => {
	const branch = (label: string, rejoins = true): FormBranch => ({
		owner: id,
		label,
		rejoins,
		steps: [],
	})
	switch (kind) {
		case "if":
			return [branch(""), branch(OTHERWISE)]
		case "decide":
			return [branch("Yes"), branch("No")]
		case "approve":
			return [branch("Yes"), branch("No", false)]
		case "loop":
			return [branch(FOR_EACH, false)]
		// a filter's one path is the words it goes on by; the run ends there when they don't hold
		case "filter":
			return [branch("")]
		// each of an at-once step's branches is a chain of its own, none coming back
		case "parallel":
			return [branch(AT_ONCE, false), branch(AT_ONCE, false)]
		default:
			return []
	}
}

const BLANK_TRIGGER: FormTrigger = {
	kind: "manual",
	runOn: null,
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	on: "issue",
	project: "",
	when: "any",
	whenField: "",
	waited: formWaited(),
	table: "",
	conditions: [],
	any: [],
	date: BLANK_DATE,
	queue: BLANK_QUEUE,
}

/** A step read from the tree as the form holds it; none for a kind the form doesn't show. */
const formStep = (id: string, payload: Payload): Option.Option<FormStep> => {
	const blank = (kind: FormKind) => blankStep(id, kind)
	switch (payload.kind) {
		case "agent":
			return Option.some({
				...blank("agent"),
				prompt: payload.prompt,
				...(payload.bot === undefined ? {} : { bot: payload.bot }),
			})
		case "tool":
			return Option.some({
				...blank("tool"),
				connection: payload.connection ?? "",
				tool: payload.tool ?? "",
				input: JSON.stringify(payload.input, null, 2),
			})
		case "web":
			return Option.some({
				...blank("web"),
				method: payload.method,
				url: payload.url,
				headers: headerRows(payload.headers),
				body: payload.body ?? "",
				...(payload.retries === undefined ? {} : { retries: payload.retries }),
			})
		case "code":
			return Option.some({ ...blank("code"), script: payload.script, tools: payload.tools })
		case "act":
			return Option.some({
				...blank("act"),
				command: payload.command,
				input: JSON.stringify(payload.input, null, 2),
				...(payload.retries === undefined ? {} : { retries: payload.retries }),
			})
		case "wait":
			return Option.some({ ...blank("wait"), seconds: String(payload.seconds) })
		case "end":
			return Option.some({ ...blank("end"), result: payload.result ?? "" })
		case "if":
			return Option.some(blank(payload.filter === true ? "filter" : "if"))
		case "transform":
			return Option.some({ ...blank("transform"), template: payload.template })
		case "parallel":
			return Option.some(blank("parallel"))
		case "decide":
			return Option.some({ ...blank("decide"), question: payload.question })
		case "approve":
			return Option.some({ ...blank("approve"), message: payload.message })
		case "loop":
			return Option.some({
				...blank("loop"),
				items: payload.items,
				max: String(payload.max),
			})
		case "sub":
			return Option.some({ ...blank("sub"), automation: payload.automation })
		default:
			return Option.none()
	}
}

/**
 * A list of steps from the tree, each with its branches taken into the form's list of them; none
 * when a step is of a kind the form doesn't show.
 */
const formSteps = (
	list: ReadonlyArray<FlowStep>,
	into: Array<FormBranch>,
): ReadonlyArray<FormStep> | null => {
	const out: Array<FormStep> = []
	for (const each of list) {
		const shown = formStep(each.id, each.payload)
		if (Option.isNone(shown)) {
			return null
		}
		out.push(shown.value)
		// each branch is listed before the ones inside its steps; one owner's keep their order
		for (const branch of each.branches) {
			const at = into.length
			into.push({
				owner: each.id,
				label: branch.label,
				...(branch.test === undefined ? {} : { test: branch.test }),
				rejoins: branch.rejoins,
				steps: [],
			})
			const inside = formSteps(branch.steps, into)
			if (inside === null) {
				return null
			}
			const held = into[at]
			if (held !== undefined) {
				into[at] = { ...held, steps: inside }
			}
		}
	}
	return out
}

/**
 * A trigger's conditions as the builder holds them: the field, the operator, and what it is
 * compared with as one value (an "is one of" as its values, joined by commas; an "is empty" as none).
 */
export const formConditions = (
	trigger: Parameters<typeof conditionsOf>[0],
): ReadonlyArray<FormCondition> =>
	conditionsOf(trigger).map((condition): FormCondition => ({
		field: condition.field,
		op: operatorOf(condition),
		value: valueAsKept(condition),
	}))

const formTrigger = (trigger: Trigger): FormTrigger | null => {
	switch (trigger.kind) {
		case "manual":
			return { ...BLANK_TRIGGER, kind: "manual", runOn: trigger.on ?? null }
		case "webhook":
		case "email":
			return { ...BLANK_TRIGGER, kind: trigger.kind }
		case "schedule":
			return { ...BLANK_TRIGGER, kind: "schedule", cron: trigger.cron, timezone: trigger.timezone }
		case "event": {
			const conditions = formConditions(trigger)
			return {
				...BLANK_TRIGGER,
				kind: "event",
				on: trigger.on,
				project: trigger.project ?? "",
				when: trigger.when?.kind ?? "any",
				whenField:
					trigger.when?.kind === "happens"
						? trigger.when.event
						: trigger.when?.kind === "changed" && trigger.when.field !== undefined
							? trigger.when.field
							: "",
				waited: formWaited(trigger.when?.kind === "happens" ? trigger.when.after : undefined),
				...tableApart(trigger.on, conditions),
				any: formConditions({ conditions: trigger.any }),
			}
		}
		case "date": {
			const conditions = formConditions(trigger)
			return {
				...BLANK_TRIGGER,
				kind: "date",
				on: trigger.on,
				project: trigger.project ?? "",
				timezone: trigger.timezone ?? BLANK_TRIGGER.timezone,
				...tableApart(trigger.on, conditions),
				any: formConditions({ conditions: trigger.any }),
				date: formDate(trigger),
			}
		}
		case "queue": {
			const queue = formQueue(trigger)
			return queue === null ? null : { ...BLANK_TRIGGER, kind: "queue", queue }
		}
	}
}

/**
 * A definition as the form, or why the form can't hold it: it then is written as text. The form
 * holds the steps as a tree: a path of steps, some of which branch into paths of their own.
 */
export const formOf = (definition: Definition): { form: Form } | { why: string } => {
	const trigger = formTrigger(definition.trigger)
	if (trigger === null) {
		return {
			why: "It starts from a queue with a filter the builder has no field for, which is written as text.",
		}
	}
	const read = flowOf(definition)
	if ("why" in read) {
		return { why: read.why }
	}
	const branches: Array<FormBranch> = []
	const steps = formSteps(read.flow, branches)
	if (steps === null) {
		return {
			why: "It has a kind of step the builder doesn't show, so it is written as text.",
		}
	}
	return {
		form: {
			trigger,
			steps,
			// left out while there are none: a straight path is the form it always was
			...(branches.length === 0 ? {} : { branches }),
			bot: definition.bot,
			budget: (definition.budget / 100).toFixed(2),
			errorLimit: definition.errorLimit === undefined ? "" : String(definition.errorLimit),
			...tellsOf(definition.notify),
			...paceOf(definition),
		},
	}
}

/** What an "is more than" is compared with: a number where it is one, else the words as typed. */
const quantityOf = (value: typeof EventValue.Type): number | string => {
	const text = String(value ?? "").trim()
	return text !== "" && Number.isFinite(Number(text)) ? Number(text) : text
}

/** The values of an "is one of", as typed: split by commas, numbers where every one is a number. */
const valuesOf = (value: typeof EventValue.Type): ReadonlyArray<string | number> => {
	const each = String(value ?? "")
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part !== "")
	return each.every((part) => Number.isFinite(Number(part))) ? each.map(Number) : each
}

export const writeCondition = ({ field, op, value }: FormCondition): EventCondition => {
	switch (op) {
		case "is":
			return { field, is: value }
		case "isNot":
			return { field, isNot: value }
		case "has":
			return { field, has: String(value ?? "") }
		case "hasNot":
			return { field, hasNot: String(value ?? "") }
		case "contains":
			return { field, contains: String(value ?? "") }
		case "notContains":
			return { field, notContains: String(value ?? "") }
		case "startsWith":
			return { field, startsWith: String(value ?? "") }
		case "gt":
			return { field, gt: quantityOf(value) }
		case "gte":
			return { field, gte: quantityOf(value) }
		case "lt":
			return { field, lt: quantityOf(value) }
		case "lte":
			return { field, lte: quantityOf(value) }
		case "isEmpty":
			return { field, isEmpty: true }
		case "isNotEmpty":
			return { field, isNotEmpty: true }
		case "in":
			return { field, in: valuesOf(value) }
	}
}

const writeTrigger = (trigger: FormTrigger): Trigger | { readonly why: string } => {
	switch (trigger.kind) {
		case "manual":
			return trigger.runOn === null ? { kind: "manual" } : { kind: "manual", on: trigger.runOn }
		case "webhook":
		case "email":
			return { kind: trigger.kind }
		case "schedule":
			return { kind: "schedule", cron: trigger.cron.trim(), timezone: trigger.timezone.trim() }
		case "event": {
			const conditions = conditionsWithTable(trigger)
			return {
				kind: "event",
				on: trigger.on,
				...(trigger.project === "" ? {} : { project: trigger.project }),
				when: whenOf(trigger),
				...(conditions.length === 0 ? {} : { conditions: conditions.map(writeCondition) }),
				...(trigger.any.length === 0 ? {} : { any: trigger.any.map(writeCondition) }),
			}
		}
		case "queue":
			return writeQueue(trigger.queue)
		case "date": {
			const { field } = trigger.date
			const conditions = conditionsWithTable({ ...trigger, on: dateOn(trigger.on) })
			const timezone = trigger.timezone.trim()
			return {
				kind: "date",
				on: dateOn(trigger.on),
				field,
				// what isn't one is said before this is written: see `dateUnwritten`
				offset: offsetOf(trigger.date) ?? 0,
				// only a calendar day starts in a zone, and one left out is UTC
				...(isDayField(field) && timezone !== "UTC" ? { timezone } : {}),
				...(trigger.project === "" ? {} : { project: trigger.project }),
				...(conditions.length === 0 ? {} : { conditions: conditions.map(writeCondition) }),
				...(trigger.any.length === 0 ? {} : { any: trigger.any.map(writeCondition) }),
			}
		}
	}
}

/** Why a start isn't written yet: a condition with nothing picked would never hold, or always. */
const unpickedIn = (trigger: FormTrigger): string | undefined => {
	if (trigger.kind !== "event" && trigger.kind !== "date") {
		return undefined
	}
	for (const condition of [...trigger.conditions, ...trigger.any]) {
		const waits = waitsFor(trigger.on, condition)
		if (waits !== undefined) {
			return `What starts it asks about ${subjectWords(trigger.on, condition.field)} and compares it with nothing: ${waits}, or take the condition out.`
		}
	}
	return undefined
}

/** A thing typed that the definition can't take: where, and why. */
export interface Unwritten {
	readonly step: string | null
	readonly why: string
}

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/**
 * One step as a definition holds it, or what is still to fill in. `asIs` writes what is there, empty
 * or not: how a draft half done is turned to text.
 */
const writeStep = (step: FormStep, next: string | null, asIs: boolean): Step | Unwritten => {
	switch (step.kind) {
		case "agent":
			return {
				kind: "agent",
				prompt: step.prompt,
				...(step.bot === undefined || step.bot === "" ? {} : { bot: step.bot }),
				next,
			}
		case "tool": {
			const read = readJson(step.input === "" ? "{}" : step.input)
			if (Option.isNone(read)) {
				return { step: step.id, why: "Its input isn't JSON." }
			}
			const input = read.value
			return {
				kind: "tool",
				connection: step.connection === "" ? null : step.connection,
				tool: step.tool === "" ? null : step.tool,
				input,
				next,
			}
		}
		case "web": {
			const why = unwrittenHeaders(step.headers)
			if (why !== null) {
				return { step: step.id, why }
			}
			return {
				kind: "web",
				method: step.method,
				url: step.url.trim(),
				...withHeaders(step.headers),
				...(step.body === "" ? {} : { body: step.body }),
				...(step.retries === undefined ? {} : { retries: step.retries }),
				next,
			}
		}
		case "code":
			return { kind: "code", script: step.script, tools: step.tools, next }
		case "wait": {
			const seconds = Number(step.seconds.trim())
			return Number.isInteger(seconds) && seconds >= 1
				? { kind: "wait", seconds, next }
				: { step: step.id, why: "Say how long it waits, a whole number of seconds." }
		}
		case "end":
			return { kind: "end", ...(step.result === "" ? {} : { result: step.result }) }
		case "act": {
			const read = readJson(step.input === "" ? "{}" : step.input)
			if (Option.isNone(read)) {
				return { step: step.id, why: "Its input isn't JSON." }
			}
			const command = (step.command ?? "").trim()
			if (command === "" || actOf(command) === undefined) {
				return { step: step.id, why: "Pick what it does in Kira." }
			}
			const problem = asIs ? null : actProblem(command, read.value)
			return problem === null
				? {
						kind: "act",
						command,
						input: read.value,
						...(step.retries === undefined ? {} : { retries: step.retries }),
						next,
					}
				: { step: step.id, why: problem }
		}
		case "if":
			return { kind: "if", rules: [], otherwise: null }
		case "filter":
			return { kind: "if", filter: true, rules: [], otherwise: null }
		case "transform": {
			const template = (step.template ?? "").trim()
			return template === "" && !asIs
				? { step: step.id, why: "Say what it makes: text, or JSON." }
				: { kind: "transform", template, next }
		}
		case "parallel":
			return { kind: "parallel", branches: [], next }
		case "decide": {
			const question = (step.question ?? "").trim()
			return question === "" && !asIs
				? { step: step.id, why: "Say what it decides." }
				: { kind: "decide", question, paths: {} }
		}
		case "approve": {
			const message = (step.message ?? "").trim()
			return message === "" && !asIs
				? { step: step.id, why: "Say what the person is asked." }
				: { kind: "approve", message, yes: null, no: null }
		}
		case "loop": {
			const items = (step.items ?? "").trim()
			const max = Number((step.max ?? "").trim())
			if (items === "" && !asIs) {
				return { step: step.id, why: "Say which list it goes through." }
			}
			return Number.isInteger(max) && max >= 1 && max <= LOOP_MOST
				? { kind: "loop", items, max, each: "x", next }
				: { step: step.id, why: `Say the most items it takes, a whole number up to ${LOOP_MOST}.` }
		}
		case "sub": {
			const automation = (step.automation ?? "").trim()
			return automation === ""
				? { step: step.id, why: "Pick the automation it runs." }
				: { kind: "sub", automation, next }
		}
	}
}

const isUnwritten = (written: Step | Unwritten): written is Unwritten => "why" in written

/** The branches a step holds, in order. */
export const branchesOf = (form: Form, id: string): ReadonlyArray<FormBranch> =>
	(form.branches ?? []).filter((branch) => branch.owner === id)

/**
 * A list of the form's steps as the tree the definition is written from, or the first thing in it
 * a definition can't take. A step's paths must be the ones its kind has: an if's rules and its
 * otherwise, a decide's answers, an approval's two, a loop's one, the one a step may take on failure.
 */
const treeOf = (
	form: Form,
	list: ReadonlyArray<FormStep>,
	asIs: boolean,
): ReadonlyArray<FlowStep> | Unwritten => {
	const out: Array<FlowStep> = []
	for (const step of list) {
		const written = writeStep(step, null, asIs)
		if (isUnwritten(written)) {
			return written
		}
		const payload = payloadOf(written)
		const held = branchesOf(form, step.id)
		const refused = branchProblem(step, held)
		if (refused !== null) {
			return { step: step.id, why: refused }
		}
		const branches: Array<FlowBranch> = []
		for (const [at, branch] of held.entries()) {
			const inside = treeOf(form, branch.steps, asIs)
			if ("why" in inside) {
				return inside
			}
			branches.push({
				// an if's last path is its otherwise, whatever it was called
				label: step.kind === "if" && at === held.length - 1 ? OTHERWISE : branch.label.trim(),
				...(branch.test === undefined ? {} : { test: branch.test }),
				rejoins: branch.rejoins,
				steps: inside,
			})
		}
		out.push({ id: step.id, payload, branches })
	}
	return out
}

/** Why a step's paths aren't the ones its kind has, in words; none when they are. */
const branchProblem = (step: FormStep, held: ReadonlyArray<FormBranch>): string | null => {
	const unwritten = held.flatMap(({ test }) => (test === undefined ? [] : [unwrittenTest(test)]))
	return unwritten.find((why) => why !== null) ?? pathsProblem(step, held)
}

/** Why a step's paths aren't the ones its kind has, whatever each is taken on. */
const pathsProblem = (step: FormStep, held: ReadonlyArray<FormBranch>): string | null => {
	switch (step.kind) {
		case "if":
			return held.length < 2
				? "An if needs a path for when it holds, and its otherwise."
				: held.slice(0, -1).some((branch) => branch.label.trim() === "")
					? "Say when each path of the if is taken."
					: null
		case "decide": {
			const labels = held.map((branch) => branch.label.trim())
			return labels.length < 2
				? "A decision needs at least two answers."
				: labels.some((label) => label === "")
					? "Name each answer."
					: new Set(labels).size !== labels.length
						? "Two answers read the same."
						: null
		}
		case "filter":
			return held.length === 1 && (held.at(0)?.label.trim() ?? "") !== ""
				? null
				: "Say what a run must be like to go on."
		case "parallel":
			return held.length >= 2 && held.length <= BRANCHES_MOST
				? held.every((branch) => branch.steps.length > 0)
					? null
					: "Each at-once branch needs a step to do."
				: `An at-once step has two to ${BRANCHES_MOST} branches.`
		case "approve":
			return held.length === 2 ? null : "An approval has a Yes path and a No path."
		case "loop":
			return held.length === 1 && (held.at(0)?.steps.length ?? 0) > 0
				? null
				: "A loop needs a step to do for each item."
		case "tool":
		case "web":
		case "code":
		case "act":
			return held.length <= 1 ? null : "A step has one path for when it fails."
		default:
			return held.length === 0 ? null : "A step of this kind has no paths of its own."
	}
}

const decodeDefinition = Schema.decodeUnknownOption(DefinitionSchema)

/**
 * The definition a form says, or the first thing in it the definition can't take. Its steps run in
 * the order shown, each going on to the next; an end step ends it wherever it is.
 */
export const definitionOf = (
	form: Form,
	/** written with what is still to fill in left empty, where a definition can hold that */
	asIs = false,
): { definition: Definition } | Unwritten => {
	if (form.steps.length === 0) {
		return { step: null, why: "Add a step: an automation does at least one thing." }
	}
	const budget = Number(form.budget.trim().replace(/^\$/u, ""))
	if (form.budget.trim() === "" || !Number.isFinite(budget) || budget < 0) {
		return { step: null, why: "Say the most a run may spend, in dollars." }
	}
	const errorLimit = form.errorLimit.trim() === "" ? undefined : Number(form.errorLimit.trim())
	if (
		errorLimit !== undefined &&
		!(Number.isInteger(errorLimit) && errorLimit >= 1 && errorLimit <= 20)
	) {
		return {
			step: null,
			why: "Turning it off after failed runs takes a whole number from 1 to 20.",
		}
	}
	const paced = paceWritten(form)
	if ("why" in paced) {
		return { step: null, why: paced.why }
	}
	// a draft with no bot yet is written all the same: the saved version says "Pick who it runs as"
	// and cannot be turned on until a bot is picked
	const undated = form.trigger.kind === "date" ? dateUnwritten(form.trigger.date) : null
	if (undated !== null) {
		return { step: null, why: undated }
	}
	if (isWaiting(form.trigger) && waitedMinutes(form.trigger.waited) === undefined) {
		return { step: null, why: WAITED_WRONG }
	}
	const unasked = asIs ? undefined : unpickedIn(form.trigger)
	if (unasked !== undefined) {
		return { step: null, why: unasked }
	}
	const trigger = writeTrigger(form.trigger)
	if ("why" in trigger) {
		return { step: null, why: trigger.why }
	}
	const tree = treeOf(form, form.steps, asIs)
	if ("why" in tree) {
		return tree
	}
	const written = stepsOf(tree)
	if ("why" in written) {
		return written
	}
	const definition = decodeDefinition({
		trigger,
		start: written.start,
		steps: written.steps,
		bot: form.bot,
		budget: Math.round(budget * 100),
		...(errorLimit === undefined ? {} : { errorLimit }),
		...notifyOf(form),
		...paced.pace,
	})
	return Option.isSome(definition)
		? { definition: definition.value }
		: {
				step: null,
				why: "Something here is too long, or a step's name isn't one a definition takes.",
			}
}

/** What a new step of each kind is named, by what it does: a bot step is "Ask a bot". */
const NAMED = {
	agent: "ask_a_bot",
	tool: "tool",
	web: "web",
	code: "code",
	wait: "wait",
	end: "end",
	act: "act",
	if: "if",
	decide: "decide",
	approve: "approve",
	loop: "loop",
	sub: "run_automation",
	transform: "format",
	filter: "filter",
	parallel: "at_once",
} as const satisfies Record<FormKind, string>

/** What a new bot step was named before it was named for what it does; drafts saved then keep it. */
const BOT_NAMED_BEFORE = "bot"

/**
 * Whether a step's id is only what its kind names a new step, "ask_a_bot" or "web_2": it was never
 * given a name of its own.
 */
export const unnamed = (id: string, kind: string): boolean => {
	const form = FORM_KINDS.find((each) => each === kind)
	const named =
		form === undefined
			? null
			: form === "agent"
				? `(${NAMED[form]}|${BOT_NAMED_BEFORE})`
				: NAMED[form]
	return named !== null && new RegExp(`^${named}(_\\d+)?$`, "u").test(id)
}

/** A name for a new step of a kind that no step has yet: "web", then "web_2". */
export const freshId = (steps: ReadonlyArray<FormStep>, kind: FormKind): string => {
	const named = NAMED[kind]
	const taken = new Set(steps.map((step) => step.id))
	if (!taken.has(named)) {
		return named
	}
	let n = 2
	while (taken.has(`${named}_${n}`)) {
		n += 1
	}
	return `${named}_${n}`
}

/** The loops and at-once steps a step stands in: what they give is there only once they are over. */
const stillGoing = (form: Form, within: Within | undefined): ReadonlySet<string> => {
	const around = within === undefined ? undefined : locate(form, within.owner)
	const owner = around === undefined ? undefined : stepsIn(form, around.within)[around.index]
	return owner === undefined
		? new Set()
		: new Set([
				...stillGoing(form, around?.within),
				...(owner.kind === "loop" || owner.kind === "parallel" ? [owner.id] : []),
			])
}

/** What a step in a loop can take of the item it is at; nothing outside one. */
export const itemFields = (
	form: Form,
	within?: Within,
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	const around = within === undefined ? undefined : locate(form, within.owner)
	const owner = around === undefined ? undefined : stepsIn(form, around.within)[around.index]
	return owner === undefined
		? []
		: owner.kind === "loop"
			? [
					{ text: "{{trigger.item}}", words: "The item" },
					{ text: "{{trigger.index}}", words: "Its place in the list, from 0" },
				]
			: itemFields(form, around?.within)
}

/**
 * What a step can take from the steps before it on its path, by number and name: what each gave.
 * Every one before has run by then, so any of them, not only the one just before.
 */
export const stepsBefore = (
	form: Form,
	at: number,
	within?: Within,
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	const going = stillGoing(form, within)
	const numbers = stepNumbers(form)
	return stepsRunBefore(form, within, at).flatMap((step) =>
		going.has(step.id)
			? []
			: [
					{
						text: `{{nodes.${step.id}.output}}`,
						words: `Step ${numbers.get(step.id) ?? 0}, ${nameWords(step.id)}`,
					},
				],
	)
}

/** The fields of what the steps before gave back in the last test, as each is filled in from. */
export const stepFieldsBefore = (
	form: Form,
	at: number,
	within?: Within,
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	const going = stillGoing(form, within)
	const numbers = stepNumbers(form)
	return stepsRunBefore(form, within, at).flatMap((step) =>
		going.has(step.id)
			? []
			: outputFields(
					step.id,
					`Step ${numbers.get(step.id) ?? 0}, ${nameWords(step.id)}`,
					form.outputs?.[step.id],
				),
	)
}
export const WHAT_STARTED_IT = "{{trigger.body}}"

const STEP_FIELDS = [
	"kind",
	"prompt",
	"method",
	"url",
	"body",
	"script",
	"connection",
	"tool",
	"input",
	"seconds",
	"result",
	"command",
	"question",
	"message",
	"items",
	"max",
	"automation",
	"bot",
	"template",
] as const
const TRIGGER_FIELDS = [
	"kind",
	"runOn",
	"cron",
	"timezone",
	"on",
	"app",
	"event",
	"project",
	"channel",
	"mentions",
	"table",
	"whenField",
] as const
const CONDITION_FIELDS = ["field", "op", "value"] as const
const PLAIN_FIELDS = [
	"bot",
	"budget",
	"errorLimit",
	"tells",
	"tellsIn",
	"atOnce",
	"queueMost",
	"whenBusy",
	"sample",
] as const

/** One change a person makes to the form. */
export const FormEdit = Schema.Union([
	Schema.TaggedStruct("SetTrigger", {
		field: Schema.Literals(TRIGGER_FIELDS),
		value: Schema.String,
		/** with a turn to a schedule: the person's own time zone, for one that names none of theirs yet */
		zone: Schema.optional(Schema.String),
	}),
	/**
	 * What starts it, picked from one list of everything that can: a kind of start, or an event of an
	 * app (see `startsPicked`). The same as setting the kind, then the app, then the event.
	 */
	Schema.TaggedStruct("PickStarts", {
		value: Schema.String,
		zone: Schema.optional(Schema.String),
	}),
	/** how long a bot's ask goes unanswered before it starts */
	Schema.TaggedStruct("SetWaited", { waited: FormWaited }),
	/** the date it waits for: which one, how long from it, on which side, at what time */
	Schema.TaggedStruct("SetDate", {
		field: Schema.Literals(["field", "amount", "unit", "side", "time"]),
		value: Schema.String,
	}),
	/** the queue it works: its records and their filters */
	Schema.TaggedStruct("SetQueue", { edit: QueueEdit }),
	// `group: "any"` is the "Any of these" group; left out, the conditions that must all hold
	Schema.TaggedStruct("AddCondition", { group: Schema.optional(Schema.Literal("any")) }),
	Schema.TaggedStruct("SetCondition", {
		group: Schema.optional(Schema.Literal("any")),
		index: Schema.Int,
		field: Schema.Literals(CONDITION_FIELDS),
		value: Schema.String,
		/** the kind of column the field is, for one of a table's */
		column: Schema.optional(FieldKind),
	}),
	Schema.TaggedStruct("RemoveCondition", {
		group: Schema.optional(Schema.Literal("any")),
		index: Schema.Int,
	}),
	/** at a place on the path, before the step there; left out, at its end, before an end step */
	Schema.TaggedStruct("AddStep", {
		kind: Schema.Literals(FORM_KINDS),
		at: Schema.optional(Schema.Int),
		/** the list it goes in: one of a step's branches; left out, the path */
		within: Schema.optional(Within),
		/** for a step that does something in Kira: the command it runs */
		command: Schema.optional(Schema.String),
	}),
	/** one field of what a step does in Kira, as a person typed it; typed nothing, it is left out */
	Schema.TaggedStruct("SetActField", {
		index: Schema.Int,
		within: Schema.optional(Within),
		name: Schema.String,
		value: Schema.String,
		/** where the caret goes in the whole text, when a key or a chip moved it */
		caret: Schema.optional(Schema.Int),
	}),
	/** a step's name, as a person writes it; what later steps take from it follows */
	Schema.TaggedStruct("RenameStep", {
		index: Schema.Int,
		within: Schema.optional(Within),
		name: Schema.String,
	}),
	Schema.TaggedStruct("SetStep", {
		index: Schema.Int,
		within: Schema.optional(Within),
		field: Schema.Literals(STEP_FIELDS),
		value: Schema.String,
		/** where the caret goes in the whole text, when a key or a chip moved it */
		caret: Schema.optional(Schema.Int),
	}),
	/** text put at the end of a step's field: what fills it in from the run */
	Schema.TaggedStruct("AppendToStep", {
		index: Schema.Int,
		within: Schema.optional(Within),
		field: Schema.Literals([
			"prompt",
			"url",
			"body",
			"script",
			"result",
			"input",
			"question",
			"message",
			"items",
			"template",
		]),
		text: Schema.String,
	}),
	/** a web step's headers: one added, changed or taken away */
	Schema.TaggedStruct("SetHeaders", {
		index: Schema.Int,
		within: Schema.optional(Within),
		edit: HeadersEdit,
	}),
	/** a GET request's tries after the first, when it fails: none, one more or two more */
	Schema.TaggedStruct("SetRetries", {
		index: Schema.Int,
		within: Schema.optional(Within),
		times: Schema.Literals([0, 1, 2]),
	}),
	Schema.TaggedStruct("MoveStep", {
		index: Schema.Int,
		within: Schema.optional(Within),
		by: Schema.Literals([-1, 1]),
	}),
	/** a step dragged to stand before another of its list, or last (null) */
	Schema.TaggedStruct("MoveStepBefore", {
		step: Schema.String,
		before: Schema.NullOr(Schema.String),
		/** the list it was dropped on, from `zoneOf`: a step moves only within its own */
		zone: Schema.String,
	}),
	/** the last move put back */
	Schema.TaggedStruct("UndoMove", {}),
	Schema.TaggedStruct("RemoveStep", { index: Schema.Int, within: Schema.optional(Within) }),
	/** another path for a step: an if's rule, a decide's answer, or what a step does if it fails */
	Schema.TaggedStruct("AddBranch", { owner: Schema.String }),
	/** a branch's words: an if's rule or a decide's answer */
	Schema.TaggedStruct("SetBranch", {
		owner: Schema.String,
		branch: Schema.Int,
		label: Schema.String,
	}),
	/** whether a branch goes on after its step or ends the run there */
	Schema.TaggedStruct("SetBranchRejoins", {
		owner: Schema.String,
		branch: Schema.Int,
		rejoins: Schema.Boolean,
	}),
	Schema.TaggedStruct("RemoveBranch", { owner: Schema.String, branch: Schema.Int }),
	/** an if's rule as a comparison, its words then said from it; none turns it back to words */
	Schema.TaggedStruct("SetBranchTest", {
		owner: Schema.String,
		branch: Schema.Int,
		test: Schema.NullOr(RuleTest),
	}),
	/** the caret moved in a text field, named by its step and field */
	/** how long a wait waits, said as a number of a unit and kept in seconds */
	Schema.TaggedStruct("SetWait", {
		index: Schema.Int,
		within: Schema.optional(Within),
		amount: Schema.String,
		unit: WaitUnit,
	}),
	/** the caret steps over a chip into another text run of a field, named by its key */
	Schema.TaggedStruct("SteppedCaret", { field: Schema.String, run: Schema.Int, at: Schema.Int }),
	/** what the steps gave back in a test, as JSON text by step id */
	Schema.TaggedStruct("SetOutputs", { outputs: Schema.Record(Schema.String, Schema.String) }),
	Schema.TaggedStruct("MovedCaret", { field: Schema.String, at: Schema.Int }),
	Schema.TaggedStruct("Set", { field: Schema.Literals(PLAIN_FIELDS), value: Schema.String }),
])
export type FormEdit = typeof FormEdit.Type

const oneOf = <A extends string>(all: ReadonlyArray<A>, value: string): A | undefined =>
	all.find((each) => each === value)

/** A trigger with one of its two lists of conditions changed: the ones that all hold, or the any-of group. */
const inGroup = (
	trigger: FormTrigger,
	group: "any" | undefined,
	change: (list: ReadonlyArray<FormCondition>) => ReadonlyArray<FormCondition>,
): FormTrigger =>
	group === "any"
		? { ...trigger, any: change(trigger.any) }
		: { ...trigger, conditions: change(trigger.conditions) }

const replaced = <A>(list: ReadonlyArray<A>, index: number, change: (each: A) => A) =>
	list.map((each, at) => (at === index ? change(each) : each))

const setStep = (step: FormStep, field: (typeof STEP_FIELDS)[number], value: string): FormStep => {
	switch (field) {
		// another command keeps the fields it shares with the one before
		case "command":
			return {
				...step,
				command: value,
				input: inputForCommand(step.input, value),
			}
		case "kind": {
			const kind = oneOf(FORM_KINDS, value)
			return kind === undefined ? step : { ...step, kind }
		}
		case "method": {
			const method = oneOf(METHODS, value)
			if (method === undefined || method === "GET") {
				return method === undefined ? step : { ...step, method }
			}
			// only a GET is tried again: another method lets its retries go with it
			const { retries: _retries, ...once } = step
			return { ...once, method }
		}
		default:
			return { ...step, [field]: value }
	}
}

// a schedule first picked runs on its person's clock. SEEN: it started on UTC, so "every weekday
// at 9:00" was not their 9:00, and nothing on a first look said so
const triggerSet = (
	trigger: FormTrigger,
	field: (typeof TRIGGER_FIELDS)[number],
	value: string,
	zone: string | undefined,
): FormTrigger => {
	const next = setTrigger(trigger, field, value)
	const theirs =
		field === "kind" &&
		(value === "schedule" || value === "date") &&
		trigger.kind !== value &&
		zone !== undefined &&
		next.timezone === BLANK_TRIGGER.timezone
	return theirs ? { ...next, timezone: zone } : next
}

const setTrigger = (
	trigger: FormTrigger,
	field: (typeof TRIGGER_FIELDS)[number],
	value: string,
): FormTrigger => {
	switch (field) {
		case "kind": {
			const kind = oneOf(TRIGGER_KINDS, value)
			if (kind !== "date") {
				return kind === undefined ? trigger : { ...trigger, kind }
			}
			// only some types of record hold a date: on another, it starts on an issue's
			const on = dateOn(trigger.on)
			return {
				...trigger,
				kind,
				on,
				table: on === trigger.on ? trigger.table : "",
				conditions: on === trigger.on ? trigger.conditions : [],
				date: dateFor(trigger.date, on),
			}
		}
		case "on": {
			const on = oneOf(EventOn.literals, value)
			// a start by a date: its type of record, as a condition names a field of the type it was on
			return on === undefined || on === trigger.on
				? trigger
				: {
						...trigger,
						on,
						table: "",
						conditions: [],
						any: [],
						date: dateFor(trigger.date, dateOn(on)),
					}
		}
		case "runOn":
			return { ...trigger, runOn: oneOf(RunOn.literals, value) ?? null }
		case "app":
			return pickApp(trigger, value)
		case "event":
			return pickEvent(trigger, value)
		case "channel":
		case "mentions":
			return pickInChat(trigger, field, value)
		case "table":
			return pickTable(trigger, value)
		default:
			return { ...trigger, [field]: value }
	}
}

const setDate = (
	date: FormDate,
	field: Extract<FormEdit, { readonly _tag: "SetDate" }>["field"],
	value: string,
): FormDate => {
	switch (field) {
		case "field": {
			const picked = FormDate.fields.field.literals.find((each) => each === value)
			return picked === undefined ? date : { ...date, field: picked }
		}
		case "unit":
			return { ...date, unit: oneOf(DATE_UNITS, value) ?? date.unit }
		case "side":
			return { ...date, side: oneOf(DATE_SIDES, value) ?? date.side }
		case "amount":
		case "time":
			return { ...date, [field]: value }
	}
}

/** The form after one change. A change that names nothing there leaves it as it was. */
/**
 * The step whose settings are open, once an edit is made: it stays open through a rename, a move
 * and a step added before it, and closes when the edit took it away.
 */
export const stepAfter = (
	edit: FormEdit,
	before: Form,
	after: Form,
	open: string | null,
): string | null => {
	if (open === null) {
		return null
	}
	if (edit._tag === "RenameStep" && stepsIn(before, edit.within)[edit.index]?.id === open) {
		// a rename gives the step a new id: the step open is the one now where it was
		return stepsIn(after, edit.within)[edit.index]?.id ?? null
	}
	return allSteps(after).some((step) => step.id === open) ? open : null
}

/** The kinds a step may fail in: each may hold a path for when it does. */
const FAILS: ReadonlySet<FormKind> = new Set(["tool", "web", "code", "act"])

/**
 * A step of another kind holds the paths of that kind: those it held are taken away, with what was
 * in them, and the new kind's own are added. A step that may fail before and after keeps its path.
 */
const rebranched = (form: Form, id: string, from: FormKind, to: FormKind): Form => {
	if (FAILS.has(from) && FAILS.has(to)) {
		return form
	}
	const held = branchesHeld(form, id)
	const cleared = held.reduceRight((each, _, at) => withoutBranch(each, id, at), form)
	const paths = blankBranches(id, to)
	return paths.length === 0
		? cleared
		: { ...cleared, branches: [...(cleared.branches ?? []), ...paths] }
}

const newBranch = (owner: string, label: string, rejoins: boolean): FormBranch => ({
	owner,
	label,
	rejoins,
	steps: [],
})

/** The form with one branch of a step changed. */
const withBranchEdit = (
	form: Form,
	owner: string,
	place: number,
	change: (branch: FormBranch) => FormBranch,
): Form => {
	const at = (form.branches ?? [])
		.map((branch, index) => ({ branch, index }))
		.filter(({ branch }) => branch.owner === owner)
		.at(place)?.index
	return at === undefined
		? form
		: {
				...form,
				branches: (form.branches ?? []).map((branch, index) =>
					index === at ? change(branch) : branch,
				),
			}
}

/** The form with a step under a new id: what takes from it, and the paths it holds, follow. */
const renamedEverywhere = (form: Form, from: string, to: string): Form => {
	const named = (step: FormStep) =>
		withRefsTo(step.id === from ? { ...step, id: to } : step, from, to)
	return {
		...form,
		steps: form.steps.map(named),
		...(form.branches === undefined
			? {}
			: {
					branches: form.branches.map((branch) => ({
						...branch,
						owner: branch.owner === from ? to : branch.owner,
						steps: branch.steps.map(named),
					})),
				}),
	}
}

/** The key a text field's caret is kept by: its step and its field. */
export const caretKey = (step: string, field: string): string => `${step}:${field}`

/** An edit that moved the caret with it, as the field and place it moved to. */
export const caretOf = (
	form: Form,
	edit: FormEdit,
): { readonly step: string; readonly field: string; readonly caret: number } | undefined => {
	if ((edit._tag !== "SetStep" && edit._tag !== "SetActField") || edit.caret === undefined) {
		return undefined
	}
	const step = stepsIn(form, edit.within).at(edit.index)
	return step === undefined
		? undefined
		: {
				step: step.id,
				field: edit._tag === "SetStep" ? edit.field : edit.name,
				caret: edit.caret,
			}
}

/** The name of a list of steps, as a drag says where it dropped: the path, or a branch of a step. */
export const zoneOf = (within: Within | undefined): string =>
	within === undefined ? "path" : `${within.owner}:${within.branch}`

/**
 * A step put before another of its own list, or last; an end stays last, and nothing else changes. A
 * zone says which list it was dropped on: any other than its own leaves it where it was.
 */
const movedBefore = (
	form: Form,
	id: string,
	before: string | null,
	zone: string | undefined,
): Form => {
	const found = locate(form, id)
	if (found === undefined || (zone !== undefined && zone !== zoneOf(found.within))) {
		return form
	}
	const list = stepsIn(form, found.within)
	const moving = list[found.index]
	if (moving === undefined || moving.kind === "end") {
		return form
	}
	const rest = list.filter((step) => step.id !== id)
	const target = before === null ? rest.length : rest.findIndex((step) => step.id === before)
	if (target < 0) {
		return form
	}
	const place = rest.at(-1)?.kind === "end" && target === rest.length ? rest.length - 1 : target
	const next = [...rest.slice(0, place), moving, ...rest.slice(place)]
	return next.every((step, at) => step.id === list[at]?.id)
		? form
		: withSteps(form, found.within, next)
}

/** The step a move would put back before: the one after it in its list now; null when it is last. */
const standsBefore = (
	form: Form,
	id: string,
): { readonly step: string; readonly before: string | null } | undefined => {
	const found = locate(form, id)
	return found === undefined
		? undefined
		: { step: id, before: stepsIn(form, found.within)[found.index + 1]?.id ?? null }
}

/** The step an edit moves, if it moves one. */
const movesStep = (form: Form, edit: FormEdit): string | undefined => {
	if (edit._tag === "MoveStepBefore") {
		return edit.step
	}
	return edit._tag === "MoveStep" ? stepsIn(form, edit.within)[edit.index]?.id : undefined
}

export const edited = (form: Form, edit: FormEdit): Form => {
	const moved = caretOf(form, edit)
	const made = applied(form, edit)
	const placed =
		moved === undefined
			? made
			: { ...made, caret: { field: caretKey(moved.step, moved.field), at: moved.caret } }
	// a move keeps where the step stood, to put it back; any other edit, but a caret's, lets it go
	const moving = movesStep(form, edit)
	const stood = moving === undefined ? undefined : standsBefore(form, moving)
	if (stood !== undefined) {
		return placed === form ? form : { ...placed, moved: stood }
	}
	if (edit._tag === "MovedCaret" || edit._tag === "SteppedCaret" || form.moved === undefined) {
		return placed
	}
	const { moved: _put, ...rest } = placed
	return rest
}

const applied = (form: Form, edit: FormEdit): Form => {
	switch (edit._tag) {
		case "SetTrigger":
			return {
				...form,
				trigger: triggerSet(form.trigger, edit.field, edit.value, edit.zone),
			}
		case "PickStarts": {
			const picked = startsPicked(edit.value)
			if (picked === undefined) {
				return form
			}
			return {
				...form,
				trigger:
					picked._tag === "Kind"
						? triggerSet(form.trigger, "kind", picked.kind, edit.zone)
						: pickEvent(
								pickApp(triggerSet(form.trigger, "kind", "event", edit.zone), picked.app),
								picked.event,
							),
			}
		}
		case "SetDate":
			return {
				...form,
				trigger: { ...form.trigger, date: setDate(form.trigger.date, edit.field, edit.value) },
			}
		case "SetQueue":
			return {
				...form,
				trigger: { ...form.trigger, queue: editedQueue(form.trigger.queue, edit.edit) },
			}
		case "AddCondition":
			return {
				...form,
				trigger: inGroup(form.trigger, edit.group, (list) => [
					...list,
					newCondition(form.trigger.on),
				]),
			}
		case "SetCondition":
			return {
				...form,
				trigger: inGroup(form.trigger, edit.group, (list) =>
					replaced(list, edit.index, (condition) =>
						conditionWith(form.trigger.on, condition, edit.field, edit.value, edit.column),
					),
				),
			}
		case "RemoveCondition":
			return {
				...form,
				trigger: inGroup(form.trigger, edit.group, (list) =>
					list.filter((_, at) => at !== edit.index),
				),
			}
		case "AddStep": {
			const list = stepsIn(form, edit.within)
			// a step added after an end goes before it: an end ends the run
			const last = list.at(-1)
			const made = blankStep(freshId(allSteps(form), edit.kind), edit.kind)
			// an action in Kira is named for what it does: "create_issue"
			const action = edit.command === undefined ? undefined : catalogAction(edit.command)
			const step =
				edit.kind === "act" && action !== undefined
					? {
							...made,
							id: idFrom(action.name, allSteps(form), "act"),
							command: action.command,
						}
					: made
			const at =
				edit.at !== undefined
					? Math.max(0, Math.min(edit.at, list.length))
					: last?.kind === "end" && edit.kind !== "end"
						? list.length - 1
						: list.length
			const added = withSteps(form, edit.within, [...list.slice(0, at), step, ...list.slice(at)])
			const paths = blankBranches(step.id, edit.kind)
			return paths.length === 0
				? added
				: { ...added, branches: [...(added.branches ?? []), ...paths] }
		}
		case "RenameStep": {
			const step = stepsIn(form, edit.within)[edit.index]
			if (step === undefined) {
				return form
			}
			const id = idFrom(
				edit.name,
				allSteps(form).filter((each) => each.id !== step.id),
				step.kind,
			)
			return id === step.id ? form : renamedEverywhere(form, step.id, id)
		}
		case "SetStep": {
			const list = stepsIn(form, edit.within)
			const steps = replaced(list, edit.index, (step) => setStep(step, edit.field, edit.value))
			const was = list[edit.index]
			const now = steps[edit.index]
			const changed = withSteps(form, edit.within, steps)
			const set =
				was === undefined || now === undefined || was.kind === now.kind
					? changed
					: rebranched(changed, was.id, was.kind, now.kind)
			// a step never named, named only for what it did, is named for what it does now, as a new
			// step of its kind would be ("web", then "web_2"); what took from it follows. SEEN: a bot step
			// made a web request said "Web request · Ask a bot", and its failure "Failed at Ask a bot"
			if (
				was === undefined ||
				now === undefined ||
				now.kind === was.kind ||
				!unnamed(was.id, was.kind)
			) {
				return set
			}
			return renamedEverywhere(
				set,
				was.id,
				freshId(
					allSteps(set).filter((each) => each.id !== was.id),
					now.kind,
				),
			)
		}
		case "SetActField":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => {
					const field = actFieldsOf(step.command ?? "").find((each) => each.name === edit.name)
					const input =
						field === undefined ? undefined : withFieldText(step.input, field, edit.value)
					return input === undefined ? step : { ...step, input }
				}),
			)
		case "AppendToStep":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => {
					const held = step[edit.field] ?? ""
					return {
						...step,
						[edit.field]: `${held}${held === "" || held.endsWith(" ") ? "" : " "}${edit.text}`,
					}
				}),
			)
		case "SetHeaders":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => ({
					...step,
					headers: editedHeaders(step.headers, edit.edit),
				})),
			)
		case "SetRetries":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, ({ retries, ...step }) =>
					edit.times === 0
						? step
						: {
								...step,
								retries: { times: edit.times, backoffSeconds: retries?.backoffSeconds ?? 5 },
							},
				),
			)
		case "MoveStep": {
			const list = stepsIn(form, edit.within)
			const to = edit.index + edit.by
			const from = list[edit.index]
			const other = list[to]
			if (from === undefined || other === undefined) {
				return form
			}
			return withSteps(
				form,
				edit.within,
				list.map((step, at) => (at === edit.index ? other : at === to ? from : step)),
			)
		}
		case "MoveStepBefore":
			return movedBefore(form, edit.step, edit.before, edit.zone)
		case "UndoMove":
			return form.moved === undefined
				? form
				: movedBefore(form, form.moved.step, form.moved.before, undefined)
		case "RemoveStep":
			return withoutStep(form, edit.within, edit.index)
		case "AddBranch": {
			const owner = allSteps(form).find((step) => step.id === edit.owner)
			const held = branchesHeld(form, edit.owner)
			switch (owner?.kind) {
				case "if":
					return withBranch(form, edit.owner, newBranch(edit.owner, "", true), true)
				case "decide":
					return withBranch(
						form,
						edit.owner,
						newBranch(edit.owner, `Answer ${held.length + 1}`, true),
						false,
					)
				case "parallel":
					return held.length >= BRANCHES_MOST
						? form
						: withBranch(form, edit.owner, newBranch(edit.owner, AT_ONCE, false), false)
				case "tool":
				case "web":
				case "code":
				case "act":
					return held.length === 0
						? withBranch(form, edit.owner, newBranch(edit.owner, FAILED, false), false)
						: form
				default:
					return form
			}
		}
		case "SetBranch":
			// words typed over a comparison are the rule now: it no longer says them
			return withBranchEdit(form, edit.owner, edit.branch, ({ test: _test, ...branch }) => ({
				...branch,
				label: edit.label,
			}))
		case "SetBranchTest":
			return withBranchEdit(form, edit.owner, edit.branch, ({ test: _test, ...branch }) =>
				edit.test === null ? branch : { ...branch, test: edit.test, label: testWords(edit.test) },
			)
		case "SetBranchRejoins":
			return withPathAfter(form, { owner: edit.owner, branch: edit.branch }, edit.rejoins)
		case "RemoveBranch": {
			const owner = allSteps(form).find((step) => step.id === edit.owner)
			const held = branchesHeld(form, edit.owner)
			const least =
				owner?.kind === "if" || owner?.kind === "decide" || owner?.kind === "parallel" ? 2 : 0
			// an if keeps its otherwise: the last path is never taken away
			const keepsLast = owner?.kind === "if" && edit.branch === held.length - 1
			return held.length <= least ||
				keepsLast ||
				owner?.kind === "approve" ||
				owner?.kind === "filter" ||
				owner?.kind === "loop"
				? form
				: withoutBranch(form, edit.owner, edit.branch)
		}
		case "SetWaited":
			return { ...form, trigger: { ...form.trigger, waited: edit.waited } }
		case "SetWait":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => ({
					...step,
					seconds: waitSeconds(edit.amount, edit.unit),
					unit: edit.unit,
				})),
			)
		case "SteppedCaret":
			return form
		case "SetOutputs":
			return { ...form, outputs: edit.outputs }
		case "MovedCaret":
			return { ...form, caret: { field: edit.field, at: edit.at } }
		case "Set":
			return { ...form, [edit.field]: edit.value }
	}
}

/** A new automation's first draft, written out for a person to change. */
export const STARTER = (bot: string): Definition => ({
	trigger: { kind: "manual" },
	start: "ask_a_bot",
	steps: { ask_a_bot: { kind: "agent", prompt: "Say what this automation does.", next: null } },
	bot,
	budget: 100,
})

/** A definition written as text, read. */
export const readDefinition = Schema.decodeUnknownOption(Schema.fromJsonString(DefinitionSchema))

export const NOT_A_DEFINITION =
	"That isn't a definition this can save: it needs a trigger, a start, its steps, a bot and a budget, written as JSON."

/** What the builder can't write, and at which step, by the name its card shows. */
export const unwrittenWords = (unwritten: { readonly step: string | null; readonly why: string }) =>
	unwritten.step === null ? unwritten.why : `${nameWords(unwritten.step)}: ${unwritten.why}`

/** A step's name as a person reads it: "draft_reply" is "Draft reply". */
export const nameWords = (id: string): string => {
	const words = id.replaceAll("_", " ")
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A step's id from the name a person writes, kept to what a definition takes, and not another
 * step's: "Draft reply" is draft_reply. A space typed at the end stays, so the next word can follow.
 */
export const idFrom = (name: string, others: ReadonlyArray<FormStep>, kind: FormKind): string => {
	const written = name
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/gu, "_")
		.replace(/^[^a-z]+/u, "")
		.slice(0, 36)
	const id = written === "" ? NAMED[kind] : written
	const taken = new Set(others.map((each) => each.id))
	if (!taken.has(id)) {
		return id
	}
	let n = 2
	while (taken.has(`${id}_${n}`)) {
		n += 1
	}
	return `${id}_${n}`
}

const TEXT_FIELDS = ["prompt", "url", "body", "script", "input", "result"] as const

const refTo = (id: string) => new RegExp(`(\\{\\{\\s*nodes\\.)${id}(\\.|\\s*\\}\\})`, "gu")

/** A step with what it takes from one step taken from that step under its new id. */
const withRefsTo = (step: FormStep, from: string, to: string): FormStep => ({
	...step,
	...Object.fromEntries(
		TEXT_FIELDS.map((field) => [field, step[field].replaceAll(refTo(from), `$1${to}$2`)]),
	),
	headers: step.headers.map((row) => ({
		...row,
		value: row.value.replaceAll(refTo(from), `$1${to}$2`),
	})),
})

/** The steps that take what a step gives: renaming it changes what they say too. */
export const usersOf = (form: Form, id: string): ReadonlyArray<FormStep> =>
	allSteps(form).filter(
		(step) =>
			step.id !== id &&
			(TEXT_FIELDS.some((field) => refTo(id).test(step[field])) ||
				step.headers.some((row) => refTo(id).test(row.value))),
	)

/** What a step can take from the record its run is given, field by field. */
const recordFields = (on: EventOn) =>
	[
		...(EVENT_BESIDES[on] ?? []),
		...[...(EVENT_FIELDS.get(on) ?? [])].filter(
			// a row's table is taken by its name ("table", beside), and its cells by their columns
			(field) => field !== "id" && !(on === "row" && (field === "table_id" || field === "cells")),
		),
		"link",
	].map((field) => ({
		text: `{{trigger.body.${field}}}`,
		words: `Its ${startedWords(on, field)}`,
	}))

/** The type of record a draft's run is given, when it is given one: whose fields its steps take. */
export const recordOf = (trigger: FormTrigger): EventOn | undefined => {
	switch (trigger.kind) {
		case "event":
		case "date":
			return trigger.on
		case "queue":
			return RECORD_VIEWS[trigger.queue.view]
		case "manual":
			return trigger.runOn ?? undefined
		case "webhook":
		case "email":
		case "schedule":
			return undefined
	}
}

/** The events that say which SLA an issue is held to, in words. */
const SLA_EVENTS: ReadonlySet<string> = new Set(["sla_soon", "sla_breached"])

/**
 * What a step can take from what started its run, by name: an event's record field by field (an
 * issue's key and labels too), an email's parts, a webhook's whole delivery; the record one run by
 * hand is run on, where it takes one; nothing on a schedule.
 */
export const startedFields = (
	trigger: FormTrigger,
	/** the columns of the table a row's start is in */
	columns: ReadonlyArray<ColumnWords> = [],
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	switch (trigger.kind) {
		case "event":
		case "date":
			return [
				...(trigger.kind === "event" && SLA_EVENTS.has(trigger.whenField)
					? [{ text: "{{trigger.body.sla}}", words: "Its SLA" }]
					: []),
				...recordFields(trigger.on),
			].concat(
				columns.map(({ path, label }) => ({
					text: `{{trigger.body.${path}}}`,
					words: `Its ${label}`,
				})),
			)
		case "queue":
			return [
				...(trigger.queue.view === "lake_issues"
					? [
							"key",
							"labels",
							...[...(EVENT_FIELDS.get("issue") ?? [])].filter((each) => each !== "id"),
						]
					: columnsIn(trigger.queue.view).map(([column]) => column)),
				"link",
			].map((field) => ({
				text: `{{trigger.body.${field}}}`,
				words: `Its ${startedWords(recordOf(trigger), field)}`,
			}))
		case "webhook":
			return [{ text: WHAT_STARTED_IT, words: "What the webhook was sent" }]
		case "email":
			return [
				{ text: "{{trigger.body.subject}}", words: "Its subject" },
				{ text: "{{trigger.body.from}}", words: "Who it says it is from" },
				{ text: "{{trigger.body.text}}", words: "What it says" },
				{ text: WHAT_STARTED_IT, words: "The whole email" },
			]
		case "manual":
			return trigger.runOn === null ? [] : recordFields(trigger.runOn)
		case "schedule":
			return []
	}
}

/**
 * A draft being written, one way at a time: in the builder, or as text. Never both: what the
 * other way would show is made from this one when its person turns to it.
 */
export const Building = Schema.TaggedStruct("Building", { form: Form })
export const Writing = Schema.TaggedStruct("Writing", { text: Schema.String })
export const Draft = Schema.Union([Building, Writing])
export type Draft = typeof Draft.Type

/** What could not be done with a draft, in words for its person. */
export interface Refused {
	readonly refused: string
}

/** What a draft would save, or why it can't be saved. */
export const savedOf = (draft: Draft): { readonly definition: Definition } | Refused => {
	if (draft._tag === "Building") {
		const written = definitionOf(draft.form)
		return "definition" in written ? written : { refused: unwrittenWords(written) }
	}
	return Option.match(readDefinition(draft.text), {
		onNone: () => ({ refused: NOT_A_DEFINITION }),
		onSome: (definition) => ({ definition }),
	})
}

/**
 * The same draft written the other way, or why it can't be. A draft half done turns to text too,
 * what is still to fill in left empty: only a save asks for it. SEEN: "Edit as text" refused over a
 * message with no words yet.
 */
export const turned = (draft: Draft): { readonly draft: Draft } | Refused => {
	if (draft._tag === "Building") {
		const written = definitionOf(draft.form, true)
		return "definition" in written
			? { draft: { _tag: "Writing", text: JSON.stringify(written.definition, null, 2) } }
			: { refused: unwrittenWords(written) }
	}
	const saved = savedOf(draft)
	if ("refused" in saved) {
		return saved
	}
	const shown = formOf(saved.definition)
	return "form" in shown
		? { draft: { _tag: "Building", form: shown.form } }
		: { refused: `The builder can't show this one. ${shown.why}` }
}

/**
 * The schedules a person picks by name: on some days at a time they pick, or a repeat of its own.
 * Any other is a cron line they write.
 */
export type OftenChoice =
	| {
			readonly _tag: "At"
			readonly id: string
			readonly words: string
			/** the days of the week the line names */
			readonly days: string
			/** the day of the month it names; every day for "*" */
			readonly monthDay: string
	  }
	| { readonly _tag: "Repeat"; readonly id: string; readonly words: string; readonly cron: string }

export const OFTEN: ReadonlyArray<OftenChoice> = [
	{ _tag: "At", id: "weekday", words: "Every weekday", days: "1-5", monthDay: "*" },
	{ _tag: "At", id: "day", words: "Every day", days: "*", monthDay: "*" },
	{ _tag: "At", id: "monday", words: "Every Monday", days: "1", monthDay: "*" },
	{ _tag: "At", id: "month", words: "On the first of the month", days: "*", monthDay: "1" },
	{ _tag: "Repeat", id: "hour", words: "Every hour", cron: "0 * * * *" },
	{ _tag: "Repeat", id: "two-hours", words: "Every 2 hours", cron: "0 */2 * * *" },
	{ _tag: "Repeat", id: "six-hours", words: "Every 6 hours", cron: "0 */6 * * *" },
	{ _tag: "Repeat", id: "quarter", words: "Every 15 minutes", cron: "*/15 * * * *" },
]

/** A schedule as the builder shows it: one picked by name, at its time if it has one; or written. */
export type Often =
	| { readonly _tag: "Picked"; readonly choice: OftenChoice; readonly at: string | null }
	| { readonly _tag: "Written" }

const WRITTEN: Often = { _tag: "Written" }

/** A time as a time field holds it: "09:05". */
const clock = (hour: number, minute: number) =>
	`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`

/** A cron line read as one of the schedules picked by name, or as written. */
export const oftenOf = (cron: string): Often => {
	const line = cron.trim().split(/\s+/u)
	const repeat = OFTEN.find((each) => each._tag === "Repeat" && each.cron === line.join(" "))
	if (repeat !== undefined) {
		return { _tag: "Picked", choice: repeat, at: null }
	}
	const [minute = "", hour = "", day = "", month = "", week = ""] = line
	const choice = OFTEN.find(
		(each) => each._tag === "At" && each.days === week && each.monthDay === day,
	)
	if (
		choice === undefined ||
		line.length !== 5 ||
		month !== "*" ||
		!/^\d{1,2}$/u.test(minute) ||
		!/^\d{1,2}$/u.test(hour) ||
		Number(minute) > 59 ||
		Number(hour) > 23
	) {
		return WRITTEN
	}
	return { _tag: "Picked", choice, at: clock(Number(hour), Number(minute)) }
}

/** The cron line for some days at a time ("16:52"), or undefined for a time that isn't one. */
export const cronAt = (days: string, at: string, monthDay = "*"): string | undefined => {
	const time = /^(\d{2}):(\d{2})$/u.exec(at)
	if (time === null || Number(time[1]) > 23 || Number(time[2]) > 59) {
		return undefined
	}
	return `${Number(time[2])} ${Number(time[1])} ${monthDay} * ${days}`
}

/**
 * The cron line once a schedule is picked by its id: a repeat's own; some days at the time the
 * schedule had, or 9:00; and the line as it was for anything else, to be written.
 */
export const cronPicked = (id: string, cron: string): string => {
	const choice = OFTEN.find((each) => each.id === id)
	if (choice === undefined) {
		return cron
	}
	if (choice._tag === "Repeat") {
		return choice.cron
	}
	const was = oftenOf(cron)
	const at = was._tag === "Picked" && was.choice._tag === "At" && was.at !== null ? was.at : "09:00"
	return cronAt(choice.days, at, choice.monthDay) ?? cron
}
