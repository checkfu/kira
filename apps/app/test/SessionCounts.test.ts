import { assert, describe, it } from "vitest"
import { countsOf } from "../src/bots/parts.ts"

// A bot's session says how many changes it made, then how many are kept and how many undone.

const counted = (changes: number, standing: number) => countsOf({ changes, standing })

describe("a session's changes, counted", () => {
	it("says how many are kept and how many undone, after the total", () => {
		assert.strictEqual(counted(86, 84), "86 changes: 84 kept, 2 undone")
	})

	it("says all kept, or all undone, when every one is", () => {
		assert.strictEqual(counted(86, 86), "86 changes, all kept")
		assert.strictEqual(counted(3, 0), "3 changes, all undone")
		assert.strictEqual(counted(1, 1), "1 change, kept")
		assert.strictEqual(counted(1, 0), "1 change, undone")
	})
})
