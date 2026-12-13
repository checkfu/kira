import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What the server nudges after a call: the pages seated on a doc, a design or a whiteboard read
// it again at once when someone edits it, not at the pulse's paced reading.

const ADA = "ada@example.com"
const MINUTE = 60_000
const ada = (at: number) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	return made
}

describe("what is nudged when a doc, a design or a whiteboard is edited", () => {
	it("names a doc each time its text is saved, a save folded into the same sitting too", () => {
		const made = board()
		const start = made.docs.create({ id: "d", title: "Notes", text: "Before." }, ada(10), "c")
		made.toNudge()
		const one = made.docs.save("d", start.body, "Draft one.", ada(MINUTE), "s1")
		assert.deepStrictEqual(made.toNudge(), ["d"])
		// asked again with nothing written since: nothing
		assert.deepStrictEqual(made.toNudge(), [])
		// the same sitting: history keeps one line for the two saves, and the pages are still told
		made.docs.save("d", one.body, "Draft two.", ada(2 * MINUTE), "s2")
		assert.strictEqual(made.history("doc", "d").filter((line) => line.field === "body").length, 1)
		assert.deepStrictEqual(made.toNudge(), ["d"])
	})

	it("names it for an edit to its blocks", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Notes", text: "Before." }, ada(10), "c")
		const read = made.docs.editBody("d", 0, [], ada(20), "r")
		made.toNudge()
		const [first] = read.items
		assert.isDefined(first)
		made.docs.editBody(
			"d",
			read.seq,
			[
				{
					id: "o1",
					item: first?.id ?? "",
					action: "set",
					slot: "content",
					before: first?.content ?? "",
					after: "After.",
				},
			],
			ada(30),
			"e",
		)
		assert.deepStrictEqual(made.toNudge(), ["d"])
	})

	it("says nothing for a read, or for a change that is not its text", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Notes", text: "Before." }, ada(10), "c")
		made.toNudge()
		made.docs.editBody("d", 0, [], ada(20), "r")
		made.docs.edit("d", "title", "Notes", "Plans", ada(30), "t")
		assert.deepStrictEqual(made.toNudge(), [])
	})

	it("names a design and a whiteboard when their canvas is edited", () => {
		const made = board()
		made.docs.create({ id: "f", kind: "design", title: "Home screen" }, ada(10), "cf")
		made.docs.create({ id: "w", kind: "whiteboard", title: "Sketches" }, ada(11), "cw")
		made.toNudge()
		made.designs.edit(
			"f",
			0,
			[
				{
					id: "o1",
					_tag: "AddLayer",
					layer: "card",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "i",
				},
			],
			ada(20),
		)
		assert.deepStrictEqual(made.toNudge(), ["f"])
		made.whiteboards.change(
			"w",
			[{ _tag: "Create", shapes: [{ id: "a", kind: "note", parent: null }] }],
			ada(30),
			"one",
		)
		assert.deepStrictEqual(made.toNudge(), ["w"])
	})
})
