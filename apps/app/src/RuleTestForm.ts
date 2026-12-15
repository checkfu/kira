import { Schema } from "effect"
import { COMPARISONS_MOST, comparisonsOf, RULE_OP_LIST } from "@kira/board/RuleTests"
import type { RuleComparison, RuleOp, RuleTest } from "@kira/board/RuleTests"

// An If rule's comparison as a person edits it: one or more comparisons, each a value of the run, how
// it is compared and with what, and whether all of them must hold or any one. Each change gives the
// test it makes, so what is shown is always a test the board would take.

/** One change to the test. */
export const RuleEdit = Schema.Union([
	Schema.TaggedStruct("Added", {}),
	Schema.TaggedStruct("Removed", { at: Schema.Int }),
	Schema.TaggedStruct("Valued", { at: Schema.Int, value: Schema.String }),
	/** what fills the value in when it runs, put in place of it */
	Schema.TaggedStruct("Filled", { at: Schema.Int, text: Schema.String }),
	Schema.TaggedStruct("Compared", { at: Schema.Int, op: Schema.String }),
	Schema.TaggedStruct("Against", { at: Schema.Int, to: Schema.String }),
	/** every comparison must hold, or any one */
	Schema.TaggedStruct("Grouped", { group: Schema.Literals(["all", "any"]) }),
])
export type RuleEdit = typeof RuleEdit.Type

/** A test to start from: one comparison with nothing filled in, every one needing to hold. */
export const BLANK_RULE: RuleTest = { all: [{ value: "", op: "is", to: "" }] }

/** Why a test isn't written yet, in words; null when each comparison has both its sides. */
export const unwrittenTest = (test: RuleTest): string | null => {
	const list = comparisonsOf(test)
	return list.some(({ value }) => value.trim() === "")
		? "Pick what each comparison is about."
		: list.some(({ op, to }) => op !== "isNotEmpty" && (to === undefined || to === ""))
			? "Say what each comparison compares with."
			: null
}

/** Whether this operator takes a number. */
export const isNumeric = (op: RuleOp): boolean =>
	op === "gt" || op === "gte" || op === "lt" || op === "lte"

const asOp = (text: string): RuleOp | undefined => RULE_OP_LIST.find((each) => each === text)

/** What is typed to compare with, as the comparison keeps it: a number for a number's operator. */
const comparedWith = (op: RuleOp, text: string): RuleComparison["to"] => {
	if (op === "isNotEmpty") {
		return undefined
	}
	return isNumeric(op) && text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text
}

const made = (group: "all" | "any", list: ReadonlyArray<RuleComparison>): RuleTest =>
	group === "all" ? { all: list } : { any: list }

/** The test after one change. A test never holds none: the last one is not removed, only emptied. */
export const editedRule = (test: RuleTest, edit: RuleEdit): RuleTest => {
	const group = "all" in test ? "all" : "any"
	const list = comparisonsOf(test)
	const set = (at: number, change: (each: RuleComparison) => RuleComparison) =>
		made(
			group,
			list.map((each, index) => (index === at ? change(each) : each)),
		)
	switch (edit._tag) {
		case "Added":
			return list.length >= COMPARISONS_MOST
				? test
				: made(group, [...list, { value: "", op: "is", to: "" }])
		case "Removed":
			return list.length <= 1
				? made(group, [{ value: "", op: "is", to: "" }])
				: made(
						group,
						list.filter((_, index) => index !== edit.at),
					)
		case "Valued":
			return set(edit.at, (each) => ({ ...each, value: edit.value }))
		case "Filled":
			return set(edit.at, (each) => ({ ...each, value: edit.text }))
		case "Compared": {
			const op = asOp(edit.op)
			return op === undefined
				? test
				: set(edit.at, (each) => {
						const { to: _was, ...rest } = each
						const to = op === "isNotEmpty" ? undefined : comparedWith(op, String(each.to ?? ""))
						return { ...rest, op, ...(to === undefined ? {} : { to }) }
					})
		}
		case "Against":
			return set(edit.at, (each) => {
				const to = comparedWith(each.op, edit.to)
				const { to: _was, ...rest } = each
				return to === undefined ? rest : { ...rest, to }
			})
		case "Grouped":
			return made(edit.group, list)
	}
}
