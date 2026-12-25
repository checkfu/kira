import { assert, describe, it } from "vitest"
import { answerCanvas, canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { shapePaths } from "../src/ui/uicontext/components/canvas/Sketch.ts"
import { reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import {
	applyPick,
	boardStyle,
	fontSizes,
	styleOf,
	styleRows,
	styleTargets,
} from "../src/ui/uicontext/components/whiteboard/style.ts"
import type { StylePick } from "../src/ui/uicontext/components/whiteboard/style.ts"

// Three picks in the whiteboard's Style panel: how hand-drawn a stroke is, sharp or round corners,
// and where words sit in their line. Each sets what the next shape takes and changes what is picked.

const shape = (id: string, kind: Shape["kind"], extra: Partial<Shape> = {}): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 80,
	...extra,
})

const font = {
	family: "hand",
	size: 20,
	weight: 400,
	lineHeight: 1.3,
	letterSpacing: 0,
	align: "left" as const,
}
const box = shape("box", "rect", { radius: 8 })
const label = shape("label", "text", {
	parent: "box",
	text: "Login",
	font: { ...font, align: "center" },
})
const words = shape("words", "text", { text: "Note", font })
const arrow = shape("arrow", "arrow")
const ring = shape("ring", "ellipse")

// what a pick changes, shape by shape
const patched = (shapes: ReadonlyArray<Shape>, ids: ReadonlyArray<string>, pick: StylePick) =>
	applyPick(boardStyle, shapes, ids, pick).changes.flatMap((change) =>
		change._tag === "Patch" ? change.patches.map((each) => [each.id, each.patch] as const) : [],
	)

// a box's hand-drawn outline at a roughness
const of = (roughness: number) => shapePaths(box, true, roughness).stroke

// the three rows, shown or not, for what is picked or the tool in hand
const rows = (selected: ReadonlyArray<Shape>, tool = "select") => {
	const r = styleRows(tool, selected)
	return [r.roughness, r.edges, r.align]
}

describe("how hand-drawn", () => {
	it("is set on shapes, lines and arrows, not on words", () => {
		assert.deepStrictEqual(
			patched([box, arrow, words], ["box", "arrow", "words"], { _tag: "roughness", roughness: 2 }),
			[
				["box", { roughness: 2 }],
				["arrow", { roughness: 2 }],
			],
		)
	})

	it("is what the next shape takes, and what the panel reads back", () => {
		assert.strictEqual(
			applyPick(boardStyle, [], [], { _tag: "roughness", roughness: 0 }).style.roughness,
			0,
		)
		assert.strictEqual(styleOf(boardStyle, [{ ...box, roughness: 2 }]).roughness, 2)
		// a shape from before there was a choice reads as the middle one
		assert.strictEqual(styleOf(boardStyle, [box]).roughness, 1)
	})

	it("draws a stroke straighter with none and wilder with a lot", () => {
		assert.notStrictEqual(of(0), of(1))
		assert.notStrictEqual(of(2), of(1))
	})
})

describe("sharp or round", () => {
	it("rounds a box's corners or squares them, and leaves other shapes", () => {
		assert.deepStrictEqual(
			patched([box, ring], ["box", "ring"], { _tag: "edges", edges: "sharp" }),
			[["box", { radius: 0 }]],
		)
		assert.deepStrictEqual(
			patched([{ ...box, radius: 0 }], ["box"], { _tag: "edges", edges: "round" }),
			[["box", { radius: 32 }]],
		)
	})

	it("reads back from a box's corners", () => {
		assert.strictEqual(styleOf(boardStyle, [box]).edges, "round")
		assert.strictEqual(styleOf(boardStyle, [{ ...box, radius: 0 }]).edges, "sharp")
	})
})

describe("text align", () => {
	it("moves the words of a text, and of a box through its words", () => {
		const changes = patched([box, label, words], ["box", "words"], {
			_tag: "align",
			align: "right",
		})
		assert.deepStrictEqual(
			changes.map(([id, patch]) => [id, patch.font?.align]),
			[
				["label", "right"],
				["words", "right"],
			],
		)
	})

	it("is offered for a box holding words, and reads back from them", () => {
		const reached = styleTargets([box, label], ["box"])
		assert.strictEqual(styleRows("select", [box], reached).align, true)
		assert.strictEqual(styleOf(boardStyle, [box], reached).align, "center")
		// a bare box has no words to align
		assert.strictEqual(styleRows("select", [box], styleTargets([box], ["box"])).align, false)
	})

	it("reads back from the words", () => {
		assert.strictEqual(styleOf(boardStyle, [label]).align, "center")
		assert.strictEqual(styleOf(boardStyle, [words]).align, "left")
	})
})

/** Whether the panel offers heads for what is picked. */
const heads = (selected: ReadonlyArray<Shape>, tool = "select") => styleRows(tool, selected).heads

describe("the rows the panel shows", () => {
	it("offers heads for an arrow, never for a line", () => {
		const line = shape("line", "line")
		assert.deepStrictEqual([heads([arrow]), heads([], "arrow")], [true, true])
		assert.deepStrictEqual([heads([line]), heads([], "line")], [false, false])
		// the type of line is still offered for both
		assert.strictEqual(styleRows("select", [line]).arrow, true)
		assert.strictEqual(styleRows("line", []).arrow, true)
		// with both picked, a head goes on the arrow alone
		assert.deepStrictEqual(
			patched([arrow, line], ["arrow", "line"], { _tag: "endHead", head: "bar" }),
			[["arrow", { endHead: "bar" }]],
		)
		// and the head shown is the arrow's, whichever was picked first
		assert.strictEqual(styleOf(boardStyle, [line, { ...arrow, endHead: "bar" }]).endHead, "bar")
	})

	it("shows in each row the first picked shape's that has it, whatever was picked first", () => {
		const note = shape("note", "sticky", {
			fills: [{ id: "note-f", color: "#FFFFFF" }],
			font: { ...font, size: 36 },
		})
		const red = { ...box, strokes: [{ id: "box-s", color: "#E03131" }], strokeWidth: 4, radius: 0 }
		for (const picked of [
			[red, note],
			[note, red],
		]) {
			const { sticky, fontSize, stroke, fill, strokeWidth, edges } = styleOf(boardStyle, picked)
			assert.deepStrictEqual(
				{ sticky, fontSize, stroke, fill, strokeWidth, edges },
				{
					sticky: "#FFFFFF",
					fontSize: 36,
					stroke: "#E03131",
					fill: red.fills?.[0]?.color ?? null,
					strokeWidth: 4,
					edges: "sharp",
				},
			)
		}
	})

	it("offers each pick where it applies", () => {
		assert.deepStrictEqual(rows([box]), [true, true, false])
		assert.deepStrictEqual(rows([ring]), [true, false, false])
		assert.deepStrictEqual(rows([arrow]), [true, false, false])
		assert.deepStrictEqual(rows([words]), [false, false, true])
		assert.deepStrictEqual(rows([], "rect"), [true, true, false])
		assert.deepStrictEqual(rows([], "text"), [false, false, true])
	})

	// a note's words are always drawn centred, so offering to align them was a control that did nothing
	it("offers no text alignment for a sticky note, and still does for a text", () => {
		assert.strictEqual(styleRows("select", [shape("note", "sticky")]).align, false)
		assert.strictEqual(styleRows("sticky", []).align, false)
		assert.strictEqual(styleRows("select", [shape("words", "text")]).align, true)
	})
})

// a note drawn with the sticky tool on a board, as the page draws it
const drawnNote = () => {
	let state = canvasState([])
	let model: CanvasViewportModel = {
		camera: { x: 0, y: 0, zoom: 1 },
		size: { w: 1000, h: 800 },
		gesture: { _tag: "Idle" },
		hover: null,
		pointer: null,
		space: false,
		alt: false,
		scope: null,
		editing: null,
		draft: "",
		holdDraft: false,
		revealed: null,
		pendingReveal: null,
		trail: [],
		nonce: "t",
		counter: 0,
	}
	const keys = { shift: false, alt: false, mod: false }
	const send = (message: CanvasViewportMessage) => {
		const props: CanvasViewportProps = {
			label: "Board",
			shapes: state.shapes,
			selection: state.selection,
			tool: "sticky",
			sketch: true,
			drawStyle: boardStyle,
			idPrefix: "t",
		}
		const result = reduce(props, model, message)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	send({
		_tag: "PressedPointer",
		by: "mouse",
		x: 100,
		y: 100,
		button: 0,
		clicks: 1,
		...keys,
	})
	send({ _tag: "MovedPointer", by: "mouse", x: 220, y: 180, ...keys })
	send({ _tag: "ReleasedPointer", x: 220, y: 180, ...keys })
	return state.shapes.find((each) => each.kind === "sticky")
}

describe("a new note's font size", () => {
	// a new note's size was none of the offered ones, so with it picked no size showed as picked
	it("is one of the sizes the panel offers", () => {
		const note = drawnNote()
		assert.isDefined(note)
		const shown = styleOf(boardStyle, note === undefined ? [] : [note]).fontSize
		assert.include(
			fontSizes.map((each) => each.value),
			shown,
		)
	})
})
