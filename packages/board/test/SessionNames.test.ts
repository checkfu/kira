import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Who chose a session's title: its prompt's first line is replaced once, by a model's name for it,
// and one somebody chose never is.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const TRACE = "TypeError: undefined is not a function\n  at checkout.ts:41"

/** A board with one hosted session whose first turn has ended. */
const rested = (title = "TypeError: undefined is not a function") => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.code.host({ id: "s", title, prompt: TRACE, model: "m" }, ada(2), "s")
	assert.isEmpty(board.code.unnamed(5))
	board.code.attach("s", "run_1", ada(3), "attach")
	assert.isEmpty(board.code.unnamed(5))
	board.code.stood("s", "idle", 4)
	return board
}
const unnamed = (board: ReturnType<typeof makeBoard>) => board.code.unnamed(5).map(({ id }) => id)

describe("a session's name", () => {
	it("is asked for once, after its first turn, and is no change of anyone's", () => {
		const board = rested()
		assert.deepStrictEqual(unnamed(board), ["s"])
		const before = board.code.get("s")
		const lines = board.history("code_session", "s").length
		board.code.naming("s")
		assert.isEmpty(unnamed(board))
		board.code.named("s", "Fix checkout crash")
		const after = board.code.get("s")
		assert.strictEqual(after?.title, "Fix checkout crash")
		assert.strictEqual(after?.updatedAt, before?.updatedAt)
		assert.strictEqual(board.history("code_session", "s").length, lines)
	})

	it("somebody chose stays, however the choosing and the answer fall", () => {
		assert.isEmpty(unnamed(rested("My own name for it")))
		const board = rested()
		board.code.naming("s")
		const was = board.code.get("s")?.title ?? ""
		board.code.edit("s", "title", was, "Checkout", ada(5), "rename")
		board.code.named("s", "Fix checkout crash")
		assert.strictEqual(board.code.get("s")?.title, "Checkout")
		// put back by Undo, it is still a title somebody chose
		const renamed = board.history("code_session", "s").find(({ field }) => field === "title")
		board.undo(renamed?.seq ?? 0, ada(6), "undo")
		assert.strictEqual(board.code.get("s")?.title, was)
		assert.isEmpty(unnamed(board))
	})

	it("is not asked for a session that was put away", () => {
		const board = rested()
		board.code.edit("s", "archived", false, true, ada(5), "away")
		assert.isEmpty(unnamed(board))
	})
})
