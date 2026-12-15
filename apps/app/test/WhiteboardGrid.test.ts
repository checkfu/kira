import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { gridSpacing } from "../src/ui/uicontext/components/canvas/Camera.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import type {
	CanvasTool,
	CanvasViewportProps,
} from "../src/ui/uicontext/components/canvas/Viewport.core.ts"
import { Board } from "../src/whiteboard/Board.ts"
import { CELL } from "../src/whiteboard/Choices.ts"
import { world } from "./world.ts"
import { keys, worked } from "./worked.ts"

// The grid as something to land on, and lining up with the shapes around as a choice.

const box = (id: string, x: number, y: number): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x,
	y,
	w: 100,
	h: 50,
})
const mod = { ...keys, mod: true }
const on = (
	shapes: ReadonlyArray<Shape>,
	tool: CanvasTool = "select",
	more: Partial<CanvasViewportProps> = { snapGrid: CELL },
) => worked(shapes, tool, shapes.length === 0 ? [] : ["a"], {}, more)
const placeOf = ({ x, y, w, h }: Shape) => [x, y, w, h]

/** The shape `a`, taken hold of in its middle and let go this far on. */
const dragged = (
	board: ReturnType<typeof on>,
	by: readonly [number, number],
	held: typeof keys = keys,
) => {
	const { x, y, w, h } = board.first()
	const at = { x: x + w / 2, y: y + h / 2 }
	board.send({
		_tag: "PressedPointer",
		...at,
		button: 0,
		clicks: 1,
		target: "a",
		handle: null,
		label: false,
		...keys,
	})
	const to = { x: at.x + by[0], y: at.y + by[1], target: "a" }
	board.send({ _tag: "MovedPointer", ...to, pressed: true, ...held })
	board.send({ _tag: "ReleasedPointer", ...to, ...held })
	return placeOf(board.first())
}

describe("a board's grid", () => {
	it("is what a moved shape lands on, unless Ctrl/Cmd is held", () => {
		assert.deepStrictEqual(dragged(on([box("a", 3, 3)]), [34, 11]), [40, 20, 100, 50])
		assert.deepStrictEqual(dragged(on([box("a", 3, 3)]), [34, 11], mod), [37, 14, 100, 50])
		// Shift holds it to its line, on the grid or off it
		assert.deepStrictEqual(
			dragged(on([box("a", 3, 3)]), [34, 11], { ...keys, shift: true }),
			[40, 3, 100, 50],
		)
	})

	it("is what is drawn and sized lands on", () => {
		const drawn = on([], "rect")
		drawn.pull(null, [103, 96], [171, 152])
		assert.deepStrictEqual(placeOf(drawn.first()), [100, 100, 80, 60])
		const free = on([], "rect")
		free.pull(null, [103, 96], [171, 152], mod)
		assert.deepStrictEqual(placeOf(free.first()), [103, 96, 68, 56])
		// the edge dragged lands on it, and the others stay
		const sized = on([box("a", 3, 3)])
		sized.pull("e", [105, 20], [131, 20])
		assert.deepStrictEqual(placeOf(sized.first()), [3, 3, 117, 50])
		const line = on([], "line")
		line.pull(null, [9, 11], [95, 47])
		const { from, to } = line.first()
		assert.deepStrictEqual(
			[from, to].map((end) => [end?.x, end?.y]),
			[
				[0, 20],
				[100, 40],
			],
		)
	})

	it("is how far an arrow key goes", () => {
		const board = on([box("a", 3, 3)])
		board.press("ArrowRight")
		board.press("ArrowDown")
		assert.deepStrictEqual(placeOf(board.first()), [23, 23, 100, 50])
		const plain = on([box("a", 3, 3)], "select", {})
		plain.press("ArrowRight")
		assert.deepStrictEqual(placeOf(plain.first()), [4, 3, 100, 50])
	})

	it("is drawn where it is, with no dot between its lines however near", () => {
		assert.strictEqual(gridSpacing(1, CELL, CELL), 20)
		assert.strictEqual(gridSpacing(5, CELL, CELL), 100)
		// far out, every second line or fourth
		assert.strictEqual(gridSpacing(0.25, CELL, CELL), 20)
	})
})

describe("lining up with other shapes", () => {
	it("is a choice, by Alt+S and in the menus", async () => {
		const near = [box("a", 0, 0), box("b", 300, 4)]
		assert.deepStrictEqual(dragged(on(near, "select", { snap: true }), [50, 2]), [50, 4, 100, 50])
		assert.deepStrictEqual(dragged(on(near, "select", { snap: false }), [50, 2]), [50, 2, 100, 50])
		const asks = on(near, "select", { snap: true, snapChoice: true })
		assert.deepStrictEqual(asks.events("s", { ...keys, alt: true }), [
			{ _tag: "RequestedSnap", on: false },
		])
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Board, {
				id: "w",
				label: "Board",
				shapes: near,
				mark: 1,
				sending: false,
				peers: [],
				pins: [],
				shown: null,
				locked: false,
				prefix: "t",
			})
			yield* TestHost.settle
			const choice = HtmlLocator.role("menuitemcheckbox", { name: /^Snap to objects/u })
			yield* page.click(HtmlLocator.role("button", { name: "Board menu" }))
			yield* page.fire(HtmlLocator.role("menuitem", { name: "Preferences" }), "keydown", {
				key: "ArrowRight",
			})
			yield* TestHost.settle
			yield* page.expect(choice).toHaveAttribute("aria-checked", "true")
			yield* page.click(choice)
			yield* TestHost.settle
			yield* page.expect(choice).toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
