import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { toolKeys } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { WHITEBOARD_SHAPES } from "../src/ui/uicontext/components/whiteboard/keys.ts"
import {
	customColors,
	gridFor,
	PALETTE_KEYS,
	QUICK_PICKS,
	shadesOf,
} from "../src/ui/uicontext/components/whiteboard/palette.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// Every color a shape can take: quick picks in the panel, and behind the color it has now the whole
// palette, a hex field, and the board's own colors.

const box = (id: string, stroke: string, fill?: string): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 80,
	h: 40,
	strokes: [{ id: `${id}-s`, color: stroke }],
	...(fill !== undefined && { fills: [{ id: `${id}-f`, color: fill }] }),
})
const note: Shape = {
	id: "n",
	kind: "sticky",
	name: "n",
	parent: null,
	x: 200,
	y: 0,
	w: 80,
	h: 80,
	fills: [{ id: "n-f", color: "#FFEC99" }],
}

const TheBoard = Html.component({
	name: "TheBoard",
	model: Schema.Struct({ shown: Schema.NullOr(Schema.String), asked: Schema.Int }),
	message: Schema.TaggedStruct("Showed", { id: Schema.String }),
}).make({
	init: () => ({ shown: null, asked: 0 }),
	update: ($, { id }) =>
		$.evolve({ shown: `${id}:${$.model.asked + 1}`, asked: $.model.asked + 1 }),
	view: (h, m) =>
		h.div.children(
			["a", "n"].map((id) =>
				h.button
					.key(id)
					.attrs({ type: "button" })
					.on("click", { _tag: "Showed" as const, id })
					.children(`Pick ${id}`),
			),
			Board(h, {
				key: "board",
				props: {
					id: "w",
					label: "Colors",
					shapes: [box("a", "#1E1E1E"), box("b", "#123456"), note],
					mark: 1,
					sending: false,
					peers: [],
					pins: [],
					shown: m.shown,
					locked: false,
					prefix: "t",
				},
			}),
		),
})

const button = (name: string) => HtmlLocator.role("button", { name })
const group = (name: string) => HtmlLocator.role("group", { name })
const inColors = (name: string) => Locator.inside(group("Colors"), button(name))
const picked = (name: string) =>
	inColors(name).pipe(Locator.and(Locator.attr("aria-pressed", "true")))

describe("the palette", () => {
	it("offers five quick picks for each row", () => {
		assert.deepStrictEqual(
			QUICK_PICKS.stroke.map((each) => each.color),
			["#1E1E1E", "#E03131", "#2F9E44", "#1971C2", "#F08C00"],
		)
		assert.deepStrictEqual(
			QUICK_PICKS.background.map((each) => each.color),
			[null, "#FFC9C9", "#B2F2BB", "#A5D8FF", "#FFEC99"],
		)
		assert.strictEqual(QUICK_PICKS.note.length, 5)
	})

	it("has fifteen for a background, and no way to lose a line or a note", () => {
		assert.strictEqual(gridFor("background").length, 15)
		for (const slot of ["stroke", "note"] as const) {
			assert.strictEqual(gridFor(slot).length, 14)
			assert.isTrue(gridFor(slot).every((each) => each.color !== null))
		}
	})

	it("gives the five shades of a hue, and none of a color outside them", () => {
		assert.deepStrictEqual(
			shadesOf("#e03131").map((each) => each.color),
			["#FFF5F5", "#FFC9C9", "#FF8787", "#FA5252", "#E03131"],
		)
		assert.deepStrictEqual(shadesOf("#123456"), [])
		assert.deepStrictEqual(shadesOf(null), [])
	})

	it("gathers the board's own colors, the most used first, five at most", () => {
		const own = ["#010101", "#020202", "#020202", "#030303", "#040404", "#050505", "#060606"]
		const shapes = [...own, "#E03131"].map((color, n) => box(`s${n}`, color))
		const found = customColors(shapes, "stroke")
		assert.strictEqual(found.length, 5)
		assert.strictEqual(found[0], "#020202")
		assert.notInclude(found, "#E03131")
		assert.deepStrictEqual(customColors(shapes, "background"), [])
	})

	it("has the keys S and G, which pick no tool and are on the keys sheet", () => {
		assert.isUndefined(toolKeys["s"])
		assert.strictEqual(toolKeys["n"], "sticky")
		for (const { key } of PALETTE_KEYS) {
			assert.isTrue(
				WHITEBOARD_SHAPES.some((entry) => entry.keys.includes(key)),
				key,
			)
		}
	})
})

describe("a row's colors", () => {
	it("open with S for the stroke, and put any of them on what is picked", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, {})
			yield* page.click(button("Pick a"))
			yield* page.expect(group("Colors")).toBeAbsent()
			yield* page.press("s")
			yield* TestHost.settle
			yield* page.expect(picked("Black")).toExist()
			// the board's own color is offered too
			yield* page
				.expect(Locator.inside(group("Most used custom colors"), button("#123456")))
				.toExist()
			yield* page.click(inColors("Grape"))
			yield* TestHost.settle
			yield* page.expect(picked("Grape")).toExist()
			// its shades come with it, and one of them can be had
			yield* page.click(button("Grape, shade 3"))
			yield* TestHost.settle
			yield* page
				.expect(button("Grape, shade 3").pipe(Locator.and(Locator.attr("aria-pressed", "true"))))
				.toExist()
			yield* page.press("s")
			yield* TestHost.settle
			yield* page.expect(group("Colors")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("open with G for the background, and for a note's color where there is no background", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, {})
			yield* page.click(button("Pick a"))
			yield* page.press("g")
			yield* TestHost.settle
			yield* page.expect(picked("Transparent")).toExist()
			yield* page.click(button("Pick n"))
			yield* TestHost.settle
			yield* page.expect(group("Colors")).toBeAbsent()
			yield* page.press("g")
			yield* TestHost.settle
			yield* page.expect(picked("Yellow")).toExist()
			yield* page.expect(inColors("Transparent")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("take a typed hex", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, {})
			yield* page.click(button("Pick a"))
			yield* page.press("g")
			yield* TestHost.settle
			const hex = HtmlLocator.role("textbox", { name: "Hex" })
			yield* page.type(hex, "abcdef")
			yield* page.fire(hex, "blur", {})
			yield* TestHost.settle
			yield* page.expect(hex).toHaveValue("ABCDEF")
			yield* page
				.expect(Locator.inside(group("Most used custom colors"), button("#ABCDEF")))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
