import { assert, describe, it } from "vitest"
import type { Canvas, Layer } from "../src/Canvas.ts"
import { readStyles } from "../src/CanvasHtml.ts"
import { classesOf, layerTailwind } from "../src/CanvasTailwind.ts"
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

const canvas = (
	layers: ReadonlyArray<Layer>,
	tokens: Readonly<Record<string, string>>,
): Canvas => ({
	pages: new Map(),
	layers: new Map(layers.map((one) => [one.id, one])),
	tokens: new Map(
		Object.entries(tokens).map(([name, value]) => [name, { name, value, deleted: false }]),
	),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
})

const styles = (text: string) => readStyles(text, () => true).styles
const classes = (text: string, ...theme: ReadonlyArray<string>) =>
	classesOf(styles(text), new Set(theme)).classes.join(" ")

// SEEN: 99 sets of styles like these, built by Tailwind 4.3 and compared in a browser with the same
// styles written inline: every computed style was the same, but for a shadow's empty parts and an
// edge with no style, which neither draws
describe("a layer in Tailwind's classes", () => {
	it("is a component whose theme and variables come with it", () => {
		const card = layer("card", "Pricing card", {
			styles: styles(
				"display: flex; flex-direction: column; gap: 8px; padding: 16px; width: 390px; border-radius: 12px; background: var(--color-brand); box-shadow: 0 1px 2px rgb(0 0 0 / 0.1); border: 1px solid var(--edge)",
			),
		})
		const drawn = canvas(
			[
				card,
				layer("title", "", {
					kind: "text",
					parent: "card",
					content: "Hello",
					styles: styles("font-size: 20px; line-height: 1.2; color: #ffffff"),
				}),
				layer("photo", "Photo", {
					kind: "image",
					parent: "card",
					place: "j",
					content: "/api/files/file_a1",
					styles: styles("width: 40px; height: 40px"),
				}),
			],
			{ "color-brand": "#112233", edge: "var(--ink)", ink: "#000000", unused: "#ff0000" },
		)
		assert.strictEqual(
			layerTailwind(drawn, card, "https://kira.example"),
			[
				'/* Add to your CSS, after @import "tailwindcss":',
				"@theme {",
				"  --color-brand: #112233;",
				"}",
				"*/",
				"export function PricingCard() {",
				"  return (",
				'    <div className="flex flex-col gap-2 w-[390px] p-4 bg-brand rounded-xl border border-(--edge) shadow-[0_1px_2px_rgb(0_0_0_/_0.1)] font-[family-name:Inter,system-ui,sans-serif] [--edge:var(--ink)] [--ink:#000000]">',
				'      <div className="text-xl leading-[1.2] text-white">Hello</div>',
				'      <img alt="Photo" src="https://kira.example/api/files/file_a1" className="size-10 max-w-none" />',
				"    </div>",
				"  )",
				"}",
				"",
			].join("\n"),
		)
	})

	it("says equal sides once, a step of the scale by name, and any other value as it is", () => {
		assert.strictEqual(classes("padding: 8px 16px"), "px-4 py-2")
		assert.strictEqual(classes("padding: 5px 8px 8px 8px"), "px-2 pt-[5px] pb-2")
		assert.strictEqual(classes("margin: -8px auto 0 1px"), "-mt-2 mr-auto mb-0 ml-px")
		assert.strictEqual(classes("inset: 0"), "inset-0")
		assert.strictEqual(classes("border-radius: 8px 8px 0 0"), "rounded-t-lg rounded-b-none")
		assert.strictEqual(classes("flex: 1"), "flex-1")
		assert.strictEqual(
			classes("width: 50%; height: calc(100% - 2px)"),
			"w-1/2 h-[calc(100%_-_2px)]",
		)
	})

	it("draws an edge by its width only where one style is drawn", () => {
		assert.strictEqual(
			classes("border: 2px dashed red"),
			"border-dashed border-2 border-[color:red]",
		)
		assert.strictEqual(classes("border-bottom: 1px solid #d4d4d8"), "border-b border-b-[#d4d4d8]")
		assert.strictEqual(classes("border: none"), "")
		assert.strictEqual(
			classes("border-top: 1px solid red; border-left: 3px dotted blue"),
			"[border-top-width:1px] [border-top-style:solid] [border-top-color:red] [border-left-width:3px] [border-left-style:dotted] [border-left-color:blue]",
		)
	})

	it("names a token by the theme only where the theme has it", () => {
		assert.strictEqual(classes("color: var(--color-brand)", "color-brand"), "text-brand")
		assert.strictEqual(classes("color: var(--color-brand)"), "text-(--color-brand)")
		// text-base is a size
		assert.strictEqual(classes("color: var(--color-base)", "color-base"), "text-(--color-base)")
		assert.strictEqual(classes("font-size: var(--big)"), "text-(length:--big)")
	})

	it("names a token of any kind by the theme, and a value by Tailwind's name only where that is still it", () => {
		const theme = [
			"spacing-4",
			"container-page",
			"radius-card",
			"text-title",
			"text-lg",
			"font-body",
			"font-weight-bold",
			"leading-tall",
			"tracking-wide",
			"opacity-50",
		]
		assert.strictEqual(
			classes(
				"row-gap: var(--spacing-4); column-gap: var(--spacing-4); padding-left: 16px; max-width: var(--container-page)",
				...theme,
			),
			// the theme's 4 is not 16px any more
			"gap-4 max-w-page pl-[16px]",
		)
		assert.strictEqual(
			classes(
				"opacity: var(--opacity-50); font-family: var(--font-body); font-size: var(--text-title); font-weight: var(--font-weight-bold)",
				...theme,
			),
			"opacity-50 font-body text-title font-bold",
		)
		assert.strictEqual(
			classes(
				"opacity: 0.5; line-height: var(--leading-tall); font-weight: 700; letter-spacing: 0.025em",
				...theme,
			),
			"opacity-[0.5] leading-tall font-[700] tracking-[0.025em]",
		)
		// a name two kinds have, or that a class of another sort has, says neither
		assert.strictEqual(
			classes(
				"font-size: var(--text-brand); color: var(--color-brand)",
				"text-brand",
				"color-brand",
			),
			"text-(length:--text-brand) text-(--color-brand)",
		)
		assert.strictEqual(
			classes("font-size: var(--text-center)", "text-center"),
			"text-(length:--text-center)",
		)
		assert.strictEqual(classes("font-size: var(--text-lg)", ...theme), "text-(length:--text-lg)")
	})

	it("a named text size sets a line height, so it waits for one", () => {
		assert.strictEqual(classes("font-size: 20px"), "text-[20px]")
		assert.strictEqual(classes("font-size: 20px; line-height: 28px"), "text-xl leading-7")
	})

	it("writes a property with no utility in brackets, and keeps as a style what no class holds", () => {
		assert.strictEqual(
			classes(`transform: skewX(4deg); font-feature-settings: "tnum"`),
			"[transform:skewX(4deg)] [font-feature-settings:'tnum']",
		)
		assert.strictEqual(
			classes(`background-image: url("/api/files/file_a1"); clip-path: polygon(0 0, 100% 0)`),
			"bg-[url('/api/files/file_a1')] [clip-path:polygon(0_0,100%_0)]",
		)
		const mixed = classesOf(styles(`font-family: "My_Font", 'Other'`))
		assert.deepStrictEqual([mixed.classes, mixed.styles.size], [[], 1])
	})

	it("eases as CSS says it does, a curve of the theme's by its name", () => {
		assert.strictEqual(
			classes("transition: background-color 150ms ease-out"),
			"transition-[background-color] duration-150 ease-[ease-out] delay-0",
		)
		assert.strictEqual(
			classes("transition-property: all; transition-duration: 0.2s"),
			"transition-all duration-[0.2s] ease-[ease]",
		)
		assert.strictEqual(
			classes("transition: opacity 1s var(--ease-soft) 20ms", "ease-soft"),
			"transition-[opacity] duration-[1s] ease-soft delay-20",
		)
	})
})
