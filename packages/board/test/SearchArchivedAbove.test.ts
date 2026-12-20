import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

// SEEN (KIR-1370): Search listed a doc archived along with its parent untagged, as if live, while a
// doc archived by itself was tagged "Archived"
describe("search, for a doc put away by an archive above it", () => {
	it("finds it archived, and ranks it below a live one", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "p", title: "Parent" }, person(ADA, 2), "c-p")
		board.docs.create({ id: "c", title: "Grandchild notes" }, person(ADA, 3), "c-c")
		board.docs.edit("c", "home", null, "doc:p", person(ADA, 4), "m-c")
		board.docs.create(
			{ id: "w", kind: "whiteboard", title: "Grandchild board" },
			person(ADA, 5),
			"c-w",
		)
		board.docs.edit("w", "home", null, "doc:c", person(ADA, 6), "m-w")
		board.docs.create({ id: "l", title: "Grandchild live" }, person(ADA, 7), "c-l")
		board.docs.edit("p", "archived", false, true, person(ADA, 8), "a-p")
		assert.deepStrictEqual(
			board.search("Grandchild", 10, ADA).docs.map((doc) => [doc.id, doc.archived]),
			[
				["l", false],
				["w", true],
				["c", true],
			],
		)
	})
})
