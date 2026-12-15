import { Option, Schema } from "effect"

// A filter's or a path's rules, and whether they hold for some data: what a workflow step's
// conditions field holds, with no host, so any screen can read and check them.

/** What kind of value a piece of data, or a field, holds. Shown as a hint, and checked against the field. */
export const MapperDataType = /* @__PURE__ */ Schema.Literals([
	"text",
	"number",
	"date",
	"boolean",
	"list",
	"email",
	"url",
	"object",
])
export type MapperDataType = typeof MapperDataType.Type

/** A comparison a condition can make: "equals", "is greater than", "exists" (unary takes no right side). */
export const MapperOperator = /* @__PURE__ */ Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	unary: Schema.optional(Schema.Boolean),
	/** the kind of data it compares; the comparison list groups by it */
	type: Schema.optional(Schema.Literals(["text", "number", "date", "any"])),
})
export type MapperOperator = typeof MapperOperator.Type

/**
 * The comparisons `ruleHolds` knows, so a filter can check its rules against the sample data. Use
 * these values in your own list to get that check; any other value shows no verdict.
 */
export const conditionOperators: ReadonlyArray<MapperOperator> = [
	{ value: "contains", label: "contains", type: "text" },
	{ value: "not-contains", label: "doesn’t contain", type: "text" },
	{ value: "equals", label: "is", type: "text" },
	{ value: "not-equals", label: "is not", type: "text" },
	{ value: "starts-with", label: "starts with", type: "text" },
	{ value: "gt", label: "is more than", type: "number" },
	{ value: "lt", label: "is less than", type: "number" },
	{ value: "after", label: "is after", type: "date" },
	{ value: "before", label: "is before", type: "date" },
	{ value: "exists", label: "exists", unary: true, type: "any" },
	{ value: "missing", label: "doesn’t exist", unary: true, type: "any" },
]

const number = (x: string) => (x.trim() === "" ? Number.NaN : Number(x.replaceAll(",", "")))

/**
 * Whether one rule holds for these values, for the comparisons in `conditionOperators`; undefined
 * for any other. Text compares without case; numbers and dates that don't read as one never hold.
 */
export const ruleHolds = (op: string, left: string, right: string): boolean | undefined => {
	const a = left.trim().toLowerCase()
	const b = right.trim().toLowerCase()
	switch (op) {
		case "contains":
			return a.includes(b)
		case "not-contains":
			return !a.includes(b)
		case "equals":
			return a === b
		case "not-equals":
			return a !== b
		case "starts-with":
			return a.startsWith(b)
		case "gt":
			return number(left) > number(right)
		case "lt":
			return number(left) < number(right)
		case "after":
			return Date.parse(left) > Date.parse(right)
		case "before":
			return Date.parse(left) < Date.parse(right)
		case "exists":
			return a !== ""
		case "missing":
			return a === ""
		default:
			return undefined
	}
}

export const MapperRule = /* @__PURE__ */ Schema.Struct({
	left: Schema.String,
	op: Schema.String,
	right: Schema.String,
})
export type MapperRule = typeof MapperRule.Type

/**
 * A filter's or a path's rules: data on the left, a comparison, and a value or more data on the
 * right. `rules` must all hold (`match: "all"`) or one must (`"any"`). Each group in `or` is another
 * set of rules that must all hold, and any one group that does is enough.
 */
export const MapperConditions = /* @__PURE__ */ Schema.Struct({
	match: Schema.Literals(["all", "any"]),
	rules: Schema.Array(MapperRule),
	or: Schema.optional(Schema.Array(Schema.Array(MapperRule))),
})
export type MapperConditions = typeof MapperConditions.Type
const ConditionsJson = /* @__PURE__ */ Schema.fromJsonString(MapperConditions)
export const decodeConditions = /* @__PURE__ */ Schema.decodeUnknownOption(ConditionsJson)
export const blankRule: MapperRule = { left: "", op: "", right: "" }
/** A conditions field's value, from its text; an empty or unreadable value is one blank rule. */
export const conditionsOf = (value: string): MapperConditions =>
	Option.getOrElse(decodeConditions(value), () => ({ match: "all" as const, rules: [blankRule] }))
/** The text a conditions field sends as its value. */
export const encodeConditions = (conditions: MapperConditions) =>
	Schema.encodeSync(ConditionsJson)(conditions)
export type RuleGroups = ReadonlyArray<ReadonlyArray<MapperRule>>
/** The rules as "or" groups of rules that must all hold: "any" of three rules is three groups of one. */
export const ruleGroups = (conditions: MapperConditions): RuleGroups => [
	...(conditions.match === "all" ? [conditions.rules] : conditions.rules.map((rule) => [rule])),
	...(conditions.or ?? []),
]
/** Conditions from "or" groups; empty groups go, and with none left there's one blank rule. */
export const conditionsFromGroups = (groups: RuleGroups): MapperConditions => {
	const kept = groups.filter((g) => g.length > 0)
	return kept.length <= 1
		? { match: "all", rules: kept[0] ?? [blankRule] }
		: { match: "all", rules: kept[0]!, or: kept.slice(1) }
}
/** A rule counts once it has data to check and a comparison. */
export const written = (rule: MapperRule) => rule.left.trim() !== "" && rule.op !== ""
/**
 * Whether conditions hold, given each rule's verdict; undefined when a rule can't be judged. Rules
 * not yet written are left out, and conditions with none written always hold.
 */
export const conditionsHold = (
	conditions: MapperConditions,
	verdict: (rule: MapperRule) => boolean | undefined,
): boolean | undefined => {
	const groups = ruleGroups(conditions)
		.map((g) => g.filter(written))
		.filter((g) => g.length > 0)
	if (groups.length === 0) {
		return true
	}
	const results = groups.map((g) => g.map(verdict))
	if (results.some((g) => g.includes(undefined))) {
		return undefined
	}
	return results.some((g) => g.every((x) => x === true))
}
