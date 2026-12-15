import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { answerCanvas, canvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import type { CanvasState } from "../src/ui/uicontext/components/canvas/Editor.ts"
import { sceneToSvg } from "../src/ui/uicontext/components/canvas/Export.ts"
import { indexScene, Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { CanvasTool, reduce } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import type {
	CanvasViewportMessage,
	CanvasViewportModel,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"

// Frames on a whiteboard: a named region drawn with the Frame tool. It lies behind what is on the
// board, takes in what it is drawn around, and carries that along when it is moved by its title.

const keys = { shift: false, alt: false, mod: false }

/** A whiteboard's canvas and what it holds, worked by pointer and key as the page works it. */
const board = (shapes: ReadonlyArray<Shape> = []) => {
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
			sketch: true,
			idPrefix: "t",
		}
		const result = reduce(props, model, message)
		model = result.model
		for (const event of result.events) {
			state = answerCanvas(state, event, "t")
		}
	}
	/** a press, a drag and a let go: on a shape, on a frame's title (`label`), or on the bare board */
	const drag = (
		from: readonly [number, number],
		to: readonly [number, number],
		on: { readonly target: string | null; readonly label: boolean; readonly handle: string | null },
	) => {
		send({
			_tag: "PressedPointer",
			x: from[0],
			y: from[1],
			button: 0,
			clicks: 1,
			target: on.target,
			handle: on.handle,
			label: on.label,
			...keys,
		})
		send({
			_tag: "MovedPointer",
			x: (from[0] + to[0]) / 2,
			y: (from[1] + to[1]) / 2,
			target: on.target,
			pressed: true,
			...keys,
		})
		send({ _tag: "MovedPointer", x: to[0], y: to[1], target: on.target, pressed: true, ...keys })
		send({ _tag: "ReleasedPointer", x: to[0], y: to[1], target: on.target, ...keys })
	}
	return {
		tool: (tool: CanvasTool) => {
			state = { ...state, tool }
		},
		draw: (from: readonly [number, number], to: readonly [number, number]) =>
			drag(from, to, { target: null, label: false, handle: null }),
		/** a drag over a shape, as the eraser is dragged */
		over: (id: string | null, from: readonly [number, number], to: readonly [number, number]) =>
			drag(from, to, { target: id, label: false, handle: null }),
		byTitle: (id: string, from: readonly [number, number], to: readonly [number, number]) =>
			drag(from, to, { target: id, label: true, handle: null }),
		pull: (handle: string, from: readonly [number, number], to: readonly [number, number]) =>
			drag(from, to, { target: null, label: false, handle }),
		/** a double-click on a frame's title */
		titleTwice: (id: string, at: readonly [number, number]) => {
			for (const clicks of [1, 2]) {
				send({
					_tag: "PressedPointer",
					x: at[0],
					y: at[1],
					button: 0,
					clicks,
					target: id,
					handle: null,
					label: true,
					...keys,
				})
				send({ _tag: "ReleasedPointer", x: at[0], y: at[1], target: id, ...keys })
			}
		},
		send,
		undo: () => {
			state = answerCanvas(state, { _tag: "RequestedUndo" }, "t")
		},
		redo: () => {
			state = answerCanvas(state, { _tag: "RequestedRedo" }, "t")
		},
		shapes: () => state.shapes,
		selection: () => state.selection,
		model: () => model,
	}
}

const rect = (id: string, x: number, y: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w: 80,
	h: 40,
	// with a color, so it is held by its middle
	fills: [{ id: `${id}-fill`, color: "#A5D8FF" }],
})

const frames = (shapes: ReadonlyArray<Shape>) => shapes.filter((each) => each.kind === "frame")

const named = (shapes: ReadonlyArray<Shape>, id: string) => shapes.find((each) => each.id === id)

/** Where a shape is and what it is in. */
const placed = (shapes: ReadonlyArray<Shape>, id: string) => {
	const shape = named(shapes, id)
	return shape === undefined ? null : [shape.x, shape.y, shape.parent ?? null]
}

/** A board with a box in the middle of where the frame will be, one outside, and the frame drawn. */
const framed = () => {
	const it = board([rect("in", 150, 150), rect("out", 600, 100)])
	it.tool("frame")
	it.draw([100, 100], [400, 300])
	const frame = frames(it.shapes())[0]
	assert.isDefined(frame)
	return { it, frame: frame?.id ?? "" }
}

describe("a frame on a whiteboard", () => {
	it("is made by one drag with the Frame tool: one frame, named, picked", () => {
		const it = board()
		it.tool("frame")
		it.draw([100, 100], [400, 300])
		const made = frames(it.shapes())
		assert.strictEqual(made.length, 1)
		assert.deepStrictEqual(
			[made[0]?.x, made[0]?.y, made[0]?.w, made[0]?.h, made[0]?.name],
			[100, 100, 300, 200, "Frame 1"],
		)
		assert.deepStrictEqual(it.selection(), [made[0]?.id ?? ""])
	})

	it("takes in what its middle is drawn around, and lies behind everything else", () => {
		const { it, frame } = framed()
		assert.deepStrictEqual(placed(it.shapes(), "in"), [150, 150, frame])
		assert.deepStrictEqual(placed(it.shapes(), "out"), [600, 100, null])
		// the page's own shapes in paint order: the frame first, so nothing is under it
		const top = (indexScene(it.shapes()).children.get(null) ?? []).map((each) => each.id)
		assert.deepStrictEqual(top, [frame, "out"])
	})

	it("leaves out a shape whose middle is outside it, though its edge is inside", () => {
		const it = board([rect("edge", 380, 150)])
		it.tool("frame")
		it.draw([100, 100], [400, 300])
		assert.deepStrictEqual(placed(it.shapes(), "edge"), [380, 150, null])
	})

	it("moved by its title, moves what is inside it and not what is outside", () => {
		const { it, frame } = framed()
		it.tool("select")
		it.byTitle(frame, [110, 90], [160, 120])
		assert.deepStrictEqual(placed(it.shapes(), frame), [150, 130, null])
		assert.deepStrictEqual(placed(it.shapes(), "in"), [200, 180, frame])
		assert.deepStrictEqual(placed(it.shapes(), "out"), [600, 100, null])
	})

	it("is renamed by a double-click on its title: Enter keeps the new name", () => {
		const { it, frame } = framed()
		it.tool("select")
		it.titleTwice(frame, [110, 90])
		assert.strictEqual(it.model().editing, frame)
		assert.strictEqual(it.model().draft, "Frame 1")
		it.send({ _tag: "UpdatedDraft", text: "  This week  " })
		it.send({ _tag: "PressedDraftKey", key: "Enter", mod: false })
		assert.strictEqual(it.model().editing, null)
		assert.strictEqual(named(it.shapes(), frame)?.name, "This week")
		// its words are its name: a frame holds no text of its own
		assert.isUndefined(named(it.shapes(), frame)?.text)
	})

	it("keeps its name when the new one is left empty", () => {
		const { it, frame } = framed()
		it.tool("select")
		it.titleTwice(frame, [110, 90])
		it.send({ _tag: "UpdatedDraft", text: "   " })
		it.send({ _tag: "FinishedDraft" })
		assert.strictEqual(it.model().editing, null)
		assert.strictEqual(named(it.shapes(), frame)?.name, "Frame 1")
	})

	it("is resized by a handle, as a box is", () => {
		const { it, frame } = framed()
		it.tool("select")
		it.pull("se", [400, 300], [500, 360])
		const now = named(it.shapes(), frame)
		assert.deepStrictEqual([now?.x, now?.y, now?.w, now?.h], [100, 100, 400, 260])
	})

	it("is undone and redone as one step: the frame, where it lies and what it took in", () => {
		const { it, frame } = framed()
		const drawn = it.shapes()
		it.undo()
		assert.deepStrictEqual(frames(it.shapes()), [])
		assert.deepStrictEqual(placed(it.shapes(), "in"), [150, 150, null])
		it.redo()
		assert.deepStrictEqual(it.shapes(), drawn)
		assert.deepStrictEqual(placed(it.shapes(), "in"), [150, 150, frame])
	})

	it("undoes a rename and a move, each as its own step", () => {
		const { it, frame } = framed()
		it.tool("select")
		it.byTitle(frame, [110, 90], [160, 120])
		it.titleTwice(frame, [160, 120])
		it.send({ _tag: "UpdatedDraft", text: "Later" })
		it.send({ _tag: "PressedDraftKey", key: "Enter", mod: false })
		it.undo()
		assert.strictEqual(named(it.shapes(), frame)?.name, "Frame 1")
		assert.deepStrictEqual(placed(it.shapes(), "in"), [200, 180, frame])
		it.undo()
		assert.deepStrictEqual(placed(it.shapes(), "in"), [150, 150, frame])
		it.redo()
		it.redo()
		assert.strictEqual(named(it.shapes(), frame)?.name, "Later")
	})

	it("is erased by the eraser once it is empty; with something on it, that goes first", () => {
		const { it, frame } = framed()
		it.tool("eraser")
		// over the box inside it: the box goes, the frame stays
		it.over("in", [160, 160], [200, 180])
		assert.isUndefined(named(it.shapes(), "in"))
		assert.strictEqual(frames(it.shapes()).length, 1)
		// over the frame, now empty: it goes
		it.over(frame, [300, 250], [340, 270])
		assert.deepStrictEqual(frames(it.shapes()), [])
		assert.deepStrictEqual(placed(it.shapes(), "out"), [600, 100, null])
		it.undo()
		assert.strictEqual(frames(it.shapes()).length, 1)
	})

	it("with something on it is not taken by the eraser dragged over its bare part", () => {
		const { it } = framed()
		it.tool("eraser")
		it.over(frames(it.shapes())[0]?.id ?? "", [300, 250], [340, 270])
		assert.strictEqual(frames(it.shapes()).length, 1)
		assert.isDefined(named(it.shapes(), "in"))
	})
})

describe("a design file's frame", () => {
	// the same canvas without a whiteboard's look: a frame goes on top and takes nothing in
	it("is drawn as before: on top, around nothing", () => {
		let state: CanvasState = { ...canvasState([rect("in", 150, 150)]), tool: "frame" }
		let model = board().model()
		for (const message of [
			{
				_tag: "PressedPointer",
				x: 100,
				y: 100,
				button: 0,
				clicks: 1,
				target: null,
				handle: null,
				label: false,
				...keys,
			},
			{ _tag: "MovedPointer", x: 400, y: 300, target: null, pressed: true, ...keys },
			{ _tag: "ReleasedPointer", x: 400, y: 300, target: null, ...keys },
		] satisfies ReadonlyArray<CanvasViewportMessage>) {
			const result = reduce(
				{
					label: "File",
					shapes: state.shapes,
					selection: state.selection,
					tool: "frame",
					idPrefix: "t",
				},
				model,
				message,
			)
			model = result.model
			for (const event of result.events) {
				state = answerCanvas(state, event, "t")
			}
		}
		assert.deepStrictEqual(
			state.shapes.map((each) => [each.kind, each.parent ?? null]),
			[
				["rect", null],
				["frame", null],
			],
		)
	})
})

describe("a shape of a kind this page doesn't know", () => {
	// what an older page does with a kind made after it: the page reads each stored shape with
	// this schema and draws the ones it can read (WhiteboardPage.ts)
	it("is not read, so it is left out and nothing is drawn for it", () => {
		const read = Schema.decodeUnknownOption(Shape)
		assert.isTrue(
			Option.isNone(read({ id: "x", kind: "hologram", name: "Later", x: 0, y: 0, w: 10, h: 10 })),
		)
		assert.isTrue(
			Option.isSome(read({ id: "f", kind: "frame", name: "Frame 1", x: 0, y: 0, w: 10, h: 10 })),
		)
	})
})

const TheBoard = Html.component({
	name: "TheBoard",
	model: Schema.Struct({}),
	message: Schema.TaggedStruct("Never", {}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Board(h, {
			key: "board",
			props: {
				id: "w",
				label: "Plans",
				shapes: [
					// around the board's corner: a scene has no size, so only what lies there is in view
					{ id: "f", kind: "frame", name: "This week", x: -100, y: -100, w: 300, h: 200 },
					{ id: "a", kind: "rect", name: "Rectangle", parent: "f", x: 50, y: 20, w: 80, h: 40 },
				],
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

describe("the whiteboard's bar and board", () => {
	it("offers the Frame tool, named with F, and shows a frame's title over it", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBoard, {})
			// named with its key, as every tool is; that F picks it on the canvas is pinned with the
			// other letters in WhiteboardCanvas.test.ts
			// its line, as wide on screen at any zoom
			const styled = (style: RegExp) => Locator.and(Locator.attr("style", style))
			yield* page
				.expect(Locator.attr("data-shape", "f").pipe(styled(/2px \/ var\(--canvas-zoom, 1\)/u)))
				.toExist()
			yield* page.expect(Locator.attr("style", /--canvas-zoom: ?1/u)).toExist()
			const frame = HtmlLocator.role("button", { name: "Frame, F" })
			yield* page.expect(frame).toHaveAttribute("aria-pressed", "false")
			yield* page.click(frame)
			yield* page.expect(frame).toHaveAttribute("aria-pressed", "true")
			yield* page
				.expect(Locator.text("This week").pipe(Locator.and(Locator.attr("data-label", ""))))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 90_000)
})

describe("a frame's look on a whiteboard", () => {
	const sheet: Shape = {
		id: "f",
		kind: "frame",
		name: "This week",
		parent: null,
		x: 100,
		y: 100,
		w: 300,
		h: 200,
		clip: true,
		// as frames were kept before: white
		fills: [{ id: "f-f", color: "#FFFFFF" }],
	}
	const inside = { ...rect("in", 150, 150), parent: "f" }

	it("is picked by its line, and not by the room inside it", () => {
		const it = board([sheet, inside])
		const at = (x: number, y: number, target: string | null) => {
			it.over(target, [x, y], [x, y])
			return it.selection()
		}
		it.tool("select")
		assert.deepStrictEqual(at(101, 250, "f"), ["f"])
		assert.deepStrictEqual(at(300, 250, "f"), [])
		// and from just outside it
		assert.deepStrictEqual(at(97, 250, null), ["f"])
		assert.deepStrictEqual(at(170, 170, "in"), ["in"])
	})

	it("is a grey line and its name in a picture of the board, clipping what it holds", () => {
		const svg = sceneToSvg([sheet, inside], { sketch: true, background: null })?.svg ?? ""
		assert.include(svg, 'rx="8" fill="none" stroke="#BBBBBB" stroke-width="2"')
		assert.include(svg, "This week")
		assert.include(svg, "<clipPath")
	})

	it("is left out of a picture of itself: what it holds, to its edges", () => {
		const out = sceneToSvg([sheet, inside], { sketch: true, background: null, padding: 24 }, ["f"])
		assert.deepStrictEqual([out?.w, out?.h], [300, 200])
		assert.notInclude(out?.svg, "This week")
		assert.notInclude(out?.svg, "#BBBBBB")
		assert.include(out?.svg, "<clipPath")
	})
})
