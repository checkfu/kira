import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { fromHtml, layerHtml, pageHtml, readStyles, stillMarkup } from "../src/CanvasHtml.ts"
import type { Drawn } from "../src/CanvasHtml.ts"

// A canvas out as HTML, and HTML in as layers.

const built = (ops: ReadonlyArray<Op>): Canvas => {
	let canvas = empty
	for (const op of ops) {
		const result = apply(canvas, op)
		assert.strictEqual(result.outcome, "applied", JSON.stringify(op))
		canvas = result.canvas
	}
	return canvas
}

const card = built([
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
	{
		id: "2",
		_tag: "AddLayer",
		layer: "card",
		kind: "frame",
		home: { page: "p" },
		place: "i",
		name: 'The "card"',
		styles: { display: "flex", "row-gap": "8px" },
	},
	{
		id: "3",
		_tag: "AddLayer",
		layer: "title",
		kind: "text",
		home: { parent: "card" },
		place: "i",
		content: "Fish & <chips>",
		styles: { color: "red" },
	},
	{
		id: "4",
		_tag: "AddLayer",
		layer: "empty",
		kind: "frame",
		home: { parent: "card" },
		place: "j",
	},
])

/** A drawn layer as a line a test can read: kind, name, words, styles, and what is in it. */
const told = (layer: Drawn): string => {
	const styles = [...layer.styles].map(([prop, value]) => `${prop}:${value}`).join(";")
	const inside = layer.inside.length === 0 ? "" : ` [${layer.inside.map(told).join(", ")}]`
	return `${layer.kind}(${[layer.name, layer.content, styles].filter((part) => part !== "").join("|")})${inside}`
}

const drawn = (html: string): ReadonlyArray<string> => {
	const read = fromHtml(html)
	assert.isObject(read, String(read))
	return typeof read === "string" ? [] : read.layers.map(told)
}

describe("a canvas as HTML", () => {
	it("draws a break in the words as one, and leaves a text's own say on it alone", () => {
		const spaces = (html: string) => {
			const got = fromHtml(`<div>${html}</div>`)
			return typeof got === "string"
				? []
				: got.layers.flatMap((each) => each.inside.map((text) => text.styles.get("white-space")))
		}
		assert.deepStrictEqual(spaces("<p>one<br>two</p><p>one two</p>"), ["pre-wrap", undefined])
		assert.deepStrictEqual(spaces(`<p style="white-space:pre-line">one<br>two</p>`), ["pre-line"])
	})

	it("defines the file's tokens on what it writes out, and a copy names them as the canvas does", () => {
		const tokened = built([
			{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
			{ id: "2", _tag: "SetToken", token: "brand", value: "#3355ff" },
			{ id: "3", _tag: "SetToken", token: "gone", value: "1px" },
			{ id: "4", _tag: "SetToken", token: "gone", value: null },
			{
				id: "5",
				_tag: "AddLayer",
				layer: "card",
				kind: "frame",
				home: { page: "p" },
				place: "i",
				styles: { color: "var(--brand)" },
			},
		])
		const layer = tokened.layers.get("card")
		assert.ok(layer !== undefined)
		assert.include(
			layerHtml(tokened, layer, { tokens: true }),
			'style="--brand: #3355ff; color: var(--brand)"',
		)
		assert.include(layerHtml(tokened, layer), 'style="color: var(--brand)"')
		assert.include(pageHtml(tokened, "p"), "--brand: #3355ff")
		// read back in, a definition is no style of a layer, and is not named as left out
		assert.deepStrictEqual(readStyles("--brand: #3355ff; color: var(--brand)"), {
			styles: new Map([["color", "var(--brand)"]]),
			left: [],
		})
	})

	it("writes a layer as one element with its styles, and the layers in it inside", () => {
		assert.strictEqual(
			pageHtml(card, "p"),
			[
				'<div data-layer="card" data-kind="frame" data-name="The &quot;card&quot;" style="display: flex; row-gap: 8px">',
				'  <div data-layer="title" data-kind="text" style="color: red">Fish &amp; &lt;chips&gt;</div>',
				'  <div data-layer="empty" data-kind="frame"></div>',
				"</div>",
			].join("\n"),
		)
	})

	it("reads back what it wrote: the same kinds, names, words and styles", () => {
		const layer = card.layers.get("card")
		assert.isDefined(layer)
		assert.deepStrictEqual(layer === undefined ? [] : drawn(layerHtml(card, layer)), [
			'frame(The "card"|display:flex;row-gap:8px) [text(Fish & <chips>|color:red), frame()]',
		])
	})
})

describe("HTML as layers", () => {
	it("makes a frame of an element that holds elements, and a text of one that holds words", () => {
		assert.deepStrictEqual(
			drawn(
				`<div style="display:flex"><h1>Title</h1><p style="color: #333">Some <br>words</p></div>`,
			),
			[
				"frame(display:flex) [text(Title|font-size:32px;font-weight:700), text(Some\nwords|color:#333;white-space:pre-wrap)]",
			],
		)
	})

	// SEEN by a newcomer: a pasted card listed as "frame", "h2", "p", where a text made with the tool
	// is listed by its words. A text keeps a name only if it was given one; a frame keeps its tag
	it("names a text only by a name it was given, and a frame by its tag when it has no other", () => {
		assert.deepStrictEqual(
			drawn(`<section><h2>Pasted card</h2><p data-name="Intro">Hello</p></section>`),
			["frame(section) [text(Pasted card|font-size:24px;font-weight:700), text(Intro|Hello)]"],
		)
	})

	it("makes texts of words that sit straight in a frame, in their order", () => {
		assert.deepStrictEqual(drawn(`<div>Before <span>mid</span> after</div>`), [
			"text(Before mid after)",
		])
	})

	it("writes shorthands out as the single properties the canvas keeps", () => {
		const read = readStyles(
			"padding: 4px 8px; gap: 12px; border: 1px solid #ddd; border-radius: 8px; background: #fff; flex: 1; overflow: hidden; inset: 0",
		)
		assert.deepStrictEqual(read.left, [])
		const styles = Object.fromEntries(read.styles)
		assert.strictEqual(styles["padding-top"], "4px")
		assert.strictEqual(styles["padding-left"], "8px")
		assert.strictEqual(styles["row-gap"], "12px")
		assert.strictEqual(styles["column-gap"], "12px")
		assert.strictEqual(styles["border-left-style"], "solid")
		assert.strictEqual(styles["border-top-color"], "#ddd")
		assert.strictEqual(styles["border-bottom-right-radius"], "8px")
		assert.strictEqual(styles["background-color"], "#fff")
		assert.strictEqual(styles["flex-grow"], "1")
		assert.strictEqual(styles["flex-basis"], "0%")
		assert.strictEqual(styles["overflow-y"], "hidden")
		assert.strictEqual(styles.bottom, "0")
	})

	it("reads a stack of fills back as it was written, one of them hidden", () => {
		const styles = {
			"background-color": "#ff0000",
			"background-image":
				'url("/api/files/photo-1"), linear-gradient(180deg, rgba(0, 0, 0, 0.5) 0%, #ffffff80 100%)',
			// nothing wide is a fill hidden: the board keeps the width as it keeps any other
			"background-size": "calc(0 * 200px) 100px, auto",
			"background-position": "center, 0% 0%",
			"background-repeat": "no-repeat, repeat",
			"background-clip": "text",
		}
		const canvas = built([
			{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
			{
				id: "2",
				_tag: "AddLayer",
				layer: "hero",
				kind: "frame",
				home: { page: "p" },
				place: "i",
			},
		])
		const hero = canvas.layers.get("hero")
		assert.isDefined(hero)
		const filled = { ...hero, styles: new Map(Object.entries(styles)) }
		const html = layerHtml({ ...canvas, layers: new Map([[hero.id, filled]]) }, filled)
		const read = fromHtml(html, (address) => address === "/api/files/photo-1")
		assert.isObject(read, String(read))
		const [layer] = typeof read === "string" ? [] : read.layers
		assert.deepStrictEqual(Object.fromEntries(layer?.styles ?? []), styles)
	})

	it("leaves out what is not allowed and names it, keeping the rest", () => {
		const read = readStyles(
			"color: red; position: fixed; background-image: url(https://example.com/a.png); behavior: url(x); width: 10px !important",
		)
		assert.deepStrictEqual(Object.fromEntries(read.styles), { color: "red", width: "10px" })
		assert.deepStrictEqual(read.left, [
			"position: fixed",
			"background-image: url(https://example.com/a.png)",
			"behavior: url(x)",
		])
	})

	it("keeps nothing in a drawing that could run, and all that is drawn", () => {
		const cleaned: ReadonlyArray<readonly [string, string]> = [
			[`<script>steal()</script>`, ``],
			[`<SCRIPT href="data:,steal()"/><path d="M0 0"/>`, `<path d="M0 0"/>`],
			[`<svg:script>steal()</svg:script>`, ``],
			[
				`<foreignObject><img src=x onerror=steal()><foreignObject/></foreignObject><g></g>`,
				`<g></g>`,
			],
			[`<path onclick="steal()" d="M0 0"/>`, `<path d="M0 0"/>`],
			// as a browser reads a tag: a slash parts attributes, and a quote inside a value is a letter
			[`<path/onload=steal() d="M0 0"/>`, `<path d="M0 0"/>`],
			[`<path a=x" onload=steal() b=c">`, `<path a=x" b=c">`],
			[`<a href="javascript:steal()">A</a>`, `<a>A</a>`],
			[`<a xlink:href=" java&#10;script&colon;steal()">A</a>`, `<a>A</a>`],
			[
				`<animate attributeName="href" values="#a;javascript:steal()"/>`,
				`<animate attributeName="href"/>`,
			],
			// a quote with no end would take in what is written after the drawing
			[`<path d="M0 0"/><path onload="x" a="b>`, `<path d="M0 0"/>`],
			// what is left out never joins the letters around it into a tag
			[`<<script></script>img src=x onerror=steal()>`, `&lt;img src=x onerror=steal()>`],
			// a value holds no tag, for a browser that reads the words around it as a comment or a style
			[
				`<!-- <a b="--><img src=x onerror=steal()>">`,
				`<!-- <a b="-->&lt;img src=x onerror=steal()>">`,
			],
			[
				`<p><style><img title="</style><img src=x onerror=steal()>">`,
				`<p><style><img title="&lt;/style>&lt;img src=x onerror=steal()>">`,
			],
			[`<p><button formaction="javascript:steal()">A</button>`, `<p><button>A</button>`],
			[
				`<use href="#dot"/><a href="https://example.com">A</a><text>a < b, on = off</text>`,
				`<use href="#dot"/><a href="https://example.com">A</a><text>a < b, on = off</text>`,
			],
		]
		for (const [given, kept] of cleaned) {
			assert.strictEqual(stillMarkup(given), kept, given)
		}
		const read = fromHtml(`<svg viewBox="0 0 4 4" onload="steal()"><script>steal()</script></svg>`)
		assert.isObject(read)
		assert.deepStrictEqual(typeof read === "string" ? [] : read.layers.map(told), [
			`vector(svg|<svg viewBox="0 0 4 4"></svg>)`,
		])
	})

	it("never keeps a script, a style sheet or an event attribute", () => {
		const read = fromHtml(
			`<div onclick="steal()" style="color: red"><script>steal()</script><style>*{display:none}</style><p onmouseover="x()">Safe</p></div>`,
		)
		assert.isObject(read)
		assert.deepStrictEqual(typeof read === "string" ? [] : read.layers.map(told), [
			"frame(color:red) [text(Safe)]",
		])
	})

	it("takes a drawing whole, and an image as its box", () => {
		assert.deepStrictEqual(
			drawn(
				`<div><svg viewBox="0 0 4 4"><div>not a layer</div><path d="M0 0h4"/></svg><img alt="Logo" width="40" height="20"></div>`,
			),
			[
				'frame() [vector(svg|<svg viewBox="0 0 4 4"><div>not a layer</div><path d="M0 0h4"/></svg>), image(Logo|width:40px;height:20px)]',
			],
		)
	})

	// SEEN: an icon pasted with its place was drawn nowhere: its left and top were the layer's, and
	// still its own inside the layer, which moved it out of sight; a faded one was faded twice
	it("gives an svg's place and size to its layer, and leaves it only how it is painted", () => {
		const path = '<path d="M0 0h4"/>'
		assert.deepStrictEqual(
			drawn(
				`<svg style="position: absolute; left: 40px; width: 48px; opacity: 0.5; color: #7c3aed; stroke-width: 2" viewBox="0 0 4 4" stroke="currentColor">${path}</svg>`,
			),
			[
				`vector(svg|<svg style="color: #7c3aed; stroke-width: 2" viewBox="0 0 4 4" stroke="currentColor">${path}</svg>|position:absolute;left:40px;width:48px;opacity:0.5;color:#7c3aed;stroke-width:2)`,
			],
		)
		// one with a box of its own keeps its place in there no more than it would out of it
		assert.deepStrictEqual(
			drawn(
				`<div data-kind="vector" style="width: 8px"><svg style='margin: 4px' viewBox="0 0 8 4">${path}</svg></div>`,
			),
			[`vector(<svg viewBox="0 0 8 4">${path}</svg>|width:8px)`],
		)
		assert.deepStrictEqual(drawn(`<svg viewBox="0 0 4 4"><g style="opacity: 0.5"></g></svg>`), [
			`vector(svg|<svg viewBox="0 0 4 4"><g style="opacity: 0.5"></g></svg>)`,
		])
	})

	it("reads a drawing back as one, with its look on the div the canvas writes around it", () => {
		assert.deepStrictEqual(
			drawn(
				`<div data-kind="vector" data-name="Path" style="width: 8px; height: 4px">\n  <svg viewBox="0 0 8 4"><path d="M0 0h8"/></svg>\n</div>`,
			),
			['vector(Path|<svg viewBox="0 0 8 4"><path d="M0 0h8"/></svg>|width:8px;height:4px)'],
		)
		// anything beside the svg makes it a frame, as any other div
		assert.deepStrictEqual(
			drawn(`<div data-kind="vector"><svg viewBox="0 0 1 1"></svg><p>Hi</p></div>`),
			['frame() [vector(svg|<svg viewBox="0 0 1 1"></svg>), text(Hi)]'],
		)
	})

	it("keeps a text cut after three lines, stroked and underlined, as its markup says", () => {
		const look =
			"display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow-x: hidden; overflow-y: hidden; -webkit-text-stroke-width: 1px; paint-order: stroke; text-decoration-skip-ink: none"
		assert.deepStrictEqual(drawn(`<p style="${look}">Long</p>`), [
			`text(Long|${look.replaceAll(": ", ":").replaceAll("; ", ";")})`,
		])
	})

	it("reads a whole page's markup as the design in its body", () => {
		assert.deepStrictEqual(
			drawn(
				`<!doctype html><html><head><title>x</title></head><body><!-- note --><main>Hi &amp; bye&nbsp;now</main></body></html>`,
			),
			["text(Hi & bye now)"],
		)
	})

	it("forgives what browsers forgive: unclosed and stray tags", () => {
		assert.deepStrictEqual(drawn(`<div><p>One<p>Two</div></span><b>Three`), [
			"frame() [frame(p) [text(One), text(Two)]]",
			"text(Three|font-weight:700)",
		])
	})

	it("refuses markup that is too deep or too much, rather than cutting it short", () => {
		assert.strictEqual(fromHtml("<div>".repeat(60)), "TooDeep")
		assert.strictEqual(fromHtml("<i></i>".repeat(2100)), "TooMany")
		assert.strictEqual(fromHtml(`<div style="color: red`), "Unclosed")
	})
})

// KIR-1076: a drawn button had its words in its top-left corner, and the board kept its own copy
// of what a tag looks like, apart from a paste's
describe("what a tag looks like with no style sheet", () => {
	const looks = (html: string) => {
		const read = fromHtml(html)
		return typeof read === "string"
			? new Map<string, string>()
			: (read.layers[0]?.styles ?? new Map())
	}

	it("puts a button's words in its middle, under what its own style says", () => {
		const button = looks(
			'<button style="height:40px;background:#2563eb;border-radius:8px">Continue</button>',
		)
		assert.strictEqual(button.get("text-align"), "center")
		assert.strictEqual(button.get("align-content"), "center")
		assert.strictEqual(button.get("background-color"), "#2563eb")
		assert.strictEqual(button.get("border-top-left-radius"), "8px")
	})

	it("draws every heading bold, as a browser does", () => {
		assert.strictEqual(looks("<h3>Three</h3>").get("font-weight"), "700")
		assert.strictEqual(looks("<h4>Four</h4>").get("font-weight"), "700")
	})
})

it("defines aliases in the enclosing frame's mode when moving a nested frame", () => {
	const canvas = built([
		{ _tag: "AddPage", id: "p", page: "p", place: "a", name: "Modes" },
		{ _tag: "SetToken", id: "t", token: "color-base", value: "#fff", dark: "#333" },
		{ _tag: "SetToken", id: "alias", token: "color-title", value: "var(--color-base)" },
		{
			_tag: "AddLayer",
			id: "light",
			layer: "light",
			kind: "frame",
			home: { page: "p" },
			place: "a",
		},
		{
			_tag: "AddLayer",
			id: "dark",
			layer: "dark",
			kind: "frame",
			home: { page: "p" },
			place: "b",
			styles: { "color-scheme": "dark" },
		},
		{
			_tag: "AddLayer",
			id: "child",
			layer: "child",
			kind: "frame",
			home: { parent: "dark" },
			place: "a",
			styles: { "color-scheme": "light", color: "var(--color-title)" },
		},
	])
	const html = (file: Canvas) => layerHtml(file, file.layers.get("child")!, { tokens: true })
	assert.include(html(canvas), "--color-base: #333")
	assert.include(html(canvas), "--color-title: var(--color-base)")
	const moved = apply(canvas, {
		_tag: "MoveLayer",
		id: "move",
		layer: "child",
		home: { parent: "light" },
		place: "a",
	})
	assert.include(html(moved.canvas), "--color-base: #fff")
})

describe("a transition written short", () => {
	const read = (css: string) =>
		Object.fromEntries(readStyles(`transition: ${css}`, () => true).styles)

	it("is its four lists, in step with each other", () => {
		assert.deepStrictEqual(
			read("color 150ms ease-out, opacity 1s cubic-bezier(0.2, 0, 0, 1) 50ms"),
			{
				"transition-property": "color, opacity",
				"transition-duration": "150ms, 1s",
				"transition-timing-function": "ease-out, cubic-bezier(0.2, 0, 0, 1)",
				"transition-delay": "0s, 50ms",
			},
		)
		assert.deepStrictEqual(read("0.2s"), {
			"transition-property": "all",
			"transition-duration": "0.2s",
			"transition-timing-function": "ease",
			"transition-delay": "0s",
		})
	})
})
