import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { memory } from "./sqlite.ts"

describe("what a run's session is known to have spent", () => {
	it("is the most ever read of it, in that run alone", () => {
		const { runSpends } = makeBoard(memory())
		assert.strictEqual(runSpends.most("r1", "s1", 150), 150)
		assert.strictEqual(runSpends.most("r1", "s1", 0), 150)
		assert.strictEqual(runSpends.most("r1", "s1", 170), 170)
		assert.strictEqual(runSpends.most("r1", "s2", 5), 5)
		assert.strictEqual(runSpends.most("r2", "s1", 0), 0)
	})
})
