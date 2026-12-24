import { assert, describe, it } from "vitest"
import type { Canvas, Layer } from "../src/Canvas.ts"
import { componentName, layerReact } from "../src/CanvasReact.ts"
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
	tokens: new Map([["brand", { name: "brand", value: "#112233", deleted: false }]]),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
})

const CARD = layer("card", "Pricing card", {
	styles: new Map([
		["display", "flex"],
		["background-color", "var(--brand)"],
		["-webkit-line-clamp", "2"],
	]),
})

describe("a layer as a React component", () => {
	it("is a component named after the layer, its styles as objects, its tokens as variables", () => {
		const drawn = canvas([
			CARD,
			layer("title", "", {
				kind: "text",
				parent: "card",
				place: "i",
				content: "Hello there",
				styles: new Map([["font-size", "20px"]]),
			}),
			layer("logo", "Logo", {
				kind: "image",
				parent: "card",
				place: "j",
				content: "/api/files/file_a1",
			}),
			layer("note", "", {
				kind: "text",
				parent: "card",
				place: "k",
				content: "{a} < b & c",
				hidden: true,
			}),
			layer("icon", "", {
				kind: "vector",
				parent: "card",
				place: "l",
				content: '<svg viewBox="0 0 1 1"></svg>',
			}),
			layer("empty", "", { parent: "card", place: "m" }),
			layer("gone", "Gone", { parent: "card", place: "n", deleted: true }),
		])
		assert.strictEqual(
			layerReact(drawn, CARD, "https://kira.example"),
			[
				"export function PricingCard() {",
				"  return (",
				'    <div style={{ "--brand": "#112233", display: "flex", backgroundColor: "var(--brand)", WebkitLineClamp: "2", fontFamily: "Inter, system-ui, sans-serif", fontSize: "14px", lineHeight: "1.5", color: "#111111" }}>',
				'      <div style={{ fontSize: "20px" }}>Hello there</div>',
				'      <img alt="Logo" src="https://kira.example/api/files/file_a1" />',
				'      <div hidden>{"{a} < b & c"}</div>',
				String.raw`      <div dangerouslySetInnerHTML={{ __html: "<svg viewBox=\"0 0 1 1\" style=\"display: block\"></svg>" }} />`,
				"      <div />",
				"    </div>",
				"  )",
				"}",
				"",
			].join("\n"),
		)
	})

	it("names a component from any name", () => {
		assert.strictEqual(componentName("Pricing card"), "PricingCard")
		assert.strictEqual(componentName("hero/v2 – dark"), "HeroV2Dark")
		assert.strictEqual(componentName("2 columns"), "Layer2Columns")
		assert.strictEqual(componentName(""), "Layer")
		assert.strictEqual(componentName("✨"), "Layer")
	})

	it("draws an instance as its component", () => {
		const drawn = canvas([
			layer("btn", "Button", { component: true, styles: new Map([["padding-top", "8px"]]) }),
			layer("label", "", { kind: "text", parent: "btn", content: "Buy" }),
			layer("copy", "Buy button", { master: "btn", place: "j" }),
		])
		const copy = drawn.layers.get("copy")
		assert.include(copy === undefined ? "" : layerReact(drawn, copy), "<div>Buy</div>")
	})
})
