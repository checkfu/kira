import { momentOf } from "./OnceMoment.ts"
import {
	actFieldsOf,
	Cell,
	cellField,
	inputForCommand,
	withFieldText,
	withPlace,
	withTable,
} from "./AutomationActForm.ts"
import { actionOfText, actionSchemaOf, toolFieldsOf, withToolInput } from "./AutomationToolForms.ts"
import { pickInChat } from "./AutomationChatPick.ts"
import { conditionWith, newCondition } from "./AutomationConditionForm.ts"
import { DATE_SIDES, DATE_UNITS, FormDate, dateFor, dateOn } from "./AutomationDateForm.ts"
import { pickApp, pickEvent, startsPicked } from "./AutomationEventPick.ts"
import {
	allSteps,
	branchesHeld,
	locate,
	stepNumbers,
	stepsIn,
	stepsRunBefore,
	withBranch,
	withPathAfter,
	withSteps,
	withoutBranch,
	withoutStep,
} from "./AutomationFormPaths.ts"
import { QueueEdit, editedQueue } from "./AutomationQueueForm.ts"
import { pickTable, tablePicked } from "./AutomationRowPick.ts"
import { actionGives, outputFields } from "./AutomationSample.ts"
import { AT_ONCE, FAILED } from "./AutomationTree.ts"
import { WaitUnit, waitSeconds } from "./AutomationWait.ts"
import { FormWaited } from "./AutomationWaited.ts"
import { HeadersEdit, editedHeaders } from "./WebHeadersForm.ts"
import { catalogAction } from "@kira/board/ActCatalog"
import { EventOn } from "@kira/board/AutomationEvents"
import { RunOn } from "@kira/board/AutomationHere"
import { BRANCHES_MOST } from "@kira/board/AutomationParallel"
import { FieldKind } from "@kira/board/DataTables"
import { RuleTest, testWords } from "@kira/board/RuleTests"
import { WebhookVerification } from "@kira/board/AutomationDefinition"
import { Schema } from "effect"
import { freshId, idFrom, nameWords, unnamed, withRefsTo } from "./AutomationFormNames.ts"
import { BLANK_TRIGGER, blankBranches, blankStep } from "./AutomationFormRead.ts"
import { FORM_KINDS, METHODS, TRIGGER_KINDS, Within } from "./AutomationFormShape.ts"
import type {
	FormKind,
	Form,
	FormBranch,
	FormCondition,
	FormStep,
	FormTrigger,
} from "./AutomationFormShape.ts"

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
	return stepsRunBefore(form, within, at).flatMap((step) => {
		if (going.has(step.id)) {
			return []
		}
		const words = `Step ${numbers.get(step.id) ?? 0}, ${nameWords(step.id)}`
		const given = step.kind === "act" ? actionGives(step.command) : undefined
		return given === undefined
			? [{ text: `{{nodes.${step.id}.output}}`, words }]
			: [...given].map(([field, label]) => ({
					text: `{{nodes.${step.id}.${field}}}`,
					words: words + " · " + label,
				}))
	})
}

/** The fields of what the steps before gave back in the last test, as each is filled in from. */
export const stepFieldsBefore = (
	form: Form,
	at: number,
	within?: Within,
): ReadonlyArray<{ readonly text: string; readonly words: string }> => {
	const going = stillGoing(form, within)
	const numbers = stepNumbers(form)
	// a part an action is known to give back is offered by its name already
	const named = new Set(stepsBefore(form, at, within).map(({ text }) => text))
	return stepsRunBefore(form, within, at)
		.flatMap((step) =>
			going.has(step.id)
				? []
				: outputFields(
						step.id,
						`Step ${numbers.get(step.id) ?? 0}, ${nameWords(step.id)}`,
						step.kind === "sub" && step.requireResult === "1"
							? '{"run":"","result":""}'
							: form.outputs?.[step.id],
					),
		)
		.filter(({ text }) => !named.has(text))
}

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
	"requireResult",
	"mapping",
	"bot",
	"runsIn",
	"model",
	"template",
] as const

const TRIGGER_FIELDS = [
	"kind",
	"runOn",
	"inputs",
	"cron",
	"timezone",
	"through",
	"catchUp",
	"once",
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
	/** webhook: how a delivery to its address must be signed, none for no check */
	Schema.TaggedStruct("SetVerification", { verification: WebhookVerification }),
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
		/** null while a date is unfinished; an empty string when explicitly cleared */
		value: Schema.NullOr(Schema.String),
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
		/** for a step that does something in kira: the command it runs */
		command: Schema.optional(Schema.String),
	}),
	/** one field of what a step does in kira, as a person typed it; typed nothing, it is left out */
	Schema.TaggedStruct("SetActField", {
		index: Schema.Int,
		within: Schema.optional(Within),
		name: Schema.String,
		/** the column, when it is a cell of the row the step writes */
		cell: Schema.optional(Cell),
		value: Schema.String,
		/** where the caret goes in the whole text, when a key or a chip moved it */
		caret: Schema.optional(Schema.Int),
	}),
	/** the table a row step writes in: the cells of the one before go */
	Schema.TaggedStruct("ChoseTable", {
		index: Schema.Int,
		within: Schema.optional(Within),
		table: Schema.String,
	}),
	/** where a message step posts: its other places' words go, the chosen one's field comes */
	Schema.TaggedStruct("ChoseWhere", {
		index: Schema.Int,
		within: Schema.optional(Within),
		place: Schema.String,
	}),
	/** the connected app and the action picked on a tool step: picking one takes the input back to empty */
	Schema.TaggedStruct("PickToolAction", {
		index: Schema.Int,
		within: Schema.optional(Within),
		connection: Schema.String,
		/** the action picked, whole; null is one not picked yet */
		action: Schema.NullOr(Schema.Json),
	}),
	/** one field of a tool step's action, as a person typed it; typed nothing, it is left out */
	Schema.TaggedStruct("SetToolField", {
		index: Schema.Int,
		within: Schema.optional(Within),
		/** the path the field sits at ("address.city" for a nested one) */
		path: Schema.String,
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

const setStep = (
	step: FormStep,
	field: (typeof STEP_FIELDS)[number],
	value: string,
	trigger: FormTrigger,
): FormStep => {
	switch (field) {
		case "command": {
			const table =
				trigger.kind === "event" || trigger.kind === "date" ? tablePicked(trigger) : null
			return {
				...step,
				command: value,
				input: inputForCommand(step.input, value, table ?? ""),
			}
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
		case "once": {
			// a moment typed as the schedule's own wall clock: none, or one that is none, clears it
			const moment = momentOf(value, trigger.timezone)
			return { ...trigger, once: moment === undefined ? null : moment }
		}
		case "through":
			return { ...trigger, through: value }
		case "catchUp":
			// a switch: "1" for on, anything else for off
			return { ...trigger, catchUp: value === "1" }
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
 * The step whose settings are open, once an edit is made: it stays open through a new name or kind,
 * a move and a step added before it, and closes when the edit took it away.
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
	if (
		(edit._tag === "RenameStep" || edit._tag === "SetStep") &&
		stepsIn(before, edit.within)[edit.index]?.id === open
	) {
		// a new name, or a new kind of a step never named, gives it a new id: it is the one now there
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
		case "SetVerification":
			return { ...form, trigger: { ...form.trigger, verification: edit.verification } }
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
			// an action in kira is named for what it does: "create_issue"
			const action = edit.command === undefined ? undefined : catalogAction(edit.command)
			const step =
				edit.kind === "act" && action !== undefined
					? {
							...setStep(made, "command", action.command, form.trigger),
							id: idFrom(action.name, allSteps(form), "act"),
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
			const steps = replaced(list, edit.index, (step) =>
				setStep(step, edit.field, edit.value, form.trigger),
			)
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
					const field =
						edit.cell === undefined
							? actFieldsOf(step.command ?? "").find((each) => each.name === edit.name)
							: cellField(edit.cell)
					const input =
						field === undefined ? undefined : withFieldText(step.input, field, edit.value)
					return input === undefined ? step : { ...step, input }
				}),
			)
		case "ChoseTable": {
			const step = stepsIn(form, edit.within).at(edit.index)
			return step === undefined
				? form
				: {
						...withSteps(
							form,
							edit.within,
							replaced(stepsIn(form, edit.within), edit.index, (held) => ({
								...held,
								input: withTable(held.input, held.command ?? "", edit.table) ?? held.input,
							})),
						),
						places: { ...form.places, [step.id]: edit.table },
					}
		}
		case "ChoseWhere": {
			const step = stepsIn(form, edit.within).at(edit.index)
			return step === undefined
				? form
				: {
						...withSteps(
							form,
							edit.within,
							replaced(stepsIn(form, edit.within), edit.index, (held) => ({
								...held,
								input: withPlace(held.input, edit.place) ?? held.input,
							})),
						),
						places: { ...form.places, [step.id]: edit.place },
					}
		}
		case "PickToolAction":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => ({
					...step,
					connection: edit.connection,
					tool:
						edit.action !== null &&
						typeof edit.action === "object" &&
						"tool" in edit.action &&
						typeof edit.action.tool === "string"
							? edit.action.tool
							: "",
					action: edit.action === null ? "" : JSON.stringify(edit.action, null, 2),
					// another action takes other fields: what was typed for one says nothing of the next
					input: "{}",
				})),
			)
		case "SetToolField":
			return withSteps(
				form,
				edit.within,
				replaced(stepsIn(form, edit.within), edit.index, (step) => {
					if (step.action === undefined || step.action === "") {
						return step
					}
					const picked = actionOfText(step.action)
					const schemaJson: Schema.Json = picked === undefined ? null : actionSchemaOf(picked)
					const field = toolFieldsOf(schemaJson).find((each) => each.path === edit.path)
					const input =
						field === undefined ? undefined : withToolInput(step.input, field, edit.value)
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
