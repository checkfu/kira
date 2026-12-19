import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)

describe("the words of a search", () => {
	it("may hold a NUL, which ends a string to the index: each list answers, and finds the rest", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada)
		board.projects.create({ id: "p", title: "Launch plan" }, ada, "p")
		board.issues.file({ id: "a", title: "Write the plan" }, ada, "a")
		board.docs.create({ id: "d", title: "The plan", text: "Hello" }, ada, "d")
		board.messages.post({ id: "m", homeType: "issue", home: "a", body: "A plan" }, ada, "m")
		const page = { take: 5 }
		for (const text of ["pl\0an", "plan\0", "\0plan", "\0", "plan \0\0\0"]) {
			const asked = JSON.stringify(text)
			assert.doesNotThrow(() => board.issues.list({ text }, page), undefined, asked)
			assert.doesNotThrow(() => board.projects.list({ text }, page), undefined, asked)
			assert.doesNotThrow(() => board.docs.list({ text }), undefined, asked)
			assert.doesNotThrow(() => board.messages.find(text, 5, ADA), undefined, asked)
		}
		assert.deepStrictEqual(
			board.issues.list({ text: "plan\0" }, page).entries.map((each) => each.id),
			["a"],
		)
	})

	it("find a project by the words of its description, as an issue is, and as they change (KIR-1078)", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada)
		board.projects.create({ id: "p", title: "Launch", description: "Ship it this week" }, ada, "p")
		const found = (text: string) =>
			board.projects.list({ text }, { take: 5 }).entries.map((each) => each.id)
		assert.deepStrictEqual(found("Ship it"), ["p"])
		board.projects.edit("p", "description", "Ship it this week", "Hold the doors", ada, "e")
		assert.deepStrictEqual(
			[found("Ship it"), found("the doors"), found("Launch")],
			[[], ["p"], ["p"]],
		)
	})
})
