import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, describe, it, vi } from "vitest"
import { forgetMeasures } from "../src/ui/uicontext/components/canvas/Measure.ts"
import { sketchFonts } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { styles } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// SEEN: a text kept before its words could be measured — a box of its own, no `textBox` — drew
// its words wrapped past the box it keeps, and the words drawn below the box were beyond every
// press: the board drew what it would not take (W4). A kept text draws its words inside the box
// it owns, until it is typed in or sized and its box follows its words again.

const shapes: ReadonlyArray<Shape> = [
	{
		id: "t",
		kind: "text",
		name: "Words",
		parent: null,
		x: 0,
		y: 0,
		w: 24,
		h: 24,
		text: "Words far longer than the box they were kept in",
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
				label: "Words",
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

const clip = String(sx(styles.keptWords).class ?? "")
	.split(/\s+/u)
	.filter((one) => one !== "")

const drawn = Locator.make("the kept text's words, inside the box it keeps", (root) =>
	Locator.all(root, Locator.tag("p").pipe(Locator.inside(Locator.attr("data-shape", "t")))).filter(
		(node) => {
			const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
			return clip.every((one) => has.has(one))
		},
	),
)
afterEach(() => {
	vi.unstubAllGlobals()
	forgetMeasures()
})

describe("a text kept before its words could be measured", () => {
	it("draws its words no further than the box it keeps", async () => {
		// the font that stands in measures as an average letter does
		const fonts = Object.assign(new EventTarget(), { load: () => Promise.resolve([]) })
		const pen = { font: "", measureText: (words: string) => ({ width: words.length * 10 }) }
		vi.stubGlobal("document", { fonts, createElement: () => ({ getContext: () => pen }) })
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(drawn).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
