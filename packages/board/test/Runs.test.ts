import { assert, describe, it } from "vitest"
import { apply, empty } from "../src/Canvas.ts"
import type { Canvas, Op } from "../src/Canvas.ts"
import { fromHtml, layerHtml, readWords } from "../src/CanvasHtml.ts"
import { layerReact } from "../src/CanvasReact.ts"
import { undoOps } from "../src/CanvasUndo.ts"
import { drawnCanvas, drawnId } from "../src/Instances.ts"
import { piecesOf, reworded, richOf } from "../src/Runs.ts"

// One text with parts of it drawn differently: kept by the engine, written out, and read back.

const RED = { from: 6, to: 11, styles: { color: "#ff0000", "font-weight": "700" } }

const ran = (from: Canvas, ops: ReadonlyArray<Op>): Canvas =>
	ops.reduce((canvas, op) => {
		const result = apply(canvas, op)
		assert.strictEqual(result.outcome, "applied", JSON.stringify(op))
		return result.canvas
	}, from)

const page = ran(empty, [
	{ id: "1", _tag: "AddPage", page: "p", name: "Page 1", place: "i" },
	{ id: "2", _tag: "AddLayer", layer: "card", kind: "frame", home: { page: "p" }, place: "i" },
	{
		id: "3",
		_tag: "AddLayer",
		layer: "title",
		kind: "text",
		home: { parent: "card" },
		place: "i",
		content: "Hello world",
		styles: { color: "#000000" },
	},
])
const words = (
	id: string,
	value: string,
	runs?: ReadonlyArray<typeof RED>,
	layer = "title",
): Op => ({
	id,
	_tag: "SetLayer",
	layer,
	slot: "content",
	value,
	...(runs !== undefined && { runs }),
})
const rich = ran(page, [words("4", "Hello world", [RED])])
const title = (canvas: Canvas) => {
	const layer = canvas.layers.get("title")
	assert.isDefined(layer)
	return layer
}

/** The one text some HTML is, as its words and runs. */
const textOf = (html: string) => {
	const read = fromHtml(html)
	assert.isObject(read, String(read))
	const [only, more] = typeof read === "string" ? [] : read.layers
	assert.isUndefined(more)
	assert.strictEqual(only?.kind, "text", html)
	return { content: only?.content, runs: only?.runs }
}

const outcomeOf = (op: Op) => apply(page, op).outcome

const titleDrawn = (canvas: Canvas) => drawnCanvas(canvas).layers.get(drawnId("one", "title"))

describe("a text with parts of it drawn differently", () => {
	it("keeps its words plain, and words written without runs take them off", () => {
		assert.strictEqual(title(rich).content, "Hello world")
		assert.deepStrictEqual(title(rich).runs, [RED])
		assert.isUndefined(title(ran(rich, [words("5", "Hello there")])).runs)
	})

	it("refuses runs past its words, over each other, with a box's style, or on a frame", () => {
		assert.strictEqual(outcomeOf(words("5", "Hello", [RED])), "BadStyle")
		assert.strictEqual(outcomeOf(words("5", "Hello world", [RED, RED])), "BadStyle")
		for (const styles of [{ padding: "4px" }, { color: "url(https://x.example)" }, {}]) {
			const op = { ...words("5", "Hello world"), runs: [{ from: 0, to: 2, styles }] }
			assert.strictEqual(outcomeOf(op), "BadStyle", JSON.stringify(styles))
		}
		assert.strictEqual(outcomeOf(words("5", "Hello world", [RED], "card")), "BadKind")
	})

	it("is undone with its words, unless it has been drawn another way since", () => {
		const back = undoOps(page, rich, "undo:")
		assert.isUndefined(title(ran(rich, back)).runs)
		const since = ran(rich, [
			words("6", "Hello world", [{ ...RED, styles: { ...RED.styles, color: "#00ff00" } }]),
		])
		assert.deepStrictEqual(
			back.map((op) => apply(since, op).outcome),
			["Changed"],
		)
	})

	it("is written as spans, and read back the same", () => {
		const html = layerHtml(rich, title(rich))
		assert.include(html, '>Hello <span style="color: #ff0000; font-weight: 700">world</span></div>')
		assert.deepStrictEqual(textOf(html), { content: "Hello world", runs: [RED] })
		assert.include(
			layerReact(rich, title(rich)),
			'{"Hello "}<span style={{ color: "#ff0000", fontWeight: "700" }}>world</span>',
		)
	})

	it("keeps a text layer's literal line breaks and spacing across runs", () => {
		const content = "  First\n\nSecond  line\n"
		const runs = [{ ...RED, from: 2, to: 15 }]
		const multi = ran(page, [words("6", content, runs)])
		assert.deepStrictEqual(textOf(layerHtml(multi, title(multi))), { content, runs })
	})

	it("is what an instance draws, until the instance has words of its own", () => {
		const made = ran(rich, [
			{ id: "7", _tag: "SetLayer", layer: "card", slot: "component", value: "1" },
			{ id: "8", _tag: "AddLayer", layer: "one", kind: "frame", home: { page: "p" }, place: "j" },
			{ id: "9", _tag: "SetLayer", layer: "one", slot: "master", value: "card" },
		])
		assert.deepStrictEqual(titleDrawn(made)?.runs, [RED])
		const own = ran(made, [
			{
				id: "10",
				_tag: "SetLayer",
				layer: "one",
				slot: "content",
				value: JSON.stringify({ title: "Hi" }),
			},
		])
		assert.strictEqual(titleDrawn(own)?.content, "Hi")
		assert.isUndefined(titleDrawn(own)?.runs)
	})
})

describe("HTML's marks within a text", () => {
	it("collapses layout whitespace in ordinary HTML around and inside a span", () => {
		assert.deepStrictEqual(textOf("<p>\n  First\n   <b>next\n  words</b>  \n</p>"), {
			content: "First next words",
			runs: [{ from: 6, to: 16, styles: { "font-weight": "700" } }],
		})
	})

	it("keeps hidden inline layers out of the visible words without breaking the line", () => {
		const read = fromHtml(
			'<p>Ship <span hidden data-name="Old">Draft</span> <b>it<em hidden>later</em> now</b>!<br>G<br hidden>o</p>',
		)
		if (typeof read === "string") {
			assert.fail(read)
		}
		const inside = read.layers[0]?.inside ?? []
		const visible = inside.filter((layer) => !layer.hidden)
		assert.deepStrictEqual(
			visible.map((layer) => layer.content),
			["Ship it now!\nGo"],
		)
		assert.deepStrictEqual(visible[0]?.runs, [
			{ from: 5, to: 11, styles: { "font-weight": "700" } },
		])
		const hidden = inside.filter((layer) => layer.hidden)
		assert.deepStrictEqual(
			hidden.map((layer) => layer.content),
			["Draft", "later"],
		)
		assert.strictEqual(hidden[0]?.name, "Old")
		assert.strictEqual(hidden[1]?.styles.get("font-style"), "italic")
		assert.strictEqual(hidden[1]?.styles.get("font-weight"), "700")
		assert.deepStrictEqual(read.left, [])
	})

	it("makes one text of a heading with bold, italic and underlined words, written out flat", () => {
		assert.deepStrictEqual(
			textOf(`<h1>Ship <b>it <i>now</i></b>,<br>\n  <u>please <s>no</s></u> </h1>`),
			{
				content: "Ship it now,\nplease no",
				runs: [
					{ from: 5, to: 8, styles: { "font-weight": "700" } },
					{ from: 8, to: 11, styles: { "font-weight": "700", "font-style": "italic" } },
					{ from: 13, to: 20, styles: { "text-decoration-line": "underline" } },
					{ from: 20, to: 22, styles: { "text-decoration-line": "underline line-through" } },
				],
			},
		)
	})

	it("leaves boxes as boxes: a span with padding, and a row of spans", () => {
		for (const html of [
			`<div>New <span style="padding: 2px">3</span></div>`,
			`<div style="display: flex"><span>A</span><span>B</span></div>`,
			`<div><span>Hi</span></div>`,
		]) {
			const read = fromHtml(html)
			assert.strictEqual(typeof read === "string" ? read : read.layers[0]?.kind, "frame", html)
		}
	})

	it("reads an agent's words as they are, and marked up only where they hold a mark", () => {
		assert.deepStrictEqual(readWords("a < b &amp; <c>"), { content: "a < b &amp; <c>", left: [] })
		assert.deepStrictEqual(readWords('Hi\n<span style="color: red">you</span>'), {
			content: "Hi\nyou",
			runs: [{ from: 3, to: 6, styles: { color: "red" } }],
			left: [],
		})
		assert.deepStrictEqual(readWords('<span style="padding: 2px">you</span>').left, [
			"padding-top: 2px",
			"padding-right: 2px",
			"padding-bottom: 2px",
			"padding-left: 2px",
		])
		assert.strictEqual(readWords("<b>Hi</b><img>").left.length, 1)
		assert.isNotEmpty(readWords("Active <span hidden>Draft</span>").left)
	})
})

describe("a text's stretches", () => {
	it("cover every letter, and join again into the same text", () => {
		const text = { content: "Hello world!", runs: [RED] }
		assert.deepStrictEqual(
			piecesOf(text).map((piece) => piece.text),
			["Hello ", "world", "!"],
		)
		assert.deepStrictEqual(richOf(piecesOf(text)), text)
	})

	it("keep how they are drawn as words change around and in them", () => {
		const text = { content: "Hello world", runs: [RED] }
		const styles = RED.styles
		assert.deepStrictEqual(reworded(text, "Oh hello, world").runs, [{ from: 10, to: 15, styles }])
		assert.deepStrictEqual(reworded(text, "Hello worlds").runs, [{ from: 6, to: 12, styles }])
		assert.deepStrictEqual(reworded(text, "Hello"), { content: "Hello" })
	})
})
