import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	Condition,
	holdsCondition,
	OPERATORS,
	OPERATORS_FOR,
	OPERATOR_WORDS,
	operatorOf,
	takesValue,
} from "../src/Conditions.ts"
import type { Row } from "../src/Conditions.ts"

// KIR-325: the conditions an event trigger asks: more operators than is / has / has not, each read
// by the one function the engine, the save-time check and the builder share.

const issue: Row = {
	title: "Login fails on Safari",
	priority: 2,
	status: "in_progress",
	labels: '["l_bug","l_ui"]',
	assignee: null,
	done: 0,
	notes: "",
	by: "ada@example.com",
	by_kind: "person",
}
const was: Row = { status: "todo", priority: 3 }

const holds = (condition: Condition, row: Row | undefined = issue, before?: Row) =>
	holdsCondition(row, condition, before)

describe("a condition's operators", () => {
	it("keeps the three that came first as they were, and decodes old shapes", () => {
		const decode = Schema.decodeUnknownSync(Condition)
		assert.deepStrictEqual(decode({ field: "status", is: "done" }), { field: "status", is: "done" })
		assert.deepStrictEqual(decode({ field: "labels", has: "l_bug" }), {
			field: "labels",
			has: "l_bug",
		})
		assert.deepStrictEqual(decode({ field: "labels", hasNot: "l_x" }), {
			field: "labels",
			hasNot: "l_x",
		})
		assert.isTrue(holds({ field: "status", is: "in_progress" }))
		assert.isFalse(holds({ field: "status", is: "done" }))
		assert.isTrue(holds({ field: "labels", has: "l_bug" }))
		assert.isTrue(holds({ field: "labels", hasNot: "l_x" }))
		assert.isTrue(holds({ field: "done", is: false }))
		assert.isFalse(holds({ field: "done", is: true }))
	})

	it("says is not, which a missing field satisfies", () => {
		assert.isTrue(holds({ field: "status", isNot: "done" }))
		assert.isFalse(holds({ field: "status", isNot: "in_progress" }))
		assert.isTrue(holds({ field: "nope", isNot: "x" }))
	})

	it("reads text: contains, does not contain, starts with, whatever the case", () => {
		assert.isTrue(holds({ field: "title", contains: "safari" }))
		assert.isFalse(holds({ field: "title", contains: "firefox" }))
		assert.isTrue(holds({ field: "title", notContains: "firefox" }))
		assert.isFalse(holds({ field: "title", notContains: "LOGIN" }))
		assert.isTrue(holds({ field: "title", startsWith: "login" }))
		assert.isFalse(holds({ field: "title", startsWith: "fails" }))
		// nothing contains anything, and nothing "starts with"
		assert.isFalse(holds({ field: "assignee", contains: "a" }))
		assert.isTrue(holds({ field: "assignee", notContains: "a" }))
		assert.isFalse(holds({ field: "assignee", startsWith: "a" }))
	})

	it("compares numbers, as a number or as the text of one, and never text", () => {
		assert.isTrue(holds({ field: "priority", gt: 1 }))
		assert.isFalse(holds({ field: "priority", gt: 2 }))
		assert.isTrue(holds({ field: "priority", gte: 2 }))
		assert.isTrue(holds({ field: "priority", lt: "3" }))
		assert.isFalse(holds({ field: "priority", lt: 2 }))
		assert.isTrue(holds({ field: "priority", lte: 2 }))
		// text is not a number; a field that is nothing compares with nothing
		assert.isFalse(holds({ field: "title", gt: 1 }))
		assert.isFalse(holds({ field: "assignee", gte: 0 }))
		assert.isFalse(holds({ field: "priority", gt: "many" }))
		assert.isTrue(holds({ field: "stars", lt: 5 }, { stars: "3" }))
	})

	it("asks whether a field is empty: no value, no words, a list with nothing in it", () => {
		assert.isTrue(holds({ field: "assignee", isEmpty: true }))
		assert.isTrue(holds({ field: "notes", isEmpty: true }))
		assert.isTrue(holds({ field: "nope", isEmpty: true }))
		assert.isTrue(holds({ field: "labels", isEmpty: true }, { labels: "[]" }))
		assert.isFalse(holds({ field: "labels", isEmpty: true }))
		assert.isTrue(holds({ field: "labels", isNotEmpty: true }))
		assert.isFalse(holds({ field: "title", isNotEmpty: true }, { title: "" }))
		// zero is a value
		assert.isTrue(holds({ field: "done", isNotEmpty: true }))
	})

	it("asks whether a field is one of a few values", () => {
		assert.isTrue(holds({ field: "status", in: ["todo", "in_progress"] }))
		assert.isFalse(holds({ field: "status", in: ["todo", "done"] }))
		assert.isFalse(holds({ field: "status", in: [] }))
		assert.isTrue(holds({ field: "done", in: [false] }))
	})

	it("reads was.<field> from the record as it was, and by and by_kind as who changed it", () => {
		assert.isTrue(holds({ field: "was.status", is: "todo" }, issue, was))
		assert.isFalse(holds({ field: "was.status", is: "in_progress" }, issue, was))
		assert.isTrue(holds({ field: "was.priority", gt: 2 }, issue, was))
		// with no record from before there is nothing to compare: it is not that, and it is empty
		assert.isFalse(holds({ field: "was.status", is: "todo" }))
		assert.isTrue(holds({ field: "was.status", isNot: "todo" }))
		assert.isTrue(holds({ field: "was.status", isEmpty: true }))
		assert.isTrue(holds({ field: "by_kind", is: "person" }))
		assert.isTrue(holds({ field: "by", is: "ada@example.com" }))
		assert.isFalse(holds({ field: "by_kind", in: ["agent", "system"] }))
	})

	it("the example: changed from In progress to Done, by a person, with priority at least High", () => {
		const after: Row = { status: "done", priority: 1, by_kind: "person" }
		const before: Row = { status: "in_progress", priority: 1 }
		const all: ReadonlyArray<Condition> = [
			{ field: "was.status", is: "in_progress" },
			{ field: "status", is: "done" },
			{ field: "by_kind", is: "person" },
			{ field: "priority", lte: 1 },
		]
		assert.isTrue(all.every((each) => holds(each, after, before)))
		assert.isFalse(all.every((each) => holds(each, { ...after, by_kind: "agent" }, before)))
	})
})

describe("the operators on offer", () => {
	it("are all and only the ones the schema decodes, each said in words", () => {
		const decode = Schema.decodeUnknownSync(Condition)
		const examples = [
			{ field: "f", is: "x" },
			{ field: "f", isNot: "x" },
			{ field: "f", has: "x" },
			{ field: "f", hasNot: "x" },
			{ field: "f", contains: "x" },
			{ field: "f", notContains: "x" },
			{ field: "f", startsWith: "x" },
			{ field: "f", gt: 1 },
			{ field: "f", gte: 1 },
			{ field: "f", lt: 1 },
			{ field: "f", lte: 1 },
			{ field: "f", isEmpty: true },
			{ field: "f", isNotEmpty: true },
			{ field: "f", in: ["x"] },
		] satisfies ReadonlyArray<Condition>
		assert.deepStrictEqual(
			examples.map((each) => operatorOf(decode(each))),
			[...OPERATORS],
		)
		for (const operator of OPERATORS) {
			assert.isString(OPERATOR_WORDS[operator])
		}
		assert.throws(() => decode({ field: "f", matches: "x" }))
	})

	it("fit what a column keeps: no more or less than on text, no contains on a number, a list has or has not", () => {
		assert.isFalse(OPERATORS_FOR.text.includes("gt"))
		assert.isFalse(OPERATORS_FOR.number.includes("contains"))
		assert.isFalse(OPERATORS_FOR.flag.includes("isEmpty"))
		assert.deepStrictEqual(OPERATORS_FOR.list, ["has", "hasNot", "isEmpty", "isNotEmpty"])
		for (const operators of Object.values(OPERATORS_FOR)) {
			for (const operator of operators) {
				assert.include(OPERATORS, operator)
			}
		}
		assert.isFalse(takesValue("isEmpty"))
		assert.isTrue(takesValue("in"))
	})
})
