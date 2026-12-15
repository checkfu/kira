import { assert, describe, it } from "vitest"
import { NOTHING_AHEAD, wordsAhead } from "../src/design/WordsAhead.ts"

// A slow computer: the click that puts a text down, keys at once, and only later the page's own
// turns, which take the tool away, say a text is being written in, and give it the caret.

const slow = () => {
	const stage = { armed: true, writing: false }
	const ahead = wordsAhead({ armed: () => stage.armed, writing: () => stage.writing })
	const press = (key: string, held: { readonly metaKey?: boolean } = {}) =>
		ahead.keeps({
			key,
			metaKey: false,
			ctrlKey: false,
			altKey: false,
			isComposing: false,
			...held,
		})
	const type = (words: string) => Array.from(words, (key) => press(key))
	/** The page has heard the click: the tool is put away and a text is on its way. */
	const hears = () => {
		stage.armed = false
		stage.writing = true
	}
	const arms = () => {
		stage.armed = true
	}
	const rests = () => {
		stage.armed = false
		stage.writing = false
	}
	return { ahead, press, type, arms, hears, rests }
}

describe("words typed for a text before it is open", () => {
	it("are all there when it opens, from the click on", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		// before the page has heard the click: none of them may reach a tool
		assert.notInclude(type("hel"), false)
		hears()
		// while the board makes it, and while it is drawn with no caret yet
		assert.notInclude(type("lo vor"), false)
		assert.deepStrictEqual(ahead.opened(), { words: "hello vor", ended: false })
		// open: the keys are its own
		assert.isFalse(type("x")[0])
	})

	it("are kept for a text already there from its double click on", () => {
		const { ahead, press, type, hears, rests } = slow()
		rests()
		ahead.asked()
		// nothing on the stage says a text is opening yet
		assert.notInclude(type("ab"), false)
		hears()
		assert.notInclude(type("c"), false)
		assert.deepStrictEqual(ahead.opened(), { words: "abc", ended: false })
		ahead.closed()
		rests()
		assert.isFalse(press("v"))
	})

	it("let the keys go at the next press when a text asked for never opens", () => {
		const { ahead, press, type, rests } = slow()
		rests()
		ahead.asked()
		type("a")
		ahead.pressed()
		assert.isFalse(press("v"))
	})

	it("stay a new text's through a press elsewhere while it waits", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		type("a")
		hears()
		ahead.pressed()
		type("b")
		assert.deepStrictEqual(ahead.opened(), { words: "ab", ended: false })
	})

	it("are kept for a text added or opened another way than by the click", () => {
		const { ahead, type, hears } = slow()
		hears()
		type("front")
		assert.deepStrictEqual(ahead.opened(), { words: "front", ended: false })
	})

	it("have their lines, and lose a letter to Backspace", () => {
		const { ahead, press, type } = slow()
		ahead.putDown()
		type("onf")
		press("Backspace")
		press("e")
		press("Enter")
		type("two")
		assert.deepStrictEqual(ahead.opened(), { words: "one\ntwo", ended: false })
	})

	it("end at Escape: the text takes them and closes, and the next key is a tool's again", () => {
		const { ahead, press, type, hears } = slow()
		ahead.putDown()
		type("q")
		hears()
		assert.isTrue(press("Escape"))
		assert.isFalse(press("v"))
		assert.deepStrictEqual(ahead.opened(), { words: "q", ended: true })
	})

	it("leave the keys with ⌘, and those that write nothing, to the page", () => {
		const { ahead, press } = slow()
		ahead.putDown()
		assert.isFalse(press("z", { metaKey: true }))
		assert.isFalse(press("ArrowLeft"))
		assert.deepStrictEqual(ahead.opened(), NOTHING_AHEAD)
	})

	it("let the keys go when no text comes of the click, and once the text is gone", () => {
		const refused = slow()
		refused.ahead.putDown()
		refused.type("a")
		refused.rests()
		assert.isFalse(refused.press("v"))

		const done = slow()
		done.ahead.putDown()
		done.hears()
		done.ahead.opened()
		done.ahead.closed()
		done.rests()
		assert.isFalse(done.press("v"))
		// the next text starts with none of the last one's
		done.arms()
		done.ahead.putDown()
		done.type("b")
		assert.deepStrictEqual(done.ahead.opened(), { words: "b", ended: false })
	})

	it("are not taken with only the tool in hand", () => {
		const { press } = slow()
		assert.isFalse(press("v"))
	})
})
