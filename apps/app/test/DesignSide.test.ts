import { assert, describe, it } from "vitest"
import { closed, openComment, opening, shown, Side, toggled } from "../src/design/Side.ts"

// What a design shows beside its canvas: each move from each state.

const none = Side.Comments({ open: null })
const one = Side.Comments({ open: "c1" })

describe("what is beside a design's canvas", () => {
	it("goes between the inspector and the comments, none open", () => {
		assert.deepStrictEqual(toggled(Side.Inspector()), none)
		assert.deepStrictEqual(toggled(none), Side.Inspector())
		assert.deepStrictEqual(toggled(one), Side.Inspector())
	})

	it("opens a comment, showing the comments whatever was there", () => {
		assert.deepStrictEqual(opening("c1"), one)
	})

	it("lets the open comment go and keeps the comments", () => {
		assert.deepStrictEqual(closed(one), none)
		assert.deepStrictEqual(closed(none), none)
		assert.deepStrictEqual(closed(Side.Inspector()), Side.Inspector())
	})

	it("shows the comments, keeping the one open", () => {
		assert.deepStrictEqual(shown(Side.Inspector()), none)
		assert.deepStrictEqual(shown(one), one)
	})

	it("says which comment is open", () => {
		assert.strictEqual(openComment(one), "c1")
		assert.strictEqual(openComment(none), null)
		assert.strictEqual(openComment(Side.Inspector()), null)
	})
})
