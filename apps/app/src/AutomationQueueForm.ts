import type { Trigger } from "@kira/board/Automations"
import { CodeHarness, HARNESS_LABELS, StartedOn } from "@kira/board/CodeSessions"
import { columnsIn, RecordView, timesIn } from "@kira/board/Questions"
import type { Filter } from "@kira/board/Questions"
import { Schema } from "effect"
import { PRIORITIES, priorityLabel, STATUSES, statusLabel } from "./Issue.ts"
import { listed } from "./ScheduleWords.ts"
import { plural } from "./Plural.ts"

// A queue trigger as a person fills it in and reads it: "each issue whose assignee is empty and
// whose priority is High". The definition's filters are the board's own; here each one is a column,
// a way to compare it and a value as typed.

type Queue = Extract<Trigger, { readonly kind: "queue" }>

/** The most filters a queue takes. */
export const MOST_FILTERS = 10

export const FILTER_OPS = [
	"is",
	"isNot",
	"oneOf",
	"empty",
	"filled",
	"lastDays",
	"before",
	"from",
	"after",
] as const
export type FilterOp = (typeof FILTER_OPS)[number]

export const FormFilter = Schema.Struct({
	column: Schema.String,
	op: Schema.Literals(FILTER_OPS),
	/** as typed: several with commas between for oneOf, days for lastDays, a date for a boundary */
	value: Schema.String,
})
export type FormFilter = typeof FormFilter.Type

export const FormQueue = Schema.Struct({
	view: RecordView,
	filters: Schema.Array(FormFilter),
	/** the types of record whose changes have it asked again */
	on: Schema.Array(Schema.Literals(["issue", "project", "doc", "row", "message", "code_session"])),
})
export type FormQueue = typeof FormQueue.Type

/** One change a person makes to the queue. */
export const QueueEdit = Schema.Union([
	Schema.TaggedStruct("SetView", { value: Schema.String }),
	Schema.TaggedStruct("AddFilter", {}),
	Schema.TaggedStruct("SetFilter", {
		index: Schema.Int,
		field: Schema.Literals(["column", "op", "value"]),
		value: Schema.String,
	}),
	/** one value of a filter that takes several: put in, or taken out when it is there */
	Schema.TaggedStruct("ToggleValue", { index: Schema.Int, value: Schema.String }),
	Schema.TaggedStruct("RemoveFilter", { index: Schema.Int }),
])
export type QueueEdit = typeof QueueEdit.Type

/** A new queue starts narrow: with no filter it is every issue there is. */
export const BLANK_QUEUE: FormQueue = {
	view: "lake_issues",
	filters: [{ column: "status", op: "is", value: "todo" }],
	on: ["issue"],
}

/** A view's record, as one of them is called. */
export const VIEW_NOUN = { lake_issues: "issue", lake_sessions: "coding session" } as const

const COLUMN_WORDS: ReadonlyMap<string, string> = new Map([
	["owner", "person"],
	["harness", "agent"],
	["created_at", "date made"],
	["updated_at", "last change"],
	["finished_at", "date finished"],
	["due", "due day"],
])
export const columnName = (column: string): string => COLUMN_WORDS.get(column) ?? column

const OP_WORDS: Readonly<Record<FilterOp, string>> = {
	is: "is",
	isNot: "isn't",
	oneOf: "is one of",
	empty: "is empty",
	filled: "is set",
	lastDays: "is in the last",
	before: "is before",
	from: "is on or after",
	after: "is after the start of",
}

const isTime = (view: RecordView, column: string): boolean => timesIn(view).includes(column)

/** The columns a record may have nothing in. */
const MAY_BE_EMPTY: ReadonlySet<string> = new Set([
	"assignee",
	"project",
	"model",
	"milestone",
	"cycle",
	"estimate",
])

/** How a filter compares. A record with nothing there is none of those that aren't a value, so it says so. */
export const opWords = (column: string, op: FilterOp): string =>
	op === "isNot" && MAY_BE_EMPTY.has(column) ? "is set, and isn't" : OP_WORDS[op]

/** How a column may be compared; the way it is compared now always among them. */
export const opsFor = (view: RecordView, { column, op }: FormFilter): ReadonlyArray<FilterOp> => {
	const all: ReadonlyArray<FilterOp> = isTime(view, column)
		? ["lastDays", "before", "from"]
		: ["is", "isNot", "oneOf", ...(MAY_BE_EMPTY.has(column) ? (["empty", "filled"] as const) : [])]
	return all.includes(op) ? all : [...all, op]
}

/**
 * A column's values with their names, where kira has a fixed few; null where it doesn't. What ran
 * sessions once and starts none now is among them only where it is `chosen` already.
 */
export const fixedValues = (
	column: string,
	chosen: ReadonlyArray<string> = [],
): ReadonlyArray<readonly [string, string]> | null =>
	column === "status"
		? STATUSES.map((each) => [each, statusLabel[each]] as const)
		: column === "priority"
			? PRIORITIES.map((each) => [each, priorityLabel[each]] as const)
			: column === "harness"
				? CodeHarness.literals
						.filter((each) => Schema.is(StartedOn)(each) || chosen.includes(each))
						.map((each) => [each, HARNESS_LABELS[each]] as const)
				: null

/** A value that takes several, apart. */
export const valuesOf = (value: string): ReadonlyArray<string> =>
	value
		.split(",")
		.map((each) => each.trim())
		.filter((each) => each !== "")

const DAY = 24 * 60 * 60_000
/** A day as typed, "2026-12-31", as its first moment in UTC; undefined when it isn't one. */
const dayStart = (text: string): number | undefined => {
	const at = /^\d{4}-\d{2}-\d{2}$/u.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN
	return Number.isNaN(at) ? undefined : at
}

/** A filter as the form holds it; null for one it has no field for. */
const formFilter = (view: RecordView, filter: Filter): FormFilter | null => {
	const { column, op, value } = filter
	const as = (op: FilterOp, value = ""): FormFilter => ({ column, op, value })
	if (isTime(view, column)) {
		if (typeof value !== "number") {
			return null
		}
		if (op === "since") {
			return value > 0 ? as("lastDays", String(value)) : null
		}
		// The board compares milliseconds strictly. An inclusive day starts just after the previous millisecond.
		if (op === "gt" && value >= -1 && (value + 1) % DAY === 0) {
			return as("from", new Date(value + 1).toISOString().slice(0, 10))
		}
		return (op === "lt" || op === "gt") && value >= 0 && value % DAY === 0
			? as(op === "lt" ? "before" : "after", new Date(value).toISOString().slice(0, 10))
			: null
	}
	if (value === null) {
		return op === "eq" ? as("empty") : op === "ne" ? as("filled") : null
	}
	if (op === "in") {
		const each = typeof value === "object" ? value : [value]
		const joined = each.join(", ")
		// one with a comma in it, or a number, would be read back as something else
		return each.length > 0 &&
			each.every((one) => typeof one === "string") &&
			JSON.stringify(valuesOf(joined)) === JSON.stringify(each)
			? as("oneOf", joined)
			: null
	}
	return (op === "eq" || op === "ne") && typeof value === "string" && value.trim() !== ""
		? as(op === "eq" ? "is" : "isNot", value)
		: null
}

/** A queue as the form holds it; null when it has a filter the form has no field for. */
export const formQueue = (trigger: Queue): FormQueue | null => {
	const filters = trigger.filters.flatMap((filter) => formFilter(trigger.view, filter) ?? [])
	return filters.length === trigger.filters.length
		? { view: trigger.view, filters, on: trigger.on }
		: null
}

const writeFilter = ({ column, op, value }: FormFilter): Filter | { readonly why: string } => {
	const name = columnName(column)
	switch (op) {
		case "is":
		case "isNot":
			return value.trim() === ""
				? { why: `Pick what its ${name} is compared with.` }
				: { column, op: op === "is" ? "eq" : "ne", value: value.trim() }
		case "oneOf": {
			const values = valuesOf(value)
			return values.length === 0 || values.length > 50
				? { why: `Pick from 1 to 50 values for its ${name}.` }
				: { column, op: "in", value: values }
		}
		case "empty":
			return { column, op: "eq", value: null }
		case "filled":
			return { column, op: "ne", value: null }
		case "lastDays": {
			const days = value.trim() === "" ? Number.NaN : Number(value)
			return Number.isFinite(days) && days > 0
				? { column, op: "since", value: days }
				: { why: `Say how many days its ${name} may be ago.` }
		}
		case "before":
		case "after":
		case "from": {
			const at = dayStart(value)
			return at === undefined
				? { why: `Pick a day for its ${name}.` }
				: { column, op: op === "before" ? "lt" : "gt", value: op === "from" ? at - 1 : at }
		}
	}
}

/** The form's queue as the definition holds it, or why it can't be written. */
export const writeQueue = (queue: FormQueue): Queue | { readonly why: string } => {
	const filters: Array<Filter> = []
	for (const filter of queue.filters) {
		const written = writeFilter(filter)
		if ("why" in written) {
			return written
		}
		filters.push(written)
	}
	return { kind: "queue", view: queue.view, filters, on: queue.on }
}

/** A column first picked: compared the way its kind is, with nothing to compare with yet. */
const blankFilter = (view: RecordView, column: string): FormFilter =>
	isTime(view, column)
		? { column, op: "lastDays", value: "7" }
		: { column, op: "is", value: fixedValues(column)?.[0]?.[0] ?? "" }

/** The same filter compared another way: its value kept where it still means something. */
const withOp = (filter: FormFilter, op: FilterOp): FormFilter => {
	switch (op) {
		case "is":
		case "isNot":
			return { ...filter, op, value: valuesOf(filter.value)[0] ?? "" }
		case "oneOf":
			return { ...filter, op }
		case "empty":
		case "filled":
			return { ...filter, op, value: "" }
		case "lastDays":
			return { ...filter, op, value: "7" }
		case "before":
		case "after":
		case "from":
			return { ...filter, op, value: dayStart(filter.value) === undefined ? "" : filter.value }
	}
}

const setFilter = (
	view: RecordView,
	filter: FormFilter,
	edit: Extract<QueueEdit, { readonly _tag: "SetFilter" }>,
): FormFilter => {
	switch (edit.field) {
		case "column":
			return columnsIn(view).some(([name]) => name === edit.value) && edit.value !== filter.column
				? blankFilter(view, edit.value)
				: filter
		case "op": {
			const op = FILTER_OPS.find((each) => each === edit.value)
			return op === undefined ? filter : withOp(filter, op)
		}
		case "value":
			return { ...filter, value: edit.value }
	}
}

/** The queue after one change. */
export const editedQueue = (queue: FormQueue, edit: QueueEdit): FormQueue => {
	const changed = (index: number, change: (filter: FormFilter) => FormFilter): FormQueue => ({
		...queue,
		filters: queue.filters.map((filter, at) => (at === index ? change(filter) : filter)),
	})
	switch (edit._tag) {
		case "SetView": {
			const view = RecordView.literals.find((each) => each === edit.value)
			// another view has other columns: its filters start over
			return view === undefined || view === queue.view
				? queue
				: view === "lake_issues"
					? BLANK_QUEUE
					: { view, filters: [blankFilter(view, "created_at")], on: ["code_session"] }
		}
		case "AddFilter": {
			// a column not filtered on yet, when there is one
			const columns = columnsIn(queue.view).map(([name]) => name)
			const column =
				columns.find((each) => !queue.filters.some((filter) => filter.column === each)) ??
				columns[0]
			return queue.filters.length >= MOST_FILTERS || column === undefined
				? queue
				: { ...queue, filters: [...queue.filters, blankFilter(queue.view, column)] }
		}
		case "SetFilter":
			return changed(edit.index, (filter) => setFilter(queue.view, filter, edit))
		case "ToggleValue":
			return changed(edit.index, (filter) => {
				const values = valuesOf(filter.value)
				return {
					...filter,
					value: (values.includes(edit.value)
						? values.filter((each) => each !== edit.value)
						: [...values, edit.value]
					).join(", "),
				}
			})
		case "RemoveFilter":
			return { ...queue, filters: queue.filters.filter((_, at) => at !== edit.index) }
	}
}

/** Who and what a filter's ids are, by name. */
interface QueueNames {
	readonly person: (id: string) => string
	readonly project: (id: string) => string
}

const valueName = (column: string, value: string, names: QueueNames): string =>
	fixedValues(column, [value])?.find(([each]) => each === value)?.[1] ??
	(column === "assignee" || column === "owner"
		? names.person(value)
		: column === "project"
			? names.project(value)
			: value)

const filterWords = (filter: FormFilter, names: QueueNames): string => {
	const { column, op, value } = filter
	const start = `its ${columnName(column)} ${opWords(column, op)}`
	switch (op) {
		case "is":
		case "isNot":
			return `${start} ${valueName(column, value, names)}`
		case "oneOf":
			return `${start} ${valuesOf(value)
				.map((each) => valueName(column, each, names))
				.join(", ")}`
		case "empty":
		case "filled":
			return start
		case "lastDays":
			return `${start} ${value} ${value === "1" ? "day" : "days"}`
		case "before":
		case "after":
		case "from":
			return `${start} ${value} (UTC)`
	}
}

/** How a queue reads: "Each issue once, if its assignee is empty and its priority is High". */
export const queueWords = (trigger: Queue, names: QueueNames): string => {
	const each = `Each ${VIEW_NOUN[trigger.view]} once`
	if (trigger.filters.length === 0) {
		return each
	}
	const held = formQueue(trigger)
	return held === null
		? `${each}, if it matches ${plural(trigger.filters.length, "filter")}`
		: `${each}, if ${listed(held.filters.map((filter) => filterWords(filter, names)))}`
}
