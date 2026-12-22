import { pressesControl } from "../src/ui/uicontext/components/canvas/ControlFocus.ts"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"

// The whiteboard's canvas, worked as a person works it: a press, a drag, a key. The canvas says
// what it wants done (a change, a selection, a tool) and the board's state answers, as on the
// page. What is sent to the board after that has its own tests (WhiteboardSync, the contract).
import {
	answerCanvas,
	canvasState,
	pasteCanvas,
	undoCanvas,
} from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { connectorEnds, indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import {
	CanvasTool,
	controlKeeps,
	keysReach,
	reduce,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
	DrawStyle,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { boardStyle } from "../src/ui/uicontext/components/whiteboard/style.ts"

const keys = { shift: false, alt: false, mod: false }

/** A whiteboard's canvas and what it holds, worked by pointer and key as the page works it. */
// `design`: the same canvas as a design file has it, with no hand-drawn look
const board = (
	shapes: ReadonlyArray<Shape> = [],
	design = false,
	drawStyle: DrawStyle | undefined = undefined,
) => {
	let state: CanvasState = canvasState(shapes)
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
	const send = (message: CanvasViewportMessage) => {
		const props: CanvasViewportProps = {
			label: "Board",
			shapes: state.shapes,
			selection: state.selection,
			tool: Schema.is(CanvasTool)(state.tool) ? state.tool : "select",
			...(design ? {} : { sketch: true }),
			...(drawStyle === undefined ? {} : { drawStyle }),
			idPrefix: "t",
		}
		const result = reduce(props, model, message)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
		return result.events.map((event) => event._tag)
	}
	return {
		tool: (tool: string) => {
			state = { ...state, tool }
		},
		drag: (from: readonly [number, number], to: readonly [number, number], held = keys) => [
			...send({
				_tag: "PressedPointer",
				by: "mouse",
				x: from[0],
				y: from[1],
				button: 0,
				clicks: 1,
				...held,
			}),
			...send({
				_tag: "MovedPointer",
				by: "mouse",
				x: (from[0] + to[0]) / 2,
				y: (from[1] + to[1]) / 2,
				...held,
			}),
			...send({
				_tag: "MovedPointer",
				by: "mouse",
				x: to[0],
				y: to[1],
				...held,
			}),
			...send({ _tag: "ReleasedPointer", x: to[0], y: to[1], ...held }),
		],
		/** a press on a handle of the selection, dragged */
		pull: (from: readonly [number, number], to: readonly [number, number]) => [
			...send({
				_tag: "PressedPointer",
				by: "mouse",
				x: from[0],
				y: from[1],
				button: 0,
				clicks: 1,
				...keys,
			}),
			...send({ _tag: "MovedPointer", by: "mouse", x: to[0], y: to[1], ...keys }),
			...send({ _tag: "ReleasedPointer", x: to[0], y: to[1], ...keys }),
		],
		/** a handle pressed and dragged, not yet let go */
		hold: (from: readonly [number, number], to: readonly [number, number]) => [
			...send({
				_tag: "PressedPointer",
				by: "mouse",
				x: from[0],
				y: from[1],
				button: 0,
				clicks: 1,
				...keys,
			}),
			...send({ _tag: "MovedPointer", by: "mouse", x: to[0], y: to[1], ...keys }),
		],
		gesture: () => model.gesture._tag,
		press: (key: string) => send({ _tag: "PressedKey", key, repeat: false, ...keys }),
		/** the board's scene arrives while this page is at work: someone else changed it */
		told: (shapes: ReadonlyArray<Shape>) => {
			state = { ...state, shapes }
		},
		undo: () => {
			state = answerCanvas(state, { _tag: "RequestedUndo" }, "t")
		},
		redo: () => {
			state = answerCanvas(state, { _tag: "RequestedRedo" }, "t")
		},
		send,
		shapes: () => state.shapes,
		state: () => state,
		model: () => model,
	}
}

const placed = (shape: Shape | undefined) =>
	shape === undefined ? null : [shape.kind, shape.x, shape.y, shape.w, shape.h]

/** a connector's two ends: where each is, and the shape it is on */
const ends = (arrow: Shape | undefined) => [
	arrow?.from?.x,
	arrow?.from?.y,
	arrow?.from?.shape,
	arrow?.to?.x,
	arrow?.to?.y,
	arrow?.to?.shape,
]

// with a color, so it is held by its middle (WhiteboardSelect has the empty ones)
const box: Shape = {
	id: "a",
	kind: "rect",
	name: "Box",
	parent: null,
	x: 100,
	y: 100,
	w: 120,
	h: 80,
	fills: [{ id: "a-fill", color: "#A5D8FF" }],
}

/** Where a shape drawn by one drag with these keys held is, and its size. */
const drawnHolding = (tool: string, held: { readonly shift: boolean; readonly alt: boolean }) => {
	const made = board()
	made.tool(tool)
	made.drag([200, 200], [260, 240], { ...keys, ...held })
	return placed(made.shapes()[0])?.slice(1)
}

describe("a whiteboard's canvas, drawn on", () => {
	it("draws each tool's shape where it was dragged, and hands the pointer back", () => {
		for (const [tool, kind] of [
			["rect", "rect"],
			["diamond", "diamond"],
			["ellipse", "ellipse"],
			["arrow", "arrow"],
			["line", "line"],
			["frame", "frame"],
		] as const) {
			const made = board()
			made.tool(tool)
			made.drag([100, 100], [220, 180])
			assert.deepStrictEqual(placed(made.shapes()[0]), [kind, 100, 100, 120, 80], tool)
			assert.strictEqual(made.shapes().length, 1, tool)
			// the new shape is the selection, and the pointer is the tool again
			assert.deepStrictEqual(made.state().selection, [made.shapes()[0]?.id ?? ""], tool)
			assert.strictEqual(made.state().tool, "select", tool)
		}
	})

	it("draws a shape from its middle with Alt held, a square or a circle with Shift too", () => {
		for (const tool of ["rect", "ellipse", "diamond", "frame"]) {
			const alone = { shift: false, alt: true }
			assert.deepStrictEqual(drawnHolding(tool, alone), [140, 160, 120, 80], tool)
			const both = { shift: true, alt: true }
			assert.deepStrictEqual(drawnHolding(tool, both), [140, 140, 120, 120], tool)
		}
		// an arrow starts where it was pressed, Alt or not
		assert.deepStrictEqual(drawnHolding("arrow", { shift: false, alt: true }), [200, 200, 60, 40])
	})

	it("goes back to corner to corner when Alt is let go before the pointer", () => {
		const made = board()
		made.tool("rect")
		const at = { button: 0, clicks: 1 }
		made.send({ _tag: "PressedPointer", by: "mouse", x: 200, y: 200, ...at, ...keys, alt: true })
		const to = { x: 260, y: 240 }
		made.send({ _tag: "MovedPointer", by: "mouse", ...to, ...keys, alt: true })
		made.send({ _tag: "MovedPointer", by: "mouse", ...to, ...keys })
		made.send({ _tag: "ReleasedPointer", x: 260, y: 240, ...keys })
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 200, 200, 60, 40])
	})

	it("draws a line with no heads, whatever the last arrow's were", () => {
		const made = board([], false, { ...boardStyle, startHead: "dot", endHead: "triangle" })
		made.tool("line")
		made.drag([100, 100], [220, 180])
		made.tool("arrow")
		made.drag([100, 300], [220, 380])
		assert.deepStrictEqual(
			made.shapes().map((each) => [each.kind, each.startHead, each.endHead]),
			[
				["line", undefined, undefined],
				["arrow", "dot", "triangle"],
			],
		)
	})

	it("ends an arrow where the drag ended", () => {
		const made = board()
		made.tool("arrow")
		made.drag([100, 100], [220, 180])
		const [arrow] = made.shapes()
		assert.deepStrictEqual(
			[arrow?.from, arrow?.to],
			[
				{ x: 100, y: 100 },
				{ x: 220, y: 180 },
			],
		)
	})

	it("attaches an arrow ended just short of a box, and the box carries it when it moves", () => {
		// 5 px outside the box's right edge (220): near enough to take the arrow
		const near = board([box])
		near.tool("arrow")
		near.drag([400, 140], [225, 140])
		const arrow = () => near.shapes().find((each) => each.kind === "arrow")
		assert.strictEqual(arrow()?.to?.shape, "a")
		assert.strictEqual(arrow()?.from?.shape, undefined)
		const end = () => {
			const drawn = arrow()
			return drawn === undefined ? null : connectorEnds(indexScene(near.shapes()), drawn)[1]
		}
		near.tool("select")
		near.drag([160, 140], [160, 190])
		assert.deepStrictEqual(placed(near.shapes().find((each) => each.id === "a")), [
			"rect",
			100,
			150,
			120,
			80,
		])
		// the end is still at the box, where the line to its other end now meets it
		const moved = end()
		assert.isNotNull(moved)
		assert.isAtMost(Math.abs((moved?.x ?? 0) - 220), 8)
		assert.isAtLeast(moved?.y ?? 0, 150)
		assert.isAtMost(moved?.y ?? 0, 230)
		// started just short of it: the same
		const from = board([box])
		from.tool("arrow")
		from.drag([226, 140], [400, 140])
		assert.strictEqual(from.shapes().find((each) => each.kind === "arrow")?.from?.shape, "a")
		// 20 px outside: the arrow is its own
		const far = board([box])
		far.tool("arrow")
		far.drag([400, 140], [240, 140])
		assert.strictEqual(far.shapes().find((each) => each.kind === "arrow")?.to?.shape, undefined)
	})

	it("attaches an arrow already drawn when one of its ends is dragged onto a shape, and lets it go when dragged off", () => {
		// an arrow in the open, right of the box (100, 100, 120 by 80), selected
		const made = board([box])
		made.tool("arrow")
		made.drag([400, 140], [600, 140])
		const arrow = () => made.shapes().find((each) => each.kind === "arrow")
		assert.strictEqual(arrow()?.from?.shape, undefined)
		made.tool("select")
		// its start pulled onto the box: attached, its other end where it was
		made.pull([400, 140], [200, 140])
		assert.strictEqual(arrow()?.from?.shape, "a")
		assert.deepStrictEqual(
			[arrow()?.to?.x, arrow()?.to?.y, arrow()?.to?.shape],
			[600, 140, undefined],
		)
		// stopped 5 px short of a side: attached as a new arrow is
		made.pull([200, 140], [400, 300])
		assert.strictEqual(arrow()?.from?.shape, undefined)
		made.pull([400, 300], [225, 140])
		assert.strictEqual(arrow()?.from?.shape, "a")
		// pulled off into the open: its own again, the end where it was let go
		made.pull([225, 140], [300, 300])
		assert.deepStrictEqual(
			[arrow()?.from?.x, arrow()?.from?.y, arrow()?.from?.shape],
			[300, 300, undefined],
		)
		// the box around it follows its ends
		assert.deepStrictEqual(placed(arrow()), ["arrow", 300, 140, 300, 160])
		// one step back undoes one pull
		made.undo()
		assert.strictEqual(arrow()?.from?.shape, "a")
	})

	it("leaves an arrow as it was when Escape is pressed while its end is dragged", () => {
		const made = board([box])
		made.tool("arrow")
		made.drag([400, 140], [600, 140])
		made.tool("select")
		const before = made.shapes().find((each) => each.kind === "arrow")
		made.hold([400, 140], [200, 140])
		assert.strictEqual(made.gesture(), "Ending")
		assert.deepStrictEqual(made.press("Escape"), [])
		assert.strictEqual(made.gesture(), "Idle")
		assert.deepStrictEqual(
			made.shapes().find((each) => each.kind === "arrow"),
			before,
		)
	})

	it("keeps an arrow from folding onto one shape: an end let go inside the shape the other is on frees both", () => {
		// drawn from the box (100, 100, 120 by 80) to the open, then its far end pulled back into the box
		const made = board([box])
		made.tool("arrow")
		made.drag([160, 140], [400, 140])
		const arrow = () => made.shapes().find((each) => each.kind === "arrow")
		assert.strictEqual(arrow()?.from?.shape, "a")
		made.tool("select")
		made.pull([400, 140], [150, 130])
		// the other end is let go where it was drawn, just off the box's side: a plain line, with a length
		assert.deepStrictEqual(ends(arrow()), [226, 140, undefined, 150, 130, undefined])
		// at the very middle of the box too, where an attached end left nothing to see
		const middle = board([box])
		middle.tool("arrow")
		middle.drag([160, 140], [400, 140])
		middle.tool("select")
		middle.pull([400, 140], [160, 140])
		assert.deepStrictEqual(ends(middle.shapes().find((each) => each.kind === "arrow")), [
			226,
			140,
			undefined,
			160,
			140,
			undefined,
		])
		// and one drawn inside a box, from it back into it: a plain arrow where it was drawn
		const drawn = board([box])
		drawn.tool("arrow")
		drawn.drag([120, 120], [200, 160])
		assert.deepStrictEqual(ends(drawn.shapes().find((each) => each.kind === "arrow")), [
			120,
			120,
			undefined,
			200,
			160,
			undefined,
		])
	})

	it("hears a tool's key on a page just opened, before the pointer has moved", () => {
		// focus on nothing, the pointer not over the canvas: the page is the canvas's when its app says so
		assert.isTrue(keysReach({ focus: "nothing", hovered: false, marked: true }))
		assert.isFalse(keysReach({ focus: "nothing", hovered: false, marked: false }))
		// focus in the canvas or on one of its panels: always
		assert.isTrue(keysReach({ focus: "canvas", hovered: false, marked: false }))
		assert.isTrue(keysReach({ focus: "panel", hovered: false, marked: true }))
		// focus somewhere else on the page: only with the pointer over the canvas
		assert.isFalse(keysReach({ focus: "elsewhere", hovered: false, marked: true }))
		assert.isTrue(keysReach({ focus: "elsewhere", hovered: true, marked: true }))
		// a dialog or a menu open over the page with focus fallen to the page: the keys are its
		// own, wherever the pointer rests
		assert.isFalse(keysReach({ focus: "covered", hovered: false, marked: true }))
		assert.isFalse(keysReach({ focus: "covered", hovered: true, marked: true }))
	})

	it("hears a shortcut after a press of one of its own buttons, which keep only what works them", () => {
		// SEEN in a browser: after a press of Zoom in, no key did anything until the board was pressed
		for (const key of ["r", "0", "1", "z", "Backspace", "?", "Escape"]) {
			assert.isFalse(controlKeeps(key, "button"), key)
			assert.isTrue(controlKeeps(key, "overlay"), key)
		}
		for (const key of ["Enter", "Tab", "ArrowLeft", "Home"]) {
			assert.isTrue(controlKeeps(key, "button"), key)
		}
		assert.isFalse(controlKeeps(" ", "button"))
	})

	it("leaves Space and Enter to a button reached by the keyboard, and not to one the mouse pressed", () => {
		for (const key of [" ", "Enter"]) {
			assert.isTrue(pressesControl(key, { control: true, keyed: true }))
			assert.isFalse(pressesControl(key, { control: true, keyed: false }))
			// the canvas itself is reached by Tab too, and is no control
			assert.isFalse(pressesControl(key, { control: false, keyed: true }))
		}
		assert.isFalse(pressesControl("Escape", { control: true, keyed: true }))
	})

	it("keeps the pen in hand after a stroke, and the stroke's points", () => {
		const made = board()
		made.tool("pen")
		made.drag([100, 100], [220, 180])
		made.drag([300, 300], [340, 320])
		assert.deepStrictEqual(
			made.shapes().map((each) => each.kind),
			["draw", "draw"],
		)
		assert.deepStrictEqual(made.shapes()[0]?.points, [
			[0, 0],
			[60, 40],
			[120, 80],
		])
		assert.strictEqual(made.state().tool, "pen")
	})

	it("opens a note and a text for typing, and keeps the words typed", () => {
		for (const tool of ["sticky", "text"] as const) {
			const made = board()
			made.tool(tool)
			made.drag([100, 100], [220, 180])
			assert.strictEqual(made.model().editing, made.shapes()[0]?.id, tool)
			made.send({ _tag: "UpdatedDraft", text: "Ship it" })
			made.send({ _tag: "FinishedDraft" })
			assert.deepStrictEqual([made.shapes()[0]?.kind, made.shapes()[0]?.text], [tool, "Ship it"])
			assert.strictEqual(made.model().editing, null, tool)
		}
	})

	it("takes a text and the words typed in it back in one undo", () => {
		// SEEN on a phone walk: Undo right after typing left an empty box, selected; a second Undo
		// was needed. Making it and writing in it is one step
		for (const tool of ["sticky", "text"] as const) {
			const made = board()
			made.tool(tool)
			made.drag([100, 100], [220, 180])
			made.send({ _tag: "UpdatedDraft", text: "Ship it" })
			made.send({ _tag: "FinishedDraft" })
			assert.strictEqual(made.shapes()[0]?.text, "Ship it", tool)
			made.undo()
			assert.deepStrictEqual(made.shapes(), [], tool)
		}
	})

	it("brings the text and its words back in one redo", () => {
		const made = board()
		made.tool("text")
		made.drag([100, 100], [220, 180])
		made.send({ _tag: "UpdatedDraft", text: "Ship" })
		made.send({ _tag: "FinishedDraft" })
		made.undo()
		made.redo()
		assert.deepStrictEqual(
			made.shapes().map((each) => each.text),
			["Ship"],
		)
	})

	it("keeps the words typed so far once typing pauses, with the caret still in them", () => {
		// SEEN on the live board: words typed in a shape, the caret still in it, were lost by a
		// reload: nothing was kept until the caret left
		const made = board()
		made.tool("text")
		made.drag([100, 100], [220, 180])
		const id = made.shapes()[0]?.id ?? ""
		made.send({ _tag: "UpdatedDraft", text: "Ship" })
		// a pause on older words keeps nothing: the typing went on
		made.send({ _tag: "PausedDraft", id, text: "Shi" })
		assert.notStrictEqual(made.shapes()[0]?.text, "Shi")
		made.send({ _tag: "PausedDraft", id, text: "Ship" })
		assert.strictEqual(made.shapes()[0]?.text, "Ship")
		// still open, the caret where it was
		assert.strictEqual(made.model().editing, id)
		assert.strictEqual(made.model().draft, "Ship")
		// nothing typed yet is nothing to keep, and the empty text is not taken away under the caret
		made.send({ _tag: "UpdatedDraft", text: "" })
		made.send({ _tag: "PausedDraft", id, text: "" })
		assert.strictEqual(made.shapes()[0]?.text, "Ship")
		assert.strictEqual(made.model().editing, id)
	})
})

describe("a whiteboard's canvas, changed", () => {
	it("moves a shape by a drag, takes the move back, and makes it again", () => {
		const made = board([box])
		made.drag([150, 130], [250, 230])
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 200, 200, 120, 80])
		assert.deepStrictEqual(made.state().selection, ["a"])
		made.undo()
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 100, 100, 120, 80])
		made.redo()
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 200, 200, 120, 80])
	})

	it("resizes the selected shape by its corner", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		made.pull([220, 180], [260, 220])
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 100, 100, 160, 120])
	})

	it("rubs out the shape the eraser crosses, and only that one", () => {
		const other: Shape = { ...box, id: "b", x: 500, y: 500 }
		const made = board([box, other])
		made.tool("eraser")
		made.drag([150, 130], [152, 132])
		assert.deepStrictEqual(
			made.shapes().map((each) => each.id),
			["b"],
		)
		made.undo()
		assert.strictEqual(made.shapes().length, 2)
	})

	it("deletes the selection by the key", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		made.press("Delete")
		assert.deepStrictEqual(made.shapes(), [])
	})

	it("keeps what a carried move moved when the browser takes the pointer back", () => {
		const made = board([box])
		made.send({
			_tag: "PressedPointer",
			by: "mouse",
			x: 150,
			y: 130,
			button: 0,
			clicks: 1,
			...keys,
		})
		made.send({ _tag: "MovedPointer", by: "mouse", x: 250, y: 230, ...keys })
		made.send({ _tag: "CancelledPointer" })
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 200, 200, 120, 80])
		assert.strictEqual(made.model().gesture._tag, "Idle")
	})
})

describe("a whiteboard's canvas, double-clicked where nothing is", () => {
	const press = (clicks: number) =>
		({
			_tag: "PressedPointer",
			by: "mouse",
			x: 300,
			y: 200,
			button: 0,
			clicks,
			...keys,
		}) as const
	const release = { _tag: "ReleasedPointer", x: 300, y: 200, ...keys } as const

	it("starts a text there, open for its words, as the text tool's click does", () => {
		const made = board([box])
		made.send(press(1))
		made.send(release)
		made.send(press(2))
		made.send(release)
		const text = made.shapes().find((each) => each.kind === "text")
		assert.isDefined(text)
		assert.strictEqual(made.model().editing, text?.id)
		made.send({ _tag: "UpdatedDraft", text: "Hello" })
		made.send({ _tag: "FinishedDraft" })
		assert.strictEqual(made.shapes().find((each) => each.kind === "text")?.text, "Hello")
	})

	it("leaves a design's canvas as it was: a double-click there starts nothing", () => {
		const made = board([box], true)
		made.send(press(1))
		made.send(release)
		made.send(press(2))
		made.send(release)
		assert.deepStrictEqual(
			made.shapes().map((each) => each.id),
			["a"],
		)
	})
})

describe("a whiteboard's canvas, while someone else changes the board", () => {
	const theirs: Shape = { ...box, id: "theirs", x: 600, y: 100 }

	it("finishes the box being drawn, beside what they added", () => {
		const made = board()
		made.tool("rect")
		made.send({
			_tag: "PressedPointer",
			by: "mouse",
			x: 100,
			y: 100,
			button: 0,
			clicks: 1,
			...keys,
		})
		made.send({ _tag: "MovedPointer", by: "mouse", x: 160, y: 140, ...keys })
		made.told([theirs])
		made.send({ _tag: "MovedPointer", by: "mouse", x: 220, y: 180, ...keys })
		made.send({ _tag: "ReleasedPointer", x: 220, y: 180, ...keys })
		assert.deepStrictEqual(
			made.shapes().map((each) => placed(each)),
			[
				["rect", 600, 100, 120, 80],
				["rect", 100, 100, 120, 80],
			],
		)
	})

	it("keeps the words being typed in a note", () => {
		const made = board()
		made.tool("sticky")
		made.drag([100, 100], [220, 180])
		made.send({ _tag: "UpdatedDraft", text: "First half" })
		made.told([...made.shapes(), theirs])
		made.send({ _tag: "UpdatedDraft", text: "First half second half" })
		made.send({ _tag: "FinishedDraft" })
		assert.strictEqual(
			made.shapes().find((each) => each.kind === "sticky")?.text,
			"First half second half",
		)
		assert.strictEqual(made.shapes().length, 2)
	})

	it("moves its own shape from where it is, leaving theirs where they put it", () => {
		const made = board([box, theirs])
		made.send({
			_tag: "PressedPointer",
			by: "mouse",
			x: 150,
			y: 130,
			button: 0,
			clicks: 1,
			...keys,
		})
		made.send({ _tag: "MovedPointer", by: "mouse", x: 200, y: 180, ...keys })
		made.told([box, { ...theirs, x: 700 }])
		made.send({ _tag: "MovedPointer", by: "mouse", x: 250, y: 230, ...keys })
		made.send({ _tag: "ReleasedPointer", x: 250, y: 230, ...keys })
		assert.deepStrictEqual(
			made.shapes().map((each) => [each.id, each.x, each.y]),
			[
				["a", 200, 200],
				["theirs", 700, 100],
			],
		)
	})
})

describe("a whiteboard's canvas, looked around", () => {
	it("zooms about two fingers pinched apart, and moves with a wheel", () => {
		const made = board([box])
		made.send({ _tag: "PinchedViewport", x: 500, y: 400, scale: 2, dx: 0, dy: 0 })
		assert.strictEqual(made.model().camera.zoom, 2)
		const before = made.model().camera
		made.send({ _tag: "ScrolledWheel", x: 500, y: 400, dx: 40, dy: 30, zoom: false })
		assert.notDeepEqual(made.model().camera, before)
		// looking around changes nothing on the board
		assert.deepStrictEqual(placed(made.shapes()[0]), ["rect", 100, 100, 120, 80])
	})
})

// The keys a person reaches for first pick the tool their letter names.
describe("a whiteboard's canvas, picked by key", () => {
	it("picks each tool by its letter", () => {
		for (const [key, tool] of [
			["v", "select"],
			["h", "hand"],
			["r", "rect"],
			["d", "diamond"],
			["o", "ellipse"],
			["a", "arrow"],
			["l", "line"],
			["p", "pen"],
			["t", "text"],
			["n", "sticky"],
			["e", "eraser"],
			["f", "frame"],
		] as const) {
			const made = board()
			made.press(key)
			assert.strictEqual(made.state().tool, tool, key)
		}
	})

	// A design file keeps its own letters: A and F a frame, P the vector pen, Shift+P the pencil.
	it("leaves a design file's letters as they were", () => {
		for (const [key, tool, shift] of [
			["v", "select", false],
			["h", "hand", false],
			["f", "frame", false],
			["a", "frame", false],
			["r", "rect", false],
			["o", "ellipse", false],
			["l", "line", false],
			["l", "arrow", true],
			["t", "text", false],
			["p", "path", false],
			["p", "pen", true],
			["e", "eraser", false],
			["c", "comment", false],
		] as const) {
			const made = board([], true)
			made.send({ _tag: "PressedKey", key, repeat: false, ...keys, shift })
			assert.strictEqual(made.state().tool, tool, `${shift ? "shift+" : ""}${key}`)
		}
		// keys a design file never had stay without a tool there
		for (const key of ["d", "n"]) {
			const made = board([], true)
			made.press(key)
			assert.strictEqual(made.state().tool, "select", key)
		}
	})

	it("leaves S to the stroke's colors: it picks no tool", () => {
		const made = board()
		made.press("s")
		assert.strictEqual(made.state().tool, "select")
	})
})

// Enter on what is picked does what a double-click on it does.
describe("a whiteboard's canvas, typed into by Enter", () => {
	it("starts words in a picked box, centred, and keeps them with the box", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		const label = made.shapes().find((each) => each.parent === "a")
		assert.strictEqual(made.model().editing, label?.id ?? "no label")
		assert.strictEqual(label?.font?.align, "center")
		made.send({ _tag: "UpdatedDraft", text: "Login" })
		made.send({ _tag: "FinishedDraft" })
		assert.deepStrictEqual(
			made.shapes().map((each) => [each.kind, each.parent ?? null, each.text ?? null]),
			[
				["rect", null, null],
				["text", "a", "Login"],
			],
		)
	})

	it("opens a picked text and a picked note at their words", () => {
		for (const kind of ["text", "sticky"] as const) {
			const made = board([{ ...box, kind, text: "Ship it" }])
			made.drag([150, 130], [150, 130])
			made.press("Enter")
			assert.deepStrictEqual([made.model().editing, made.model().draft], ["a", "Ship it"], kind)
		}
	})

	it("does nothing with two picked, or with none", () => {
		const two = board([box, { ...box, id: "b", x: 400 }])
		two.send({ _tag: "PickedShapes", ids: ["a", "b"] })
		two.press("Enter")
		assert.strictEqual(two.model().editing, null)
		const none = board([box])
		none.press("Enter")
		assert.strictEqual(none.model().editing, null)
	})

	it("leaves Enter on a design file as it was", () => {
		const made = board([box], true)
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		assert.strictEqual(made.model().editing, null)
		assert.strictEqual(made.shapes().length, 1)
	})
})

// what the canvas asks its board to paste, on an empty board looking at 1000 by 800 from 0, 0
const asked = (shape: Shape) => {
	const result = reduce(
		{ label: "Board", shapes: [], selection: [], tool: "select", sketch: true, idPrefix: "t" },
		board().model(),
		{ _tag: "PastedLayers", shapes: [shape] },
	)
	const event = result.events[0]
	return event?._tag === "RequestedPaste" ? placed(event.shapes?.[0]) : null
}

describe("a whiteboard's canvas, pasted into from another board", () => {
	it("adds a file or library item beside occupied space, in view and in one undo", () => {
		const existing = [
			{ ...box, x: 100, y: 200, w: 800, h: 400 },
			{ ...box, id: "second", x: 920, y: 300 },
		]
		const shapes = [box, { ...box, id: "b", x: 300 }]
		const result = reduce(
			{
				label: "Board",
				shapes: existing,
				selection: [],
				tool: "select",
				sketch: true,
				idPrefix: "t",
			},
			board().model(),
			{ _tag: "AskedPaste", what: { _tag: "Layers", shapes, outside: true } },
		)
		const event = result.events.find((e) => e._tag === "RequestedPaste")
		if (event?.shapes === undefined) {
			throw new Error("No paste")
		}
		const { canvas } = pasteCanvas(
			canvasState(existing),
			{ shapes: event.shapes, pastes: 0 },
			"t",
			event.at,
		)
		const fresh = canvas.shapes.filter((s) => canvas.selection.includes(s.id))
		const first = fresh[0]
		if (!first) {
			throw new Error("No selection")
		}
		assert.isAbove(first.x, 1040)
		assert.deepStrictEqual(
			fresh.map((s) => s.x - first.x),
			[0, 200],
		)
		const { camera, size } = result.model
		for (const s of fresh) {
			assert.isAtLeast(s.x, camera.x)
			assert.isAtMost(s.x + s.w, camera.x + size.w / camera.zoom)
		}
		assert.deepStrictEqual(undoCanvas(canvas).shapes, existing)
	})
	it("brings what was copied out of view into the middle of the view, and leaves the rest where it was", () => {
		// copied where the other board was looking, far from here
		assert.deepStrictEqual(asked({ ...box, id: "x", x: 5000, y: 4000 }), [
			"rect",
			440,
			360,
			120,
			80,
		])
		// copied from a place this board is looking at: where it was
		assert.deepStrictEqual(asked({ ...box, id: "x" }), ["rect", 100, 100, 120, 80])
		// partly in view is in view
		assert.deepStrictEqual(asked({ ...box, id: "x", x: 950, y: 100 }), ["rect", 950, 100, 120, 80])
	})
})

// Words opened for typing take the caret a moment later. Letters typed in that moment reach the
// canvas, not the field: they are the words' first letters, never tool keys.
describe("a whiteboard's canvas, typed into at once", () => {
	it("keeps the letters typed before the field has the caret", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		made.press("L")
		made.press("o")
		assert.strictEqual(made.model().draft, "Lo")
		// L and O are tool keys: neither picked a tool
		assert.strictEqual(made.state().tool, "select")
		// the field takes over with what it holds, and the words are kept
		made.send({ _tag: "UpdatedDraft", text: "Login" })
		made.send({ _tag: "FinishedDraft" })
		assert.strictEqual(made.shapes().find((each) => each.parent === "a")?.text, "Login")
	})

	it("puts them first when the field's letters were heard before them", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		// a busy page: the field had the caret and heard "gin" before the canvas heard "L" and "o"
		made.send({ _tag: "UpdatedDraft", text: "gin" })
		made.press("L")
		made.press("o")
		assert.strictEqual(made.model().draft, "Login")
		// words opened again start afresh
		made.send({ _tag: "FinishedDraft" })
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		made.send({ _tag: "UpdatedDraft", text: "Login!" })
		made.press("x")
		assert.strictEqual(made.model().draft, "xLogin!")
	})

	it("does the same in a design: a letter typed before the field has the caret is kept", () => {
		const made = board([{ ...box, kind: "text", text: "" }], true)
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		assert.strictEqual(made.model().editing, "a")
		made.press("H")
		made.press("i")
		assert.strictEqual(made.model().draft, "Hi")
		assert.strictEqual(made.state().tool, "select")
	})

	it("lets go of the Space and Alt it was holding when the window loses the keyboard", () => {
		const made = board([box])
		made.send({ _tag: "PressedKey", key: " ", repeat: false, ...keys })
		made.send({ _tag: "PressedKey", key: "Alt", repeat: false, ...keys, alt: true })
		assert.isTrue(made.model().space)
		assert.isTrue(made.model().alt)
		made.send({ _tag: "BlurredWindow" })
		assert.isFalse(made.model().space)
		assert.isFalse(made.model().alt)
	})

	it("keeps a space, and ends the words at Escape, before the field has the caret", () => {
		const made = board()
		made.tool("text")
		made.drag([100, 100], [100, 100])
		const id = made.model().editing
		assert.isNotNull(id)
		// a fast typist: every key lands before the field has the caret
		for (const key of ["G", "o", " ", "n", "o", "w", "x"]) {
			made.press(key)
		}
		assert.strictEqual(made.model().draft, "Go nowx")
		// the space was a letter: the hand was not taken
		assert.isFalse(made.model().space)
		// Backspace takes the letter before
		made.press("Backspace")
		assert.strictEqual(made.model().draft, "Go now")
		// Escape ends the words and keeps them; the next key is a tool's again
		made.press("Escape")
		assert.strictEqual(made.model().editing, null)
		assert.strictEqual(made.shapes().find((each) => each.id === id)?.text, "Go now")
		made.press("p")
		assert.strictEqual(made.state().tool, "pen")
		assert.strictEqual(made.shapes().find((each) => each.id === id)?.text, "Go now")
	})

	it("adds only letters: a held key or a modified one is not words", () => {
		const made = board([{ ...box, kind: "text", text: "" }])
		made.drag([150, 130], [150, 130])
		made.press("Enter")
		made.send({ _tag: "PressedKey", key: "z", repeat: false, ...keys, mod: true })
		made.press("Shift")
		made.press("ArrowLeft")
		// the key a composition sends (the page drops keydowns marked composing before they get here)
		made.press("Process")
		made.press("Dead")
		assert.strictEqual(made.model().draft, "")
	})
})

const press = (made: ReturnType<typeof board>, key: string, held: Partial<typeof keys> = {}) =>
	made.send({ _tag: "PressedKey", key, repeat: false, ...keys, ...held })

const left = (made: ReturnType<typeof board>, id: string) =>
	made.shapes().find((each) => each.id === id)

// KIR-364: the keys another drawing tool has, beside kira's own: nothing is taken away. Kept as they
// were because they mean other things here: Alt+H and Alt+V (align centres here, spread there), and
// Tab (siblings here, a shape's type there).
describe("a whiteboard's canvas, with the other tool's keys beside its own", () => {
	const wide: Shape = { ...box, id: "b", name: "Wide", x: 300, y: 260, w: 60, h: 40 }
	it("picks the pen with X", () => {
		const made = board()
		press(made, "x")
		assert.strictEqual(made.state().tool, "pen")
	})

	it("goes back to 100% with Mod+0, as Shift+0 does", () => {
		const made = board([box])
		press(made, "=", { mod: true })
		assert.notStrictEqual(made.model().camera.zoom, 1)
		press(made, "0", { mod: true })
		assert.strictEqual(made.model().camera.zoom, 1)
	})

	it("zooms to the picked shapes with Shift+3, as Shift+2 does", () => {
		const made = board([box])
		made.drag([150, 130], [150, 130])
		press(made, "3", { shift: true })
		const alone = made.model().camera
		const again = board([box])
		again.drag([150, 130], [150, 130])
		press(again, "2", { shift: true })
		assert.deepStrictEqual(alone, again.model().camera)
		assert.isAbove(alone.zoom, 1)
	})

	it("aligns the picked shapes by Mod+Shift+an arrow, and the arrows alone still nudge", () => {
		const made = board([box, wide])
		press(made, "a", { mod: true })
		press(made, "ArrowLeft", { mod: true, shift: true })
		assert.deepStrictEqual([left(made, "a")?.x, left(made, "b")?.x], [100, 100])
		press(made, "ArrowDown", { mod: true, shift: true })
		const bottoms = made.shapes().map((each) => each.y + each.h)
		assert.strictEqual(new Set(bottoms).size, 1)
		const nudged = board([box])
		nudged.drag([150, 130], [150, 130])
		press(nudged, "ArrowRight")
		assert.strictEqual(left(nudged, "a")?.x, 101)
	})

	it("brings a shape to the front and sends it to the back with Mod+Shift+] and [", () => {
		const made = board([box, wide])
		made.drag([150, 130], [150, 130])
		press(made, "]", { mod: true, shift: true })
		assert.deepStrictEqual(
			made.shapes().map((each) => each.id),
			["b", "a"],
		)
		press(made, "[", { mod: true, shift: true })
		assert.deepStrictEqual(
			made.shapes().map((each) => each.id),
			["a", "b"],
		)
	})

	it("makes picked words a step larger or smaller with Mod+Shift+> and <", () => {
		const words: Shape = {
			id: "w",
			kind: "text",
			name: "Words",
			parent: null,
			x: 10,
			y: 10,
			w: 80,
			h: 24,
			text: "Hi",
		}
		const grown = board([words])
		press(grown, "a", { mod: true })
		press(grown, ">", { mod: true, shift: true })
		const shrunk = board([words])
		press(shrunk, "a", { mod: true })
		press(shrunk, "<", { mod: true, shift: true })
		const [big, small] = [left(grown, "w")?.font?.size, left(shrunk, "w")?.font?.size]
		assert.isDefined(big)
		assert.isDefined(small)
		assert.isAbove(big ?? 0, small ?? 0)
	})
})
