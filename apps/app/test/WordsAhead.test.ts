import { assert, describe, it } from "vitest"
import { NOTHING_AHEAD, wordsAhead } from "../src/design/WordsAhead.ts"

// A slow computer: the click that puts a text down, keys at once, and only later the page's own
// turns, which take the tool away, say a text is being written in, and give it the caret.

/** What the slow page's stage says of itself. */
interface SlowStage {
	armed: boolean
	writing: string | null
	refused: string | null
}

const slow = () => {
	const stage: SlowStage = { armed: true, writing: null, refused: null }
	const ahead = wordsAhead({
		armed: () => stage.armed,
		writing: () => stage.writing,
		refused: () => stage.refused,
	})
	const press = (
		key: string,
		held: {
			readonly metaKey?: boolean
			readonly ctrlKey?: boolean
			readonly altKey?: boolean
		} = {},
	) =>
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
	const hears = (layer = "new") => {
		stage.armed = false
		stage.writing = layer
	}
	/** The page has heard it, and no text comes of it. */
	const refuses = () => {
		stage.refused = "1"
	}
	const arms = () => {
		stage.armed = true
	}
	const rests = () => {
		stage.armed = false
		stage.writing = null
	}
	return { ahead, press, type, arms, hears, refuses, rests }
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
		assert.deepStrictEqual(ahead.opened("new"), { words: "hello vor", ended: false })
		// open: the keys are its own
		assert.isFalse(type("x")[0])
	})

	it("are kept for a text already there from its double click on", () => {
		const { ahead, press, type, hears, rests } = slow()
		rests()
		ahead.asked("new")
		// nothing on the stage says a text is opening yet
		assert.notInclude(type("ab"), false)
		hears()
		assert.notInclude(type("c"), false)
		assert.deepStrictEqual(ahead.opened("new"), { words: "abc", ended: false })
		ahead.closed("new")
		rests()
		assert.isFalse(press("v"))
	})

	it("let the keys go at the next press when a text asked for never opens", () => {
		const { ahead, press, type, rests } = slow()
		rests()
		ahead.asked("new")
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
		assert.deepStrictEqual(ahead.opened("new"), { words: "ab", ended: false })
	})

	it("are kept for a text added or opened another way than by the click", () => {
		const { ahead, type, hears } = slow()
		hears()
		type("front")
		assert.deepStrictEqual(ahead.opened("new"), { words: "front", ended: false })
	})

	it("have their lines, and lose a letter to Backspace", () => {
		const { ahead, press, type } = slow()
		ahead.putDown()
		type("onf")
		press("Backspace")
		press("e")
		press("Enter")
		type("two")
		assert.deepStrictEqual(ahead.opened("new"), { words: "one\ntwo", ended: false })
	})

	it("end at Escape: the text takes them and closes, and the next key is a tool's again", () => {
		const { ahead, press, type, hears } = slow()
		ahead.putDown()
		type("q")
		hears()
		assert.isTrue(press("Escape"))
		assert.isFalse(press("v"))
		assert.deepStrictEqual(ahead.opened("new"), { words: "q", ended: true })
	})

	it("leave the keys with ⌘, and those that write nothing, to the page", () => {
		const { ahead, press } = slow()
		ahead.putDown()
		assert.isFalse(press("z", { metaKey: true }))
		assert.isFalse(press("ArrowLeft"))
		assert.deepStrictEqual(ahead.opened("new"), NOTHING_AHEAD)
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
		done.ahead.opened("new")
		done.ahead.closed("new")
		done.rests()
		assert.isFalse(done.press("v"))
		// the next text starts with none of the last one's
		done.arms()
		done.ahead.putDown()
		done.type("b")
		assert.deepStrictEqual(done.ahead.opened("new"), { words: "b", ended: false })
	})

	it("are not taken with only the tool in hand", () => {
		const { press } = slow()
		assert.isFalse(press("v"))
	})

	// SEEN in review: clicked before the design was read, no text came and the tool stayed in hand.
	// Every letter, Enter and Escape was kept for it until the next click
	it("let the keys go when the click is refused with the tool still in hand", () => {
		const { ahead, press, type, refuses } = slow()
		ahead.putDown()
		type("a")
		refuses()
		assert.isFalse(press("v"))
		assert.isFalse(press("Escape"))
		// the next click has its own
		ahead.putDown()
		type("b")
		assert.deepStrictEqual(ahead.opened("new"), { words: "b", ended: false })
	})

	it("let the keys go when the page opens no text for a double click", () => {
		const { ahead, press, rests, refuses } = slow()
		rests()
		ahead.asked("in an instance's instance")
		assert.isTrue(press("a"))
		refuses()
		assert.isFalse(press("v"))
		assert.isFalse(press("Escape"))
	})

	it("never go to another text than the one they were typed for", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		type("first")
		hears("first")
		// a press on a menu, and from it another text is opened before the first was
		ahead.pressed()
		hears("other")
		assert.deepStrictEqual(ahead.opened("other"), NOTHING_AHEAD)
	})

	it("are each text's own when another is double-clicked while the first waits", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		type("first")
		ahead.pressed()
		ahead.asked("other")
		type("sec")
		// the first opens after all, late: it has its words, and the keys stay the other's
		hears("first")
		assert.deepStrictEqual(ahead.opened("first"), { words: "first", ended: false })
		type("ond")
		ahead.closed("first")
		hears("other")
		assert.deepStrictEqual(ahead.opened("other"), { words: "second", ended: false })
	})

	it("stay through a second press on a page that has not heard the first", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		type("on")
		// the stage still shows the tool in hand: the page makes nothing of this press
		ahead.pressed()
		ahead.putDown()
		type("e")
		hears()
		assert.deepStrictEqual(ahead.opened("new"), { words: "one", ended: false })
	})

	it("are all kept when the text that waits is itself double-clicked", () => {
		const { ahead, type, hears } = slow()
		ahead.putDown()
		type("on")
		hears()
		ahead.asked("new")
		type("e")
		assert.deepStrictEqual(ahead.opened("new"), { words: "one", ended: false })
	})

	it("have the characters of any keyboard, whole", () => {
		const { ahead, press } = slow()
		ahead.putDown()
		for (const key of ["é", "😀", "👍", "n\u0308"]) {
			assert.isTrue(press(key))
		}
		// Option on a Mac, and AltGr elsewhere, write characters
		assert.isTrue(press("@", { altKey: true }))
		assert.isTrue(press("€", { altKey: true, ctrlKey: true }))
		press("😀")
		press("Backspace")
		// a command, and a key that has only begun a character
		assert.isFalse(press("f", { altKey: true }))
		assert.isFalse(press("@", { ctrlKey: true }))
		assert.isFalse(press("Dead"))
		assert.deepStrictEqual(ahead.opened("new"), { words: "é😀👍n\u0308@€", ended: false })
	})
})
