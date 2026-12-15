import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, describe, it, vi } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { forgetMeasures } from "../src/ui/uicontext/components/canvas/Measure.ts"
import { sketchFonts } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// SEEN: an ellipse kept 191 tall was drawn 227 tall each time its board was opened. Its words were
// measured in a wider font until the board's own had come; the ellipse grew to hold them, and was
// not put back when the font came. A shape only ever grows to its words, so it has to be fitted
// again from what the board keeps.

const shapes: ReadonlyArray<Shape> = [
	{ id: "a", kind: "ellipse", name: "Step", parent: null, x: 0, y: 0, w: 160, h: 191 },
	{
		id: "t",
		kind: "text",
		name: "Label",
		parent: "a",
		x: 0,
		y: 0,
		w: 10,
		h: 10,
		text: "A fairly long label that should wrap inside the box",
		font: {
			family: sketchFonts.hand,
			size: 20,
			weight: 400,
			lineHeight: 1.25,
			letterSpacing: 0,
			align: "center",
		},
	},
]

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: Schema.TaggedStruct("Nothing", {}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Board(h, {
			key: "board",
			props: {
				id: "w",
				label: "Steps",
				shapes,
				mark: 1,
				sending: false,
				peers: [],
				pins: [],
				shown: null,
				locked: false,
				prefix: "t",
			},
		}),
})

const drawn = (style: RegExp) =>
	Locator.attr("data-shape", "a").pipe(Locator.and(Locator.attr("style", style)))

afterEach(() => {
	vi.unstubAllGlobals()
	forgetMeasures()
})

describe("a board opened before its fonts have come", () => {
	it("draws a shape as tall as it is kept once they have", async () => {
		// the font that stands in is wider than the board's own
		let letter = 12
		const fonts = Object.assign(new EventTarget(), { load: () => Promise.resolve([]) })
		const pen = { font: "", measureText: (words: string) => ({ width: words.length * letter }) }
		vi.stubGlobal("document", { fonts, createElement: () => ({ getContext: () => pen }) })
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* TestHost.settle
			// in the stand-in the words take more lines than the shape has room for
			yield* page.expect(drawn(/height:191px/u)).toBeAbsent()
			letter = 8
			fonts.dispatchEvent(new Event("loadingdone"))
			yield* TestHost.settle
			yield* page.expect(drawn(/height:191px/u)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
