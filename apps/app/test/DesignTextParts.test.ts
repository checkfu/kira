import type { Layer } from "../src/design/StageTypes.ts"
import { assert, describe, it } from "vitest"
import { Mode, partPicked, wordsTyped } from "../src/design/Mode.ts"
import { divided, marked, shownAs, typedIn, wordsTypedIn } from "../src/design/TextParts.ts"
import { MARK_KEYS } from "../src/design/TextTyping.ts"

// Type and color set on part of a text: where an edit goes, and what the inspector shows of it.

const title: Layer = {
	id: "title",
	kind: "text",
	page: null,
	parent: "card",
	place: "i",
	name: "",
	content: "Hello world",
	deleted: false,
	hidden: false,
	locked: false,
	component: false,
	opening: false,
	master: null,
	around: false,
	styles: { color: "#000000", "font-size": "20px" },
	textStyle: null,
	link: null,
}
const RED = { from: 6, to: 11, styles: { color: "#ff0000" } }
const rich: Layer = { ...title, runs: [RED] }
const set = (prop: string, value: string | null, layer = "title") => ({
	_tag: "SetStyle" as const,
	layer,
	prop,
	value,
})
/** The title being typed in, with the letters from one to another picked. */
const typing = (layer: Layer, from: number, to: number) =>
	typedIn(partPicked(Mode.Typing({ layer: "title" }), "title", { from, to }), [layer])

describe("type and color set while words of a text are picked", () => {
	it("goes on those words, and what they can't have of their own on the text", () => {
		assert.deepStrictEqual(
			divided(
				[set("color", "#ff0000"), set("text-align", "center")],
				[title],
				typing(title, 6, 11),
			),
			{
				sent: [set("text-align", "center")],
				rich: { content: "Hello world", runs: [RED] },
			},
		)
		// given the text's own color again, they are drawn as the rest
		assert.deepStrictEqual(divided([set("color", "#000000")], [rich], typing(rich, 5, 11)), {
			sent: [],
			rich: { content: "Hello world" },
		})
	})

	it("goes on the whole text with only the caret in it or every word picked, over what they had", () => {
		assert.isNull(typing(rich, 0, 11)?.part)
		assert.deepStrictEqual(divided([set("color", "#00ff00")], [rich], typing(rich, 3, 3)), {
			sent: [set("color", "#00ff00")],
			rich: { content: "Hello world" },
		})
		assert.deepStrictEqual(divided([set("color", "#00ff00")], [rich], null).sent, [
			set("color", "#00ff00"),
			{ _tag: "SetLayer", layer: "title", slot: "content", value: "Hello world" },
		])
		// a size says nothing of a color
		assert.deepStrictEqual(divided([set("font-size", "30px")], [rich], null).sent, [
			set("font-size", "30px"),
		])
	})

	it("is on the words as typed so far", () => {
		const mode = partPicked(
			wordsTyped(Mode.Typing({ layer: "title" }), "title", "Hello all"),
			"title",
			{ from: 6, to: 9 },
		)
		assert.deepStrictEqual(divided([set("color", "red")], [title], typedIn(mode, [title])).rich, {
			content: "Hello all",
			runs: [{ from: 6, to: 9, styles: { color: "red" } }],
		})
	})

	it("is not for a text an instance has its own words for", () => {
		assert.isNull(typedIn(Mode.Typing({ layer: "one~title" }), [{ ...title, id: "one~title" }]))
	})
})

describe("words typed in a text", () => {
	it("draw a line broken in them, whatever the text was made of", () => {
		const words = { _tag: "SetLayer", layer: "title", slot: "content", value: "one\ntwo" } as const
		assert.deepStrictEqual(wordsTypedIn(title, { content: "one\ntwo" }), [
			words,
			set("white-space", "pre-wrap"),
		])
		const onOne = { ...title, styles: { ...title.styles, "white-space": "nowrap" } }
		assert.deepStrictEqual(wordsTypedIn(onOne, { content: "one\ntwo" }), [
			words,
			set("white-space", "pre"),
		])
		const keeps = { ...title, styles: { ...title.styles, "white-space": "pre-line" } }
		assert.deepStrictEqual(wordsTypedIn(keeps, { content: "one\ntwo" }), [words])
		assert.lengthOf(wordsTypedIn(title, { content: "one two" }), 1)
	})
})

describe("bold, italic and underline on the words picked", () => {
	it("have their keys while a text is typed in", () => {
		assert.deepStrictEqual([...MARK_KEYS.keys()], ["b", "i", "u"])
	})

	it("are put on until every word has them, then taken off", () => {
		const bold: Layer = {
			...title,
			runs: [{ from: 0, to: 5, styles: { "font-weight": "700" } }],
		}
		const on = (from: number, to: number) => {
			const typed = typing(bold, from, to)
			assert.isNotNull(typed)
			return typed === null ? undefined : marked(typed, "bold")
		}
		assert.deepStrictEqual(on(0, 5), ["font-weight", "400"])
		assert.deepStrictEqual(on(0, 8), ["font-weight", "700"])
	})
})

describe("a text's type in the inspector", () => {
	it("is the picked words', and is mixed where they differ", () => {
		const whole = shownAs(rich, null)
		assert.deepStrictEqual([...whole.mixed], ["color"])
		assert.isUndefined(whole.layer.styles["color"])
		assert.strictEqual(whole.layer.styles["font-size"], "20px")
		const word = shownAs(rich, typing(rich, 7, 9))
		assert.strictEqual(word.mixed.size, 0)
		assert.strictEqual(word.layer.styles["color"], "#ff0000")
	})
})
