import { assert, describe, it } from "vitest"
import {
	answerCanvas,
	canvasState,
	type CanvasState,
} from "../src/ui/uicontext/components/canvas/Editor.ts"
import { indexScene, settle } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { fitText } from "../src/ui/uicontext/components/canvas/TextBox.ts"
import { previewOf, reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasTool,
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"

// A whiteboard's text standing on its own. No font is at hand here, so an average letter is 0.52
// of the font's size: at 20, 10.4 wide, and a line is 25 tall.

const font = {
	family: "hand",
	size: 20,
	weight: 400,
	lineHeight: 1.25,
	letterSpacing: 0,
	align: "left" as const,
}

const text = (words: string, more: Partial<Shape> = {}): Shape => ({
	id: "t",
	kind: "text",
	name: "Text",
	parent: null,
	x: 100,
	y: 100,
	w: 1,
	h: 25,
	text: words,
	font,
	textBox: "hug",
	...more,
})

const keys = { shift: false, alt: false, mod: false }

/** A whiteboard worked by its messages, with `selection` picked. */
const worked = (
	shapes: ReadonlyArray<Shape>,
	tool: CanvasTool = "select",
	selection: ReadonlyArray<string> = ["t"],
) => {
	let state: CanvasState = { ...canvasState(settle(shapes)), selection }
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
	const props = (): CanvasViewportProps => ({
		label: "Board",
		shapes: state.shapes,
		selection: state.selection,
		tool,
		sketch: true,
		snap: false,
		idPrefix: "t",
		drawStyle: {
			stroke: "#1E1E1E",
			fill: null,
			strokeWidth: 2,
			dash: "solid",
			fontSize: 20,
			sticky: "#FFEC99",
			route: "straight",
		},
	})
	const send = (message: CanvasViewportMessage) => {
		const result = reduce(props(), model, message)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	const first = () => {
		const [shape] = state.shapes
		if (shape === undefined) {
			throw new Error("the board is empty")
		}
		return shape
	}
	return {
		send,
		undo: () => {
			state = answerCanvas(state, { _tag: "RequestedUndo" }, "t")
		},
		shapes: () => state.shapes,
		first,
		/** Presses at one point and lets go at another; gives what was shown just before. */
		pull: (
			handle: string | null,
			from: readonly [number, number],
			to: readonly [number, number],
			held: typeof keys = keys,
		) => {
			send({
				_tag: "PressedPointer",
				x: from[0],
				y: from[1],
				button: 0,
				clicks: 1,
				target: null,
				handle,
				label: false,
				...keys,
			})
			const at = { x: to[0], y: to[1], target: null }
			send({ _tag: "MovedPointer", ...at, pressed: true, ...held })
			const shown = previewOf(props(), indexScene(state.shapes), model.gesture)
			send({ _tag: "ReleasedPointer", ...at, ...held })
			return shown
		},
		type: (words: string) => {
			send({ _tag: "UpdatedDraft", text: words })
			send({ _tag: "FinishedDraft" })
		},
	}
}

const boxOf = ({ x, y, w, h }: Shape) => [x, y, w, h]

describe("the Text tool", () => {
	it("pressed, starts a text that hugs its words, growing and shrinking with them", () => {
		const made = worked([], "text", [])
		made.pull(null, [200, 200], [200, 200])
		made.type("Hello there")
		assert.deepStrictEqual(boxOf(made.first()), [200, 188, 115, 25])
		const { id } = made.first()
		made.send({ _tag: "PressedKey", key: "Enter", repeat: false, ...keys })
		made.type("Hi\nyou")
		assert.strictEqual(made.first().id, id)
		assert.deepStrictEqual(boxOf(made.first()), [200, 188, 32, 50])
	})

	it("dragged, starts a text of that width, which its words wrap to", () => {
		const made = worked([], "text", [])
		made.pull(null, [200, 200], [310, 420])
		made.type("Hello there you")
		// ten letters a line
		assert.deepStrictEqual(boxOf(made.first()), [200, 200, 110, 50])
		assert.strictEqual(made.first().textBox, "wrap")
	})

	it("leaves nothing when nothing is typed", () => {
		const made = worked([], "text", [])
		made.pull(null, [200, 200], [200, 200])
		made.type(" ")
		assert.deepStrictEqual(made.shapes(), [])
	})
})

describe("a text sized", () => {
	it("by a corner, scales its words, and one undo takes both back", () => {
		const made = worked([text("Hello there")])
		const before = made.first()
		const shown = made.pull("se", [215, 125], [330, 150])
		const after = made.first()
		assert.strictEqual(after.font?.size, 40)
		assert.deepStrictEqual(boxOf(after), [100, 100, 229, 50])
		assert.deepStrictEqual(shown.get("t"), after)
		made.undo()
		assert.deepStrictEqual(made.first(), before)
	})

	it("by a side, wraps to the width, and its words stay their size", () => {
		const made = worked([text("Hello there")])
		const shown = made.pull("e", [215, 112], [170, 112])
		assert.deepStrictEqual(boxOf(made.first()), [100, 100, 70, 50])
		assert.deepStrictEqual(shown.get("t"), made.first())
		assert.deepStrictEqual([made.first().font?.size, made.first().textBox], [20, "wrap"])
		made.undo()
		assert.deepStrictEqual(boxOf(made.first()), [100, 100, 115, 25])
	})

	it("by its left side, keeps its right one, and stops at a letter's width", () => {
		const made = worked([text("Hello there")])
		made.pull("w", [100, 112], [205, 112])
		assert.deepStrictEqual([made.first().x, made.first().w], [195, 20])
	})

	it("with a shape, by a corner, scales along with it", () => {
		const rect: Shape = {
			id: "r",
			kind: "rect",
			name: "Box",
			parent: null,
			x: 100,
			y: 200,
			w: 200,
			h: 75,
		}
		const made = worked([text("Hello there"), rect], "select", ["t", "r"])
		made.pull("se", [300, 275], [500, 300])
		const [words, box] = made.shapes()
		assert.strictEqual(words?.font?.size, 40)
		assert.deepStrictEqual(box === undefined ? [] : boxOf(box), [100, 300, 400, 150])
	})
})

describe("shapes sized together", () => {
	it("keep their proportions with Shift, and only then when none is a text", () => {
		const rect = (id: string, x: number): Shape => ({
			id,
			kind: "rect",
			name: "Box",
			parent: null,
			x,
			y: 100,
			w: 100,
			h: 100,
		})
		for (const [shift, h] of [
			[true, 150],
			[false, 100],
		] as const) {
			const made = worked([rect("a", 100), rect("b", 200)], "select", ["a", "b"])
			made.pull("se", [300, 200], [400, 200], { ...keys, shift })
			assert.strictEqual(made.first().h, h)
		}
	})
})

describe("a text's box", () => {
	it("grows away from the side its words line up on, turned or not", () => {
		const right = fitText(text("Hello", { w: 10, font: { ...font, align: "right" } }))
		assert.deepStrictEqual([right.x, right.w], [58, 52])
		const middle = fitText(text("Hello", { w: 10, font: { ...font, align: "center" } }))
		assert.deepStrictEqual([middle.x, middle.w], [79, 52])
		// a quarter turn: its top left corner shows at the top right, and stays there to half a pixel
		const turned = fitText(text("Hello", { w: 25, rotation: 90 }))
		assert.closeTo(turned.x + turned.w / 2 + turned.h / 2, 125, 0.5)
		assert.closeTo(turned.y + turned.h / 2 - turned.w / 2, 100, 0.5)
	})

	it("kept before it was fitted stays as it was until it is typed in", () => {
		const { textBox: _, ...old } = text("Hello there", { w: 180, h: 40 })
		const shapes = [old]
		assert.strictEqual(settle(shapes), shapes)
		const made = worked(shapes)
		made.send({ _tag: "PressedKey", key: "Enter", repeat: false, ...keys })
		made.type("Hello")
		assert.deepStrictEqual(boxOf(made.first()), [100, 100, 52, 25])
	})

	it("breaks in a picture where it does on the board", () => {
		const svg =
			sceneToSvg([fitText(text("Hello there you", { w: 110, textBox: "wrap" }))], {
				sketch: true,
				background: null,
			})?.svg ?? ""
		assert.deepStrictEqual(
			[...svg.matchAll(/<tspan[^>]*>([^<]*)</gu)].map(([, line]) => line),
			["Hello", "there you"],
		)
	})
})
