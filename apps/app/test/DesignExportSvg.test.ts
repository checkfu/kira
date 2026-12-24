import { assert, describe, it } from "vitest"
import { svgSaid } from "../src/design/CopyAs.ts"
import { notesOf, standIns, svgOf } from "../src/design/ExportSvg.ts"
import type { Computed, Exported, Laid, Piece } from "../src/design/ExportSvg.ts"

// A layer as an SVG of its own shapes and words, from how a browser laid it out. That a browser
// draws the two alike is seen by the path "a frame saved as an SVG is drawn as the frame is".

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

const laid = (
	name: string,
	box: Laid["box"],
	styles: Computed,
	more: Partial<Laid> = {},
): Laid => ({
	id: name,
	name,
	box,
	turn: undefined,
	styles,
	holds: { _tag: "Layers", layers: [] },
	...more,
})

const exported = (layer: Laid, sizes: Exported["sizes"] = new Map()): Exported => ({
	layer,
	around: [],
	cut: layer.box,
	sizes,
})

/** What is drawn, without the SVG's own tag, title and definitions. */
const drawn = (layer: Laid, sizes?: Exported["sizes"]) =>
	svgOf(exported(layer, sizes), new Map(), "")
		.replace(/^<svg[^>]*><title>[^<]*<\/title>/u, "")
		.replace(/<defs>.*<\/defs>/u, "")
		.replace(/<\/svg>$/u, "")
const defined = (layer: Laid, sizes?: Exported["sizes"]) =>
	/<defs>(.*)<\/defs>/u.exec(svgOf(exported(layer, sizes), new Map(), ""))?.[1] ?? ""

const bordered = (width: string, color: string): Computed =>
	Object.fromEntries(
		["top", "right", "bottom", "left"].flatMap((side) => [
			[`border-${side}-width`, width],
			[`border-${side}-style`, "solid"],
			[`border-${side}-color`, color],
		]),
	)
const rounded = (by: string): Computed =>
	Object.fromEntries(
		["top-left", "top-right", "bottom-right", "bottom-left"].map((corner) => [
			`border-${corner}-radius`,
			by,
		]),
	)

const TYPE: Computed = {
	"font-family": "Inter, sans-serif",
	"font-size": "16px",
	"font-weight": "400",
	"-webkit-text-fill-color": "rgb(17, 17, 17)",
}
const piece = (text: string, from: number, baseline: number, more: Partial<Piece> = {}): Piece => ({
	text,
	from,
	to: from + 40,
	baseline,
	fromRight: false,
	lines: "",
	styles: TYPE,
	...more,
})
const words = (...pieces: ReadonlyArray<Piece>): Laid["holds"] => ({
	_tag: "Words",
	pieces,
	cut: false,
})

describe("a layer as an SVG", () => {
	it("is drawn inside the turns of what holds it, the outermost first", () => {
		const layer = laid("Box", at(0, 0, 10, 10), { "background-color": "rgb(255, 0, 0)" })
		const svg = svgOf({ ...exported(layer), around: ["rotate(10)", "rotate(20)"] }, new Map(), "")
		assert.match(svg, /<g transform="rotate\(10\)"><g transform="rotate\(20\)"><(?:rect|path)/u)
	})

	it("is one rect for a frame with round corners, a fill and a border, the border inside it", () => {
		assert.strictEqual(
			drawn(
				laid("Card", at(0, 0, 100, 60), {
					"background-color": "rgb(255, 0, 0)",
					...bordered("2px", "rgb(0, 0, 255)"),
					...rounded("8px"),
				}),
			),
			'<rect x="1" y="1" width="98" height="58" rx="7" fill="#FF0000" stroke="#0000FF" stroke-width="2"/>',
		)
	})

	it("draws borders that differ each on its own side", () => {
		const svg = drawn(
			laid("Row", at(0, 0, 100, 60), {
				"border-bottom-width": "1px",
				"border-bottom-style": "solid",
				"border-bottom-color": "rgb(0, 0, 0)",
			}),
		)
		assert.strictEqual(
			svg,
			'<path d="M0 0H100V60H0V0ZM0 0H100V59H0V0Z" fill-rule="evenodd" fill="#000000"/>',
		)
	})

	it("runs a gradient as CSS does, corner to corner of an angle, and fades without a gray", () => {
		const defs = defined(
			laid("Sky", at(0, 0, 100, 50), {
				"background-image": "linear-gradient(90deg, rgb(255, 0, 0) 0%, rgba(0, 0, 0, 0) 100%)",
			}),
		)
		assert.include(defs, 'x1="0" y1="25" x2="100" y2="25"')
		assert.include(defs, '<stop offset="0" stop-color="#FF0000"/>')
		assert.include(defs, '<stop offset="1" stop-color="#FF0000" stop-opacity="0"/>')
	})

	it("writes each line of words once, a run drawn its own way in a tspan of its own", () => {
		const bold = { ...TYPE, "font-weight": "700" }
		const svg = drawn(
			laid(
				"Words",
				at(0, 0, 200, 50),
				{},
				{
					holds: words(
						piece("Buy <now>", 0, 18),
						piece(" & save", 40, 18, { styles: bold }),
						piece("today", 0, 42, { lines: "underline" }),
					),
				},
			),
		)
		assert.match(
			svg,
			/^<text y="18" xml:space="preserve"><tspan x="0" [^>]*>Buy &lt;now&gt;<\/tspan><tspan x="40" [^>]*font-weight="700"[^>]*> &amp; save<\/tspan><\/text>/u,
		)
		assert.match(svg, /<text x="0" y="42" [^>]*text-decoration="underline"[^>]*>today<\/text>$/u)
		assert.notInclude(svg, "foreignObject")
	})

	it("turns, fades and cuts a layer with all that is in it", () => {
		const svg = drawn(
			laid(
				"Box",
				at(10, 10, 50, 50),
				{ opacity: "0.5", "overflow-x": "hidden" },
				{
					turn: "matrix(0 1 -1 0 70 0)",
					holds: {
						_tag: "Layers",
						layers: [laid("In", at(20, 20, 90, 10), { "background-color": "rgb(0, 0, 0)" })],
					},
				},
			),
		)
		assert.match(
			svg,
			/^<g transform="matrix\(0 1 -1 0 70 0\)" opacity="0.5"><g clip-path="url\(#kira-1\)"><rect x="20" [^>]*\/><\/g><\/g>$/u,
		)
	})

	it("puts a drawing in as it is, with names no other drawing has", () => {
		const mark = (id: string): Laid =>
			laid(
				id,
				at(0, 0, 24, 24),
				{},
				{
					holds: {
						_tag: "Drawing",
						markup:
							'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><defs><linearGradient id="a"/></defs><path fill="url(#a)" d="M0 0"/></svg>',
					},
				},
			)
		const holds = { _tag: "Layers" as const, layers: [mark("one"), mark("two")] }
		const svg = svgOf(exported(laid("Two", at(0, 0, 48, 24), {}, { holds })), new Map(), "")
		assert.include(svg, '<svg x="0" y="0" width="24" height="24" viewBox="0 0 12 12">')
		assert.include(svg, 'id="d1-a"')
		assert.include(svg, "url(#d2-a)")
	})

	it("cuts a picture that covers its box to the box", () => {
		const src = "data:image/png;base64,AAAA"
		const svg = drawn(
			laid(
				"Photo",
				at(0, 0, 100, 100),
				{ "object-fit": "cover", "object-position": "50% 50%" },
				{
					holds: { _tag: "Picture", src },
				},
			),
			new Map([[src, { width: 200, height: 100 }]]),
		)
		assert.match(
			svg,
			/^<image x="-50" y="0" width="200" height="100" preserveAspectRatio="none" href="data:image\/png;base64,AAAA" clip-path="[^"]+"\/>$/u,
		)
	})

	it("has a picture only of what an SVG can't say, and names it", () => {
		const label = laid("Label", at(0, 0, 40, 20), {}, { holds: words(piece("Hi", 0, 15)) })
		const dial = laid(
			"Dial",
			at(0, 0, 100, 100),
			{ "background-image": "conic-gradient(rgb(0, 0, 0), rgb(255, 255, 255))" },
			{ holds: { _tag: "Layers", layers: [label] } },
		)
		const field = laid("Email", at(0, 100, 100, 20), {}, { holds: { _tag: "Control" } })
		const glass = laid("Glass", at(0, 0, 9, 9), { "backdrop-filter": "blur(8px)" })
		const page = exported(
			laid(
				"Page",
				at(0, 0, 100, 120),
				{},
				{
					holds: { _tag: "Layers", layers: [dial, field, glass] },
				},
			),
		)
		assert.deepStrictEqual(standIns(page), [
			{ id: "Dial", of: "box", past: 0 },
			{ id: "Email", of: "whole", past: 0 },
		])
		assert.deepStrictEqual(notesOf(page), { pictures: ["Dial", "Email"], behind: ["Glass"] })
		const svg = svgOf(page, new Map([["Dial", "data:image/png;base64,DIAL"]]), "")
		// its words are words still, over the picture of its box
		assert.match(svg, /href="data:image\/png;base64,DIAL"\/><text [^>]*>Hi<\/text>/u)
		assert.strictEqual(
			svgSaid(notesOf(page)),
			"Dial and Email are pictures in the SVG, which can't draw them as shapes. Glass may look different: few apps blur or blend what is behind a layer in an SVG.",
		)
		assert.isUndefined(svgSaid({ pictures: [], behind: [] }))
	})
})
