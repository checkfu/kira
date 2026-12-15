import { Effect } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { indexScene } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { previewOf } from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { Track } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { world } from "./world.ts"
import { keys, worked } from "./worked.ts"

// What is pasted lands where the pointer is, and what the eraser has crossed is faint until it is
// let go.

const box = (id: string, x: number, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y: 100,
	w: 100,
	h: 100,
	...more,
})
const filled = { fills: [{ id: "f", color: "#FFC9C9" }] }
const point = (x: number, y: number, target: string | null = null) =>
	({ _tag: "MovedPointer", x, y, target, pressed: false, ...keys }) as const
const key = (name: string) =>
	({ _tag: "PressedKey", key: name, repeat: false, ...keys, mod: true }) as const

const opened = (shapes: ReadonlyArray<Shape>) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Board, {
			id: "w",
			label: "Board",
			shapes,
			mark: 1,
			sending: false,
			peers: [],
			pins: [],
			shown: null,
			locked: false,
			prefix: "t",
		})
		yield* page.mounted(Track, { _tag: "MeasuredViewport", w: 900, h: 600 })
		yield* page.mounted(Track, { _tag: "ChangedFollow", x: 450, y: 300, w: 900, h: 600 })
		return page
	})

const last = (shapes: ReadonlyArray<Shape> | undefined) => {
	const made = shapes?.at(-1)
	return [made?.x, made?.y, made?.parent]
}

describe("a paste on a whiteboard", () => {
	it("is centred on the pointer, in the frame there, and where it was without one", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const frame = { ...box("f", 400), kind: "frame" as const, w: 300, h: 300 }
			const page = yield* opened([box("a", 0, filled), frame])
			const shapes = () => page.root.model()?.canvas.shapes
			yield* page.mounted(Track, point(50, 150, "a"))
			yield* page.mounted(Track, { _tag: "PressedPointer", ...press("a") })
			yield* page.mounted(Track, { _tag: "ReleasedPointer", x: 50, y: 150, target: "a", ...keys })
			yield* page.mounted(Track, key("c"))
			yield* page.mounted(Track, point(300, 500))
			yield* page.mounted(Track, key("v"))
			yield* TestHost.settle
			assert.deepStrictEqual(last(shapes()), [250, 450, null])
			yield* page.mounted(Track, point(600, 300, "f"))
			yield* page.mounted(Track, key("v"))
			yield* TestHost.settle
			assert.deepStrictEqual(last(shapes()), [550, 250, "f"])
			// off the canvas: where it was copied from, stepped aside
			yield* page.mounted(Track, { _tag: "LeftViewport" })
			yield* page.mounted(Track, key("v"))
			yield* TestHost.settle
			assert.deepStrictEqual(last(shapes()), [10, 110, null])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("from the menu goes where that was opened, and follows the board when it is scrolled", () => {
		const board = worked([], "select", [])
		board.send(point(300, 200))
		board.send({ _tag: "OpenedMenu", target: null, mod: false })
		board.send({ _tag: "LeftViewport" })
		board.send({ _tag: "AskedPaste", what: { _tag: "Text", text: "Hi" }, menu: true })
		const { x, y, w, h } = board.first()
		assert.deepStrictEqual([x + Math.floor(w / 2), y + Math.floor(h / 2)], [300, 200])
		const moved = worked([], "select", [])
		moved.send(point(300, 200))
		moved.send({ _tag: "ScrolledWheel", x: 300, y: 200, dx: 1000, dy: 0, zoom: false })
		assert.deepInclude(moved.events("v", { ...keys, mod: true })[0], {
			_tag: "RequestedPaste",
			at: { x: 1300, y: 200, into: null },
		})
	})
})

const press = (target: string) => ({
	x: 50,
	y: 150,
	target,
	button: 0,
	clicks: 1,
	handle: null,
	label: false,
	...keys,
})

describe("the eraser", () => {
	it("dims what it crosses until it is let go, and Alt gives it back", () => {
		const shapes = [
			box("a", 0, filled),
			{ ...box("g", 200), kind: "group" as const },
			box("b", 200, { ...filled, parent: "g", opacity: 0.5 }),
		]
		const board = worked(shapes, "eraser", [])
		const faint = () =>
			[
				...previewOf(
					{ label: "Board", shapes: board.shapes(), selection: [], tool: "eraser" },
					indexScene(board.shapes()),
					board.gesture(),
				).values(),
			].map((each) => [each.id, each.opacity])
		const over = (x: number, target: string | null, alt = false) =>
			board.send({ _tag: "MovedPointer", x, y: 150, target, pressed: true, ...keys, alt })
		board.send({ _tag: "PressedPointer", ...press("a") })
		assert.deepStrictEqual(faint(), [["a", 0.2]])
		// a group is faint by what is in it
		over(250, "b")
		assert.deepStrictEqual(faint(), [
			["a", 0.2],
			["b", 0.1],
		])
		// off it first: with Alt held, the way back over it would give it back as well
		over(150, null)
		over(50, "a", true)
		assert.deepStrictEqual(faint(), [["b", 0.1]])
		board.send({ _tag: "ReleasedPointer", x: 50, y: 150, target: "a", ...keys, alt: true })
		assert.deepStrictEqual(
			board.shapes().map((each) => each.id),
			["a"],
		)
	})

	it("takes what a quick stroke went over between two places it was seen at", () => {
		// SEEN in a browser: a quick stroke went through a box's two sides and left it
		const shapes = [box("a", 0), box("b", 300, filled), box("c", 600)]
		const board = worked(shapes, "eraser", [])
		board.pull(null, [-40, 150], [580, 150])
		assert.deepStrictEqual(
			board.shapes().map((each) => each.id),
			["c"],
		)
		board.undo()
		assert.strictEqual(board.shapes().length, 3)
	})
})
