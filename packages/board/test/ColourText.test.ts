import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { apply, applyAll, checkStyle, empty } from "../src/Canvas.ts"
import type { Layer, Op } from "../src/Canvas.ts"
import { pageHtml } from "../src/CanvasHtml.ts"
import { COLOUR_PROPS, drawnStyles, isColourText, NOT_A_COLOUR } from "../src/ColourText.ts"
import { FIRST_PAGE, whyRefused } from "../src/Designs.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What may be written where a color goes: a gradient, a url or a stray word there draws nothing,
// so the engine turns it away, in the same words the inspector's field says it in.

const GRADIENT = "radial-gradient(circle, #ff0000, #0000ff)"

describe("a color's text", () => {
	it("is a hex, a name, a color function, a token, or one of CSS's own words", () => {
		for (const text of [
			"#fff",
			"#FFFF",
			"#3b82f6",
			"#3b82f680",
			"tomato",
			"Transparent",
			"currentColor",
			"inherit",
			"rgb(59 130 246)",
			"rgba(0, 0, 0, 0.5)",
			"hsl(210 40% 98% / 50%)",
			"oklch(62% 0.19 250)",
			"color(display-p3 1 0 0)",
			"color-mix(in srgb, red 40%, var(--brand))",
			"light-dark(#fff, #000)",
			"var(--brand)",
			"var(--brand, #fff)",
		]) {
			assert.isTrue(isColourText(text), text)
		}
	})

	it("is none of a gradient, a url, a stray word, a second value or nothing", () => {
		for (const text of [
			GRADIENT,
			"linear-gradient(90deg, #f00, #00f)",
			'url("/api/files/x")',
			"banana",
			"red blue",
			"#12",
			"#ggg",
			"rgb(",
			"red; color: blue",
			"",
			"  ",
		]) {
			assert.isFalse(isColourText(text), text)
		}
	})

	it("is asked of the properties that are one color, and of no other", () => {
		assert.isTrue(COLOUR_PROPS.has("background-color"))
		assert.isTrue(COLOUR_PROPS.has("color"))
		assert.isTrue(COLOUR_PROPS.has("border-left-color"))
		assert.isFalse(COLOUR_PROPS.has("background-image"))
		assert.isFalse(COLOUR_PROPS.has("box-shadow"))
	})
})

describe("the engine", () => {
	const frame: Op = { id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "5" }
	const card: Op = {
		id: "2",
		_tag: "AddLayer",
		layer: "card",
		kind: "frame",
		home: { page: "p" },
		place: "5",
	}
	const base = applyAll(empty, [frame, card]).canvas

	it("takes a color where a color goes, and a gradient where a gradient does", () => {
		assert.isTrue(checkStyle("background-color", "#ff6347"))
		assert.isTrue(checkStyle("color", "var(--ink)"))
		assert.isTrue(checkStyle("background-image", GRADIENT))
		assert.isFalse(checkStyle("background-color", GRADIENT))
		assert.isFalse(checkStyle("color", "linear-gradient(#f00, #00f)"))
		assert.isFalse(checkStyle("border-top-color", "banana"))
	})

	it("refuses a gradient set as a color, as one thing: not a color", () => {
		const set = (prop: string, value: string) =>
			apply(base, { id: "3", _tag: "SetStyle", layer: "card", prop, value })
		assert.strictEqual(set("background-color", GRADIENT).outcome, "NotAColour")
		assert.strictEqual(set("color", "banana").outcome, "NotAColour")
		assert.strictEqual(set("background-color", "#ff6347").outcome, "applied")
		// what is no color's property keeps its own rule
		assert.strictEqual(set("background-image", GRADIENT).outcome, "applied")
		assert.strictEqual(set("not-a-property", "red").outcome, "BadStyle")
		// and a layer that is added with one is not added
		const added = apply(base, {
			id: "4",
			_tag: "AddLayer",
			layer: "b",
			kind: "frame",
			home: { parent: "card" },
			place: "5",
			styles: { "background-color": GRADIENT },
		})
		assert.strictEqual(added.outcome, "NotAColour")
	})

	it("says it in one set of words, which the inspector's field says too", () => {
		assert.strictEqual(whyRefused("NotAColour"), NOT_A_COLOUR)
		assert.match(NOT_A_COLOUR, /not a color/u)
	})

	it("leaves out of what is drawn a color's property that holds no color, and keeps the rest as written", () => {
		const held = { "background-color": GRADIENT, color: "#111111", width: "10px" }
		assert.deepStrictEqual(drawnStyles(held), { color: "#111111", width: "10px" })
		// nothing to leave out: the same styles come back
		const clean = { color: "red" }
		assert.strictEqual(drawnStyles(clean), clean)
	})

	it("draws a color that is no color as nothing, never as the text", () => {
		const card = base.layers.get("card")
		if (card === undefined) {
			throw new Error("the card is not there")
		}
		const held: Layer = {
			...card,
			styles: new Map([
				["background-color", GRADIENT],
				["color", "#111111"],
			]),
		}
		const text = pageHtml({ ...base, layers: new Map([["card", held]]) }, "p")
		assert.notInclude(text, "radial-gradient")
		assert.include(text, "#111111")
	})
})

describe("a design's door", () => {
	it("turns the same text away from an agent, in the same words, and changes nothing", () => {
		const made = makeBoard(memory())
		const ada = (at: number) => person("ada@example.com", at)
		made.people.join("ada@example.com", "Ada", ada(1))
		made.docs.create({ id: "f", kind: "design", title: "Home" }, ada(10), "c")
		made.designs.change(
			"f",
			[
				{
					id: "a",
					_tag: "AddLayer",
					layer: "card",
					kind: "frame",
					home: { page: FIRST_PAGE },
					place: "5",
				},
			],
			ada(11),
			"k1",
		)
		const words = (work: () => void): string => {
			try {
				work()
			} catch (error) {
				assert.isTrue(isRefused(error))
				return isRefused(error) ? error.message : ""
			}
			return "not refused"
		}
		assert.strictEqual(
			words(() =>
				made.designs.change(
					"f",
					[{ id: "b", _tag: "SetStyle", layer: "card", prop: "background-color", value: GRADIENT }],
					ada(12),
					"k2",
				),
			),
			NOT_A_COLOUR,
		)
		const card = made.designs.edit("f", 0, [], ada(13)).layers.find((each) => each.id === "card")
		assert.isUndefined(card?.styles["background-color"])
	})
})
