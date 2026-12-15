import { OPERATORS, operatorOf, valueAsKept } from "@kira/board/Conditions"
import { pickApp, pickEvent, whenOf } from "./AutomationEventPick.ts"
import { EVENT_BESIDES, EventOn } from "@kira/board/AutomationEvents"
import type { Definition, EventCondition, Step, Trigger } from "@kira/board/Automations"
import {
	conditionsOf,
	Definition as DefinitionSchema,
	EVENT_FIELDS,
	EventValue,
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
import { notifyOf, tellsOf } from "./AutomationTells.ts"
import { isDayField } from "@kira/board/AutomationDates"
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

// An automation's definition as a form a person fills in: what starts it, its steps one after the
// other, its bot and what a run may spend. The form holds what the definition holds, as text where
// a person types it; a definition it can't hold (one that branches, or starts from a queue) is
// written as text instead, and says why.

/** The kinds of step the form writes: each goes on to the one after it. */
export const FORM_KINDS = ["agent", "tool", "web", "code", "wait", "end"] as const
export type FormKind = (typeof FORM_KINDS)[number]

/** The kinds a person adds here. A tool step needs a connected app, which Kira doesn't hold yet. */
export const ADDABLE: ReadonlyArray<FormKind> = ["agent", "web", "code", "wait", "end"]

/** How each kind is called where a person picks one. */
export const KIND_WORDS = {
	agent: "Bot",
	tool: "Tool in a connected app",
	web: "Web request",
	code: "Code",
	wait: "Wait",
	end: "End",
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
	/** end; empty is none */
	result: Schema.String,
})
export type FormStep = typeof FormStep.Type

const TRIGGER_KINDS = ["manual", "schedule", "event", "date", "webhook", "email"] as const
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
	cron: Schema.String,
	timezone: Schema.String,
	on: EventOn,
	/** the project it's in, by id; empty is any */
	project: Schema.String,
	when: Schema.Literals(WHEN),
	/** for "changed": the one field; empty for any */
	whenField: Schema.String,
	conditions: Schema.Array(FormCondition),
	/** date: which one it waits for, and how long from it */
	date: FormDate,
})
export type FormTrigger = typeof FormTrigger.Type

export const Form = Schema.Struct({
	trigger: FormTrigger,
	steps: Schema.Array(FormStep),
	bot: Schema.String,
	/** dollars, as typed */
	budget: Schema.String,
	/** failed runs in a row that turn it off, as typed; empty for the usual */
	errorLimit: Schema.String,
	/** the ends of a run that are told, as their names with commas between; left out, the usual */
	tells: Schema.optional(Schema.String),
	/** the channel they are told in, by its id; left out or empty, the inbox */
	tellsIn: Schema.optional(Schema.String),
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
})

const BLANK_TRIGGER: FormTrigger = {
	kind: "manual",
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	on: "issue",
	project: "",
	when: "any",
	whenField: "",
	conditions: [],
	date: BLANK_DATE,
}

const formStep = (id: string, step: Step): Option.Option<FormStep> => {
	const blank = (kind: FormKind) => blankStep(id, kind)
	switch (step.kind) {
		case "agent":
			return Option.some({ ...blank("agent"), prompt: step.prompt })
		case "tool":
			return step.failed === undefined
				? Option.some({
						...blank("tool"),
						connection: step.connection ?? "",
						tool: step.tool ?? "",
						input: JSON.stringify(step.input, null, 2),
					})
				: Option.none()
		case "web":
			return step.failed === undefined
				? Option.some({
						...blank("web"),
						method: step.method,
						url: step.url,
						headers: headerRows(step.headers),
						body: step.body ?? "",
					})
				: Option.none()
		case "code":
			return step.failed === undefined
				? Option.some({ ...blank("code"), script: step.script, tools: step.tools })
				: Option.none()
		case "wait":
			return Option.some({ ...blank("wait"), seconds: String(step.seconds) })
		case "end":
			return Option.some({ ...blank("end"), result: step.result ?? "" })
		default:
			return Option.none()
	}
}

const nextOf = (step: Step): string | null =>
	"next" in step && typeof step.next === "string" ? step.next : null

/**
 * A trigger's conditions as the builder holds them: the field, the operator, and what it is
 * compared with as one value (an "is one of" as its values, joined by commas; an "is empty" as none).
 */
const formConditions = (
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
				conditions,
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
				conditions,
				date: formDate(trigger),
			}
		}
		case "queue":
			return null
	}
}

/**
 * A definition as the form, or why the form can't hold it: it then is written as text. The form
 * holds one path of steps, each going on to the next, every step on it.
 */
export const formOf = (definition: Definition): { form: Form } | { why: string } => {
	const trigger = formTrigger(definition.trigger)
	if (trigger === null) {
		return {
			why: "It starts from a queue of records, which is written as text.",
		}
	}
	const steps: Array<FormStep> = []
	const seen = new Set<string>()
	let at: string | null = definition.start
	while (at !== null) {
		const step: Step | undefined = definition.steps[at]
		if (step === undefined || seen.has(at)) {
			return { why: "Its steps go back to one before, which is written as text." }
		}
		const shown = formStep(at, step)
		if (Option.isNone(shown)) {
			return {
				why: "It branches, or has a kind of step the builder doesn't show, so it is written as text.",
			}
		}
		seen.add(at)
		steps.push(shown.value)
		at = nextOf(step)
	}
	if (seen.size !== Object.keys(definition.steps).length) {
		return { why: "Some of its steps aren't reached from its start, so it is written as text." }
	}
	return {
		form: {
			trigger,
			steps,
			bot: definition.bot,
			budget: (definition.budget / 100).toFixed(2),
			errorLimit: definition.errorLimit === undefined ? "" : String(definition.errorLimit),
			...tellsOf(definition.notify),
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

const writeCondition = ({ field, op, value }: FormCondition): EventCondition => {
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

const writeTrigger = (trigger: FormTrigger): Trigger => {
	switch (trigger.kind) {
		case "manual":
		case "webhook":
		case "email":
			return { kind: trigger.kind }
		case "schedule":
			return { kind: "schedule", cron: trigger.cron.trim(), timezone: trigger.timezone.trim() }
		case "event":
			return {
				kind: "event",
				on: trigger.on,
				...(trigger.project === "" ? {} : { project: trigger.project }),
				when: whenOf(trigger),
				...(trigger.conditions.length === 0
					? {}
					: { conditions: trigger.conditions.map(writeCondition) }),
			}
		case "date": {
			const { field } = trigger.date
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
				...(trigger.conditions.length === 0
					? {}
					: { conditions: trigger.conditions.map(writeCondition) }),
			}
		}
	}
}

/** A thing typed that the definition can't take: where, and why. */
export interface Unwritten {
	readonly step: string | null
	readonly why: string
}

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

const writeStep = (step: FormStep, next: string | null): Step | Unwritten => {
	switch (step.kind) {
		case "agent":
			return { kind: "agent", prompt: step.prompt, next }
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
				next,
			}
		}
		case "code":
			return { kind: "code", script: step.script, tools: step.tools, next }
		case "wait": {
			const seconds = Number(step.seconds.trim())
			return Number.isInteger(seconds) && seconds >= 1
				? { kind: "wait", seconds, next }
				: { step: step.id, why: "Say how many seconds it waits, a whole number." }
		}
		case "end":
			return { kind: "end", ...(step.result === "" ? {} : { result: step.result }) }
	}
}

const isUnwritten = (written: Step | Unwritten): written is Unwritten => "why" in written

const decodeDefinition = Schema.decodeUnknownOption(DefinitionSchema)

/**
 * The definition a form says, or the first thing in it the definition can't take. Its steps run in
 * the order shown, each going on to the next; an end step ends it wherever it is.
 */
export const definitionOf = (form: Form): { definition: Definition } | Unwritten => {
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
	// a draft with no bot yet is written all the same: the saved version says "Pick who it runs as"
	// and cannot be turned on until a bot is picked
	const undated = form.trigger.kind === "date" ? dateUnwritten(form.trigger.date) : null
	if (undated !== null) {
		return { step: null, why: undated }
	}
	const steps: Record<string, Step> = {}
	for (const [at, step] of form.steps.entries()) {
		const written = writeStep(step, form.steps[at + 1]?.id ?? null)
		if (isUnwritten(written)) {
			return written
		}
		steps[step.id] = written
	}
	const definition = decodeDefinition({
		trigger: writeTrigger(form.trigger),
		start: form.steps[0]?.id ?? "",
		steps,
		bot: form.bot,
		budget: Math.round(budget * 100),
		...(errorLimit === undefined ? {} : { errorLimit }),
		...notifyOf(form),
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

/**
 * What a step can take from the steps before it on its path, by number and name: what each gave.
 * Every one before has run by then, so any of them, not only the one just before.
 */
export const stepsBefore = (
	form: Form,
	at: number,
): ReadonlyArray<{ readonly text: string; readonly words: string }> =>
	form.steps.slice(0, Math.max(0, at)).map((step, index) => ({
		text: `{{nodes.${step.id}.output}}`,
		words: `Step ${index + 1}, ${nameWords(step.id)}`,
	}))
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
] as const
const TRIGGER_FIELDS = [
	"kind",
	"cron",
	"timezone",
	"on",
	"app",
	"event",
	"project",
	"whenField",
] as const
const CONDITION_FIELDS = ["field", "op", "value"] as const
const PLAIN_FIELDS = ["bot", "budget", "errorLimit", "tells", "tellsIn"] as const

/** One change a person makes to the form. */
export const FormEdit = Schema.Union([
	Schema.TaggedStruct("SetTrigger", {
		field: Schema.Literals(TRIGGER_FIELDS),
		value: Schema.String,
		/** with a turn to a schedule: the person's own time zone, for one that names none of theirs yet */
		zone: Schema.optional(Schema.String),
	}),
	/** the date it waits for: which one, how long from it, on which side, at what time */
	Schema.TaggedStruct("SetDate", {
		field: Schema.Literals(["field", "amount", "unit", "side", "time"]),
		value: Schema.String,
	}),
	Schema.TaggedStruct("AddCondition", {}),
	Schema.TaggedStruct("SetCondition", {
		index: Schema.Int,
		field: Schema.Literals(CONDITION_FIELDS),
		value: Schema.String,
	}),
	Schema.TaggedStruct("RemoveCondition", { index: Schema.Int }),
	/** at a place on the path, before the step there; left out, at its end, before an end step */
	Schema.TaggedStruct("AddStep", {
		kind: Schema.Literals(FORM_KINDS),
		at: Schema.optional(Schema.Int),
	}),
	/** a step's name, as a person writes it; what later steps take from it follows */
	Schema.TaggedStruct("RenameStep", { index: Schema.Int, name: Schema.String }),
	Schema.TaggedStruct("SetStep", {
		index: Schema.Int,
		field: Schema.Literals(STEP_FIELDS),
		value: Schema.String,
	}),
	/** text put at the end of a step's field: what fills it in from the run */
	Schema.TaggedStruct("AppendToStep", {
		index: Schema.Int,
		field: Schema.Literals(["prompt", "url", "body", "script", "result"]),
		text: Schema.String,
	}),
	/** a web step's headers: one added, changed or taken away */
	Schema.TaggedStruct("SetHeaders", { index: Schema.Int, edit: HeadersEdit }),
	Schema.TaggedStruct("MoveStep", { index: Schema.Int, by: Schema.Literals([-1, 1]) }),
	Schema.TaggedStruct("RemoveStep", { index: Schema.Int }),
	Schema.TaggedStruct("Set", { field: Schema.Literals(PLAIN_FIELDS), value: Schema.String }),
])
export type FormEdit = typeof FormEdit.Type

const oneOf = <A extends string>(all: ReadonlyArray<A>, value: string): A | undefined =>
	all.find((each) => each === value)

/**
 * A value typed for a condition, kept as the type it had: a number stays a number while it reads
 * as one, a yes or no stays one; anything else is text.
 */
export const typedValue = (was: typeof EventValue.Type, text: string): typeof EventValue.Type => {
	if (typeof was === "boolean") {
		return text === "yes" ? true : text === "no" ? false : text
	}
	if (typeof was === "number" && text.trim() !== "" && Number.isFinite(Number(text))) {
		return Number(text)
	}
	return text
}

const replaced = <A>(list: ReadonlyArray<A>, index: number, change: (each: A) => A) =>
	list.map((each, at) => (at === index ? change(each) : each))

const setStep = (step: FormStep, field: (typeof STEP_FIELDS)[number], value: string): FormStep => {
	switch (field) {
		case "kind": {
			const kind = oneOf(FORM_KINDS, value)
			return kind === undefined ? step : { ...step, kind }
		}
		case "method": {
			const method = oneOf(METHODS, value)
			return method === undefined ? step : { ...step, method }
		}
		default:
			return { ...step, [field]: value }
	}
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
				conditions: on === trigger.on ? trigger.conditions : [],
				date: dateFor(trigger.date, on),
			}
		}
		case "on": {
			const on = oneOf(EventOn.literals, value)
			// a start by a date: its type of record, as a condition names a field of the type it was on
			return on === undefined || on === trigger.on
				? trigger
				: { ...trigger, on, conditions: [], date: dateFor(trigger.date, dateOn(on)) }
		}
		case "app":
			return pickApp(trigger, value)
		case "event":
			return pickEvent(trigger, value)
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
	if (edit._tag === "RenameStep" && before.steps[edit.index]?.id === open) {
		return after.steps[edit.index]?.id ?? null
	}
	return after.steps.some((step) => step.id === open) ? open : null
}

export const edited = (form: Form, edit: FormEdit): Form => {
	switch (edit._tag) {
		case "SetTrigger": {
			const trigger = setTrigger(form.trigger, edit.field, edit.value)
			// a schedule first picked runs on its person's clock. SEEN: it started on UTC, so "every
			// weekday at 9:00" was not their 9:00, and nothing on a first look said so
			const theirs =
				edit.field === "kind" &&
				(edit.value === "schedule" || edit.value === "date") &&
				form.trigger.kind !== edit.value &&
				edit.zone !== undefined &&
				trigger.timezone === BLANK_TRIGGER.timezone
			return { ...form, trigger: theirs ? { ...trigger, timezone: edit.zone } : trigger }
		}
		case "SetDate":
			return {
				...form,
				trigger: { ...form.trigger, date: setDate(form.trigger.date, edit.field, edit.value) },
			}
		case "AddCondition":
			return {
				...form,
				trigger: {
					...form.trigger,
					conditions: [
						...form.trigger.conditions,
						form.trigger.on === "issue"
							? { field: "labels", op: "has", value: "" }
							: { field: "", op: "is", value: "" },
					],
				},
			}
		case "SetCondition":
			return {
				...form,
				trigger: {
					...form.trigger,
					conditions: replaced(form.trigger.conditions, edit.index, (condition) => {
						switch (edit.field) {
							case "field":
								return { ...condition, field: edit.value }
							case "op": {
								const op = oneOf(OPS, edit.value)
								return op === undefined ? condition : { ...condition, op }
							}
							case "value":
								return { ...condition, value: typedValue(condition.value, edit.value) }
						}
					}),
				},
			}
		case "RemoveCondition":
			return {
				...form,
				trigger: {
					...form.trigger,
					conditions: form.trigger.conditions.filter((_, at) => at !== edit.index),
				},
			}
		case "AddStep": {
			// a step added after an end goes before it: an end ends the run
			const last = form.steps.at(-1)
			const step = blankStep(freshId(form.steps, edit.kind), edit.kind)
			if (edit.at !== undefined) {
				const at = Math.max(0, Math.min(edit.at, form.steps.length))
				return { ...form, steps: [...form.steps.slice(0, at), step, ...form.steps.slice(at)] }
			}
			return {
				...form,
				steps:
					last?.kind === "end" && edit.kind !== "end"
						? [...form.steps.slice(0, -1), step, last]
						: [...form.steps, step],
			}
		}
		case "RenameStep": {
			const step = form.steps[edit.index]
			if (step === undefined) {
				return form
			}
			const others = form.steps.filter((_, at) => at !== edit.index)
			const id = idFrom(edit.name, others, step.kind)
			return id === step.id
				? form
				: {
						...form,
						steps: form.steps.map((each, at) =>
							withRefsTo(at === edit.index ? { ...each, id } : each, step.id, id),
						),
					}
		}
		case "SetStep": {
			const steps = replaced(form.steps, edit.index, (step) =>
				setStep(step, edit.field, edit.value),
			)
			const was = form.steps[edit.index]
			const now = steps[edit.index]
			// a step never named, named only for what it did, is named for what it does now, as a new
			// step of its kind would be ("web", then "web_2"); what took from it follows. SEEN: a bot step
			// made a web request said "Web request · Ask a bot", and its failure "Failed at Ask a bot"
			if (
				was === undefined ||
				now === undefined ||
				now.kind === was.kind ||
				!unnamed(was.id, was.kind)
			) {
				return { ...form, steps }
			}
			const id = freshId(
				steps.filter((_, at) => at !== edit.index),
				now.kind,
			)
			return {
				...form,
				steps: steps.map((each, at) =>
					withRefsTo(at === edit.index ? { ...each, id } : each, was.id, id),
				),
			}
		}
		case "AppendToStep":
			return {
				...form,
				steps: replaced(form.steps, edit.index, (step) => ({
					...step,
					[edit.field]: `${step[edit.field]}${step[edit.field] === "" || step[edit.field].endsWith(" ") ? "" : " "}${edit.text}`,
				})),
			}
		case "SetHeaders":
			return {
				...form,
				steps: replaced(form.steps, edit.index, (step) => ({
					...step,
					headers: editedHeaders(step.headers, edit.edit),
				})),
			}
		case "MoveStep": {
			const to = edit.index + edit.by
			const from = form.steps[edit.index]
			const other = form.steps[to]
			if (from === undefined || other === undefined) {
				return form
			}
			return {
				...form,
				steps: form.steps.map((step, at) => (at === edit.index ? other : at === to ? from : step)),
			}
		}
		case "RemoveStep":
			return { ...form, steps: form.steps.filter((_, at) => at !== edit.index) }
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

/** What the builder can't write, and at which step. */
export const unwrittenWords = (unwritten: { readonly step: string | null; readonly why: string }) =>
	unwritten.step === null ? unwritten.why : `At ${unwritten.step}: ${unwritten.why}`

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
	form.steps.filter(
		(step) =>
			step.id !== id &&
			(TEXT_FIELDS.some((field) => refTo(id).test(step[field])) ||
				step.headers.some((row) => refTo(id).test(row.value))),
	)

/**
 * What a step can take from what started its run, by name: an event's record field by field (an
 * issue's key and labels too), a webhook's or an email's whole delivery; nothing for a run by hand or
 * on a schedule.
 */
export const startedFields = (
	trigger: FormTrigger,
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	switch (trigger.kind) {
		case "event":
		case "date":
			return [
				...(EVENT_BESIDES[trigger.on] ?? []),
				...[...(EVENT_FIELDS.get(trigger.on) ?? [])].filter((field) => field !== "id"),
				"link",
			].map((field) => ({ text: `{{trigger.body.${field}}}`, words: `Its ${field}` }))
		case "webhook":
			return [{ text: WHAT_STARTED_IT, words: "What the webhook was sent" }]
		case "email":
			return [{ text: WHAT_STARTED_IT, words: "The email" }]
		case "manual":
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

/** The same draft written the other way, or why it can't be. */
export const turned = (draft: Draft): { readonly draft: Draft } | Refused => {
	const saved = savedOf(draft)
	if ("refused" in saved) {
		return saved
	}
	if (draft._tag === "Building") {
		return { draft: { _tag: "Writing", text: JSON.stringify(saved.definition, null, 2) } }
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
	| { readonly _tag: "At"; readonly id: string; readonly words: string; readonly days: string }
	| { readonly _tag: "Repeat"; readonly id: string; readonly words: string; readonly cron: string }

export const OFTEN: ReadonlyArray<OftenChoice> = [
	{ _tag: "At", id: "weekday", words: "Every weekday", days: "1-5" },
	{ _tag: "At", id: "day", words: "Every day", days: "*" },
	{ _tag: "At", id: "monday", words: "Every Monday", days: "1" },
	{ _tag: "Repeat", id: "hour", words: "Every hour", cron: "0 * * * *" },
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
	const choice = OFTEN.find((each) => each._tag === "At" && each.days === week)
	if (
		choice === undefined ||
		line.length !== 5 ||
		day !== "*" ||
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
export const cronAt = (days: string, at: string): string | undefined => {
	const time = /^(\d{2}):(\d{2})$/u.exec(at)
	if (time === null || Number(time[1]) > 23 || Number(time[2]) > 59) {
		return undefined
	}
	return `${Number(time[2])} ${Number(time[1])} * * ${days}`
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
	return cronAt(choice.days, at) ?? cron
}
