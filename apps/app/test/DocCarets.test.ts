import { assert, describe, it } from "vitest"
import { drawnCarets, pointed, present } from "../src/doc/Carets.ts"
import { personColor } from "../src/PersonColor.ts"

// Where the others on a doc are in its text, as the page keeps it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const at = (block: string, from: number, to = from) => ({
	anchor: { block, offset: from },
	focus: { block, offset: to },
})

describe("the others' carets in a doc", () => {
	it("keeps one caret a tab: a move replaces it, and two tabs of one person are two", () => {
		let carets = pointed([], { from: ADA, tab: 1, at: at("b1", 2) })
		carets = pointed(carets, { from: ADA, tab: 2, at: at("b2", 0, 4) })
		carets = pointed(carets, { from: BEN, tab: 3, at: at("b1", 7) })
		carets = pointed(carets, { from: ADA, tab: 1, at: at("b1", 5) })
		assert.deepStrictEqual(
			carets.map((caret) => [caret.tab, caret.from, caret.range.focus.offset]),
			[
				[2, ADA, 4],
				[3, BEN, 7],
				[1, ADA, 5],
			],
		)
	})

	it("takes a tab's caret away when it points nowhere, or sends what is not a place in the text", () => {
		const carets = pointed([], { from: ADA, tab: 1, at: at("b1", 2) })
		assert.deepStrictEqual(pointed(carets, { from: ADA, tab: 1, at: null }), [])
		// another page's own shape (a canvas's point) is no caret here
		assert.deepStrictEqual(pointed(carets, { from: ADA, tab: 1, at: { layer: "l1", x: 3 } }), [])
		assert.deepStrictEqual(pointed(carets, { from: BEN, tab: 2, at: "words" }), carets)
	})

	it("drops the carets of someone who is no longer here", () => {
		let carets = pointed([], { from: ADA, tab: 1, at: at("b1", 2) })
		carets = pointed(carets, { from: BEN, tab: 2, at: at("b1", 3) })
		assert.deepStrictEqual(
			present(carets, [BEN]).map((caret) => caret.from),
			[BEN],
		)
	})

	it("draws each in its person's color, which they keep, under their name", () => {
		const carets = pointed(pointed([], { from: ADA, tab: 1, at: at("b1", 2) }), {
			from: ADA,
			tab: 2,
			at: at("b2", 1),
		})
		const shown = drawnCarets(carets, (email) => (email === ADA ? "Ada Lovelace" : email))
		assert.deepStrictEqual(
			shown.map((caret) => [caret.id, caret.name]),
			[
				["1", "Ada Lovelace"],
				["2", "Ada Lovelace"],
			],
		)
		assert.strictEqual(shown[0]?.color, shown[1]?.color)
		assert.notStrictEqual(personColor(ADA), personColor(BEN))
	})
})
