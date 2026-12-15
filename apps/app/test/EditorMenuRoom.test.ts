import { assert, describe, it } from "vitest"
import { MENU_LEAST, menuRoom, seenSpan } from "../src/ui/uicontext/components/EditorMount.ts"

// The `/` menu goes under the line being typed, or over it, and never on it: it is no taller than
// the larger of the two. What is seen is what a phone's keyboard leaves, not the whole window.

const line = (top: number) => ({ top, bottom: top + 20 })

describe("the room the / menu has", () => {
	it("is the larger of under and over the line", () => {
		const seen = { top: 0, bottom: 470 }
		const high = menuRoom(line(100), seen)
		const low = menuRoom(line(400), seen)
		assert.strictEqual(high, 470 - 120 - 14)
		assert.strictEqual(low, 400 - 14)
	})

	it("leaves the line clear wherever it is, with a keyboard up", () => {
		const seen = { top: 0, bottom: 470 }
		for (let top = 0; top <= 450; top += 10) {
			const room = menuRoom(line(top), seen)
			assert.isTrue(top + 20 + room <= seen.bottom || top - room >= seen.top, `at ${top}`)
		}
	})

	it("is never too little to read a row in", () => {
		assert.strictEqual(menuRoom(line(40), { top: 0, bottom: 100 }), MENU_LEAST)
	})
})

describe("what is seen of the page", () => {
	it("is the window, less a keyboard over it", () => {
		assert.deepStrictEqual(seenSpan(844, null), { top: 0, bottom: 844 })
		assert.deepStrictEqual(seenSpan(844, { offsetTop: 60, height: 470, scale: 1 }), {
			top: 60,
			bottom: 530,
		})
	})

	it("is the window when the page is zoomed into: what is near is not all there is", () => {
		assert.deepStrictEqual(seenSpan(844, { offsetTop: 60, height: 400, scale: 2 }), {
			top: 0,
			bottom: 844,
		})
	})
})
