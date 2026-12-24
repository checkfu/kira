import { assert, describe, it } from "vitest"
import type { Canvas, Layer } from "../src/Canvas.ts"
import { outlineOf } from "../src/CanvasOutline.ts"
import { FIRST_PAGE } from "../src/Designs.ts"

const layer = (id: string, name: string, extra: Partial<Layer> = {}): Layer => ({
	id,
	kind: "frame",
	name,
	content: "",
	parent: null,
	page: FIRST_PAGE,
	place: "i",
	deleted: false,
	hidden: false,
	opening: false,
	props: [],
	source: null,
	locked: false,
	component: false,
	master: null,
	around: false,
	styles: new Map(),
	textStyle: null,
	link: null,
	guides: null,
	parts: new Map(),
	given: new Map(),
	...extra,
})

const canvas = (layers: ReadonlyArray<Layer>): Canvas => ({
	pages: new Map(),
	layers: new Map(layers.map((one) => [one.id, one])),
	tokens: new Map(),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
})

const DRAWN = canvas([
	layer("card", "Card", { component: true }),
	layer("head", "", { parent: "card", place: "i" }),
	layer("title", "", { kind: "text", parent: "head", place: "i", content: "Hello\n  there" }),
	layer("long", "", { kind: "text", parent: "head", place: "j", content: "x".repeat(50) }),
	layer("logo", "Logo", { kind: "image", parent: "card", place: "j", hidden: true, locked: true }),
	layer("gone", "Gone", { parent: "card", place: "k", deleted: true }),
	layer("other", "Elsewhere", { page: "page-2" }),
	layer("copy", "Card copy", { master: "card", place: "j" }),
])

describe("a page as an outline", () => {
	it("lists each layer under its frame, in order, with its kind, name or words, id and marks", () => {
		assert.strictEqual(
			outlineOf(DRAWN, FIRST_PAGE, 4),
			[
				"frame Card #card (component)",
				"  frame #head",
				'    text "Hello there" #title',
				`    text "${"x".repeat(40)}…" #long`,
				"  image Logo #logo (hidden, locked)",
				// an instance is one line: what it is drawn with is its component's, listed there
				"frame Card copy #copy (instance of #card)",
			].join("\n"),
		)
	})

	it("past its depth says how many layers a frame holds", () => {
		assert.strictEqual(
			outlineOf(
				canvas([...DRAWN.layers.values()].filter((each) => each.id !== "copy")),
				FIRST_PAGE,
				2,
			),
			[
				"frame Card #card (component)",
				"  frame #head: 2 layers inside",
				"  image Logo #logo (hidden, locked)",
			].join("\n"),
		)
		assert.strictEqual(
			outlineOf(
				canvas([...DRAWN.layers.values()].filter((each) => each.id !== "copy")),
				FIRST_PAGE,
				0,
			),
			"frame Card #card (component): 4 layers inside",
		)
		assert.strictEqual(outlineOf(DRAWN, "page-2"), "frame Elsewhere #other")
		assert.strictEqual(outlineOf(DRAWN, "nowhere"), "")
		// a long outline stops, and says how many lines it left out
		assert.strictEqual(
			outlineOf(DRAWN, FIRST_PAGE, 4, 2),
			["frame Card #card (component)", "  frame #head", "… and 4 more lines"].join("\n"),
		)
	})
})
