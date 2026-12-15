import { Schema } from "effect"

// The conditions an event trigger (and the builder, and a step's rules) ask of a record: what a
// field is, how it compares, whether a list holds a value, who changed it. One set of operators,
// said once here, so the engine that decides, the check that warns at save and the builder that
// offers them all read the same list.
//
// A condition is a field and one operator with its value, as the three that came first were:
// `{ field, is }`, `{ field, has }`, `{ field, hasNot }`. Those still decode and mean what they did;
// the others are added beside them. A field is a column of the record, `was.<column>` for what it
// was before the change, or `by` / `by_kind` for who made it.

/** A record's field a condition names: a column, `was.<column>`, `by` or `by_kind`. */
export const ConditionField = Schema.String.check(Schema.isMaxLength(64))

/** A value a field is compared with. */
export const ConditionValue = Schema.Union([
	Schema.String,
	Schema.Finite,
	Schema.Boolean,
	Schema.Null,
])
export type ConditionValue = typeof ConditionValue.Type

const Text = Schema.String.check(Schema.isMaxLength(200))
const Quantity = Schema.Union([Schema.Finite, Schema.String.check(Schema.isMaxLength(40))])
/** The most values one "is one of" holds. */
export const IN_MOST = 20

export const Condition = Schema.Union([
	Schema.Struct({ field: ConditionField, is: ConditionValue }),
	Schema.Struct({ field: ConditionField, isNot: ConditionValue }),
	Schema.Struct({ field: ConditionField, has: Text }),
	Schema.Struct({ field: ConditionField, hasNot: Text }),
	Schema.Struct({ field: ConditionField, contains: Text }),
	Schema.Struct({ field: ConditionField, notContains: Text }),
	Schema.Struct({ field: ConditionField, startsWith: Text }),
	Schema.Struct({ field: ConditionField, gt: Quantity }),
	Schema.Struct({ field: ConditionField, gte: Quantity }),
	Schema.Struct({ field: ConditionField, lt: Quantity }),
	Schema.Struct({ field: ConditionField, lte: Quantity }),
	Schema.Struct({ field: ConditionField, isEmpty: Schema.Literal(true) }),
	Schema.Struct({ field: ConditionField, isNotEmpty: Schema.Literal(true) }),
	Schema.Struct({
		field: ConditionField,
		in: Schema.Array(ConditionValue).check(Schema.isMaxLength(IN_MOST)),
	}),
])
export type Condition = typeof Condition.Type

/** Every operator, in the order a person is offered them. */
export const OPERATORS = [
	"is",
	"isNot",
	"has",
	"hasNot",
	"contains",
	"notContains",
	"startsWith",
	"gt",
	"gte",
	"lt",
	"lte",
	"isEmpty",
	"isNotEmpty",
	"in",
] as const
export type Operator = (typeof OPERATORS)[number]

/** What a column keeps, as far as a condition cares: text, a number, a yes or no, or a list of values. */
export type ColumnType = "text" | "number" | "flag" | "list"

/** The operators that make sense of each kind of column, in the order a person is offered them. */
export const OPERATORS_FOR = {
	text: ["is", "isNot", "contains", "notContains", "startsWith", "isEmpty", "isNotEmpty", "in"],
	number: ["is", "isNot", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty", "in"],
	flag: ["is", "isNot"],
	list: ["has", "hasNot", "isEmpty", "isNotEmpty"],
} as const satisfies Readonly<Record<ColumnType, ReadonlyArray<Operator>>>

/** Whether an operator makes sense of a kind of column. */
export const fits = (type: ColumnType, operator: Operator): boolean =>
	OPERATORS_FOR[type].some((each) => each === operator)

/** Each operator in plain words, as a select reads it. */
export const OPERATOR_WORDS = {
	is: "is",
	isNot: "is not",
	has: "has",
	hasNot: "does not have",
	contains: "contains",
	notContains: "does not contain",
	startsWith: "starts with",
	gt: "is more than",
	gte: "is at least",
	lt: "is less than",
	lte: "is at most",
	isEmpty: "is empty",
	isNotEmpty: "is not empty",
	in: "is one of",
} as const satisfies Readonly<Record<Operator, string>>

/** Whether an operator takes a value to compare with: "is empty" does not. */
export const takesValue = (operator: Operator): boolean =>
	operator !== "isEmpty" && operator !== "isNotEmpty"

/** The operator a condition asks, whichever key carries it. */
export const operatorOf = (condition: Condition): Operator =>
	OPERATORS.find((operator) => operator in condition) ?? "is"

/** A condition as what it may hold under each operator: it holds one. */
type Held = {
	readonly [Each in Operator]?: ConditionValue | ReadonlyArray<ConditionValue>
}

/** The value a condition compares with; none for one that takes none ("is empty"). */
export const valueOf = (
	condition: Condition,
): ConditionValue | ReadonlyArray<ConditionValue> | undefined => {
	const operator = operatorOf(condition)
	const held: Held = condition
	return takesValue(operator) ? held[operator] : undefined
}

/**
 * A condition's value as one thing to type or pick, for a builder: what it is compared with, an
 * "is one of" as its values joined by commas, an "is empty" as nothing.
 */
export const valueAsKept = (condition: Condition): ConditionValue => {
	if ("is" in condition) {
		return condition.is
	}
	if ("isNot" in condition) {
		return condition.isNot
	}
	if ("has" in condition) {
		return condition.has
	}
	if ("hasNot" in condition) {
		return condition.hasNot
	}
	if ("contains" in condition) {
		return condition.contains
	}
	if ("notContains" in condition) {
		return condition.notContains
	}
	if ("startsWith" in condition) {
		return condition.startsWith
	}
	if ("gt" in condition) {
		return condition.gt
	}
	if ("gte" in condition) {
		return condition.gte
	}
	if ("lt" in condition) {
		return condition.lt
	}
	if ("lte" in condition) {
		return condition.lte
	}
	if ("in" in condition) {
		return condition.in.map((each) => String(each ?? "")).join(", ")
	}
	return ""
}

/** The fields that are about the change, not the record: who made it. */
export const BY_FIELDS: ReadonlySet<string> = new Set(["by", "by_kind"])

/**
 * Whether a field says something of the change (what it was before, who made it), which a record
 * read from its table cannot answer: a try's sample record is judged on the others.
 */
export const aboutChange = (field: string): boolean => field.startsWith(WAS) || BY_FIELDS.has(field)

/** A record's row as a condition reads it: each field's text, number or nothing. */
export type Row = Readonly<Record<string, string | number | null>>

/** The prefix of a field that asks about the record as it was before the change. */
export const WAS = "was."

/** A list a row keeps: as JSON text, or the list itself; no list for anything else. */
export const listOf = (value: unknown): ReadonlyArray<unknown> => {
	if (Array.isArray(value)) {
		return value
	}
	if (typeof value !== "string") {
		return []
	}
	try {
		const read: unknown = JSON.parse(value)
		return Array.isArray(read) ? read : []
	} catch {
		return []
	}
}

/** Whether a row's value is nothing at all: no value, no words, or a list with nothing in it. */
const blank = (value: string | number | null | undefined): boolean =>
	value === null ||
	value === undefined ||
	value === "" ||
	(typeof value === "string" && value.trim().startsWith("[") && listOf(value).length === 0)

/** A yes or no is kept as 1 or 0; any other value as it is. */
const asKept = (value: ConditionValue): string | number | null =>
	typeof value === "boolean" ? (value ? 1 : 0) : value

/** A number a value reads as, or none: text that is not a number compares with nothing. */
const numberOf = (value: unknown): number | undefined => {
	if (typeof value === "number") {
		return Number.isFinite(value) ? value : undefined
	}
	if (typeof value === "string" && value.trim() !== "") {
		const read = Number(value)
		return Number.isFinite(read) ? read : undefined
	}
	return undefined
}

/** The words a value is searched as: lower case, a number as its digits. */
const wordsOf = (value: string | number | null | undefined): string | undefined =>
	value === null || value === undefined ? undefined : String(value).toLowerCase()

/**
 * Whether a record holds a condition. `now` is the record as it is after the change; `was` is the
 * record as it was before, for a field written `was.<column>`. A field the record lacks is nothing:
 * every comparison with nothing fails, except "is not", "does not have", "does not contain" and "is
 * empty", which it satisfies.
 */
export const holdsCondition = (now: Row | undefined, condition: Condition, was?: Row): boolean => {
	const before = condition.field.startsWith(WAS)
	const column = before ? condition.field.slice(WAS.length) : condition.field
	const value = (before ? was : now)?.[column]
	if ("is" in condition) {
		return value === asKept(condition.is)
	}
	if ("isNot" in condition) {
		return value !== asKept(condition.isNot)
	}
	if ("has" in condition) {
		return listOf(value).includes(condition.has)
	}
	if ("hasNot" in condition) {
		return !listOf(value).includes(condition.hasNot)
	}
	if ("isEmpty" in condition) {
		return blank(value)
	}
	if ("isNotEmpty" in condition) {
		return !blank(value)
	}
	if ("in" in condition) {
		return condition.in.some((each) => asKept(each) === value)
	}
	if ("contains" in condition) {
		return wordsOf(value)?.includes(condition.contains.toLowerCase()) === true
	}
	if ("notContains" in condition) {
		return wordsOf(value)?.includes(condition.notContains.toLowerCase()) !== true
	}
	if ("startsWith" in condition) {
		return wordsOf(value)?.startsWith(condition.startsWith.toLowerCase()) === true
	}
	const have = numberOf(value)
	const asked = numberOf(
		"gt" in condition
			? condition.gt
			: "gte" in condition
				? condition.gte
				: "lt" in condition
					? condition.lt
					: condition.lte,
	)
	if (have === undefined || asked === undefined) {
		return false
	}
	return "gt" in condition
		? have > asked
		: "gte" in condition
			? have >= asked
			: "lt" in condition
				? have < asked
				: have <= asked
}
