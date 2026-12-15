import { Schema } from "effect"
import { OPERATOR_WORDS } from "./Conditions.ts"
import type { Operator } from "./Conditions.ts"

// An If rule's real comparison: "the webhook's amount is more than 100", where a rule was only a text
// that had to read as true. It is the same operators as an event trigger's conditions (Conditions.ts),
// the ones the agent service can judge itself: is, is not, contains, more than, at least, less than, at
// most, is not empty. A rule keeps its `when` text, which then says the test in words, so everything
// that reads a rule as words (the page, a run's trace, the builder's tree) goes on reading it.

/** Each comparison an If rule may ask, and the word the agent service judges it by. */
export const RULE_OPS = {
	is: "equals",
	isNot: "not_equals",
	contains: "contains",
	gt: "gt",
	gte: "gte",
	lt: "lt",
	lte: "lte",
	isNotEmpty: "exists",
} as const satisfies Readonly<Partial<Record<Operator, string>>>
export type RuleOp = keyof typeof RULE_OPS

/** The comparisons, in the order a person is offered them. */
export const RULE_OP_LIST = [
	"is",
	"isNot",
	"contains",
	"gt",
	"gte",
	"lt",
	"lte",
	"isNotEmpty",
] as const

/** The most comparisons one rule holds. */
export const COMPARISONS_MOST = 10

/** One comparison: a value of the run (a path filled in when it runs), how it is compared, and with what. */
export const RuleComparison = Schema.Struct({
	value: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
	op: Schema.Literals(RULE_OP_LIST),
	/** What it is compared with; none for "is not empty". */
	to: Schema.optional(
		Schema.Union([Schema.String.check(Schema.isMaxLength(500)), Schema.Finite, Schema.Boolean]),
	),
})
export type RuleComparison = typeof RuleComparison.Type

const Comparisons = Schema.Array(RuleComparison).check(
	Schema.isMinLength(1),
	Schema.isMaxLength(COMPARISONS_MOST),
)

/** A rule's test: every comparison holds, or any one does. */
export const RuleTest = Schema.Union([
	Schema.Struct({ all: Comparisons }),
	Schema.Struct({ any: Comparisons }),
])
export type RuleTest = typeof RuleTest.Type

/** The comparisons a test holds. */
export const comparisonsOf = (test: RuleTest): ReadonlyArray<RuleComparison> =>
	"all" in test ? test.all : test.any

/** A test as the agent service judges it: the same grouping, each comparison by its own word. */
export const serviceWhen = (test: RuleTest) => {
	const written = comparisonsOf(test).map((comparison) => ({
		value: comparison.value,
		op: RULE_OPS[comparison.op],
		...(comparison.to === undefined ? {} : { to: comparison.to }),
	}))
	return "all" in test ? { all: written } : { any: written }
}

/** One comparison in words: `{{trigger.body.amount}} is more than 100`. */
const comparisonWords = (comparison: RuleComparison): string =>
	comparison.op === "isNotEmpty"
		? `${comparison.value} ${OPERATOR_WORDS.isNotEmpty}`
		: `${comparison.value} ${OPERATOR_WORDS[comparison.op]} ${String(comparison.to ?? "")}`

/** A test in words, for a rule's `when`: its comparisons joined by "and", or by "or". */
export const testWords = (test: RuleTest): string =>
	comparisonsOf(test)
		.map(comparisonWords)
		.join("all" in test ? " and " : " or ")

/**
 * Why a test cannot be judged, or null when it can: a comparison that names nothing to compare
 * with, or a number's comparison with words that are no number.
 */
export const testProblem = (test: RuleTest): string | null => {
	for (const comparison of comparisonsOf(test)) {
		if (comparison.op === "isNotEmpty") {
			continue
		}
		if (comparison.to === undefined || comparison.to === "") {
			return `A rule asks whether ${comparison.value} ${OPERATOR_WORDS[comparison.op]}, and names nothing to compare it with.`
		}
		if (
			(comparison.op === "gt" ||
				comparison.op === "gte" ||
				comparison.op === "lt" ||
				comparison.op === "lte") &&
			typeof comparison.to === "string" &&
			!/\{\{/u.test(comparison.to) &&
			!Number.isFinite(Number(comparison.to))
		) {
			return `A rule asks whether ${comparison.value} ${OPERATOR_WORDS[comparison.op]} "${comparison.to}", which is not a number.`
		}
	}
	return null
}
