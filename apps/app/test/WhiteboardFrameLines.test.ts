import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { keys, worked } from "./worked.ts"

// Lines and frames: SEEN in a browser, an arrow from a box in a frame to one outside it was cut off
// at the frame's edge, its head gone, and one started at that box's edge did not hold on to it.

const shape = (id: string, kind: Shape["kind"], more: Partial<Shape>): Shape => ({
	id,
	kind,
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 100,
	h: 100,
	...more,
})

const frame = shape("f", "frame", { w: 400, h: 400 })
const inside = shape("in", "rect", { parent: "f", x: 100, y: 100 })
// filled, so a press inside it takes hold of it
const other = shape("in2", "rect", {
	parent: "f",
	x: 100,
	y: 280,
	fills: [{ id: "in2-f", color: "#FFC9C9" }],
})
const outside = shape("out", "rect", { x: 600, y: 100 })
const BOARD = [frame, inside, other, outside]

type Made = ReturnType<typeof worked>

const line = (made: Made) => made.shapes().find((each) => each.kind === "arrow")

const drawn = (from: readonly [number, number], to: readonly [number, number]) => {
	const made = worked(BOARD, "arrow", [])
	made.pull(null, from, to)
	return made
}

const moved = (made: Made, id: string, dx: number) => {
	const at = made.shapes().find((each) => each.id === id)
	const x = (at?.x ?? 0) + 50
	const y = (at?.y ?? 0) + 50
	const went = worked(made.shapes(), "select", [id])
	for (const message of [
		{ _tag: "PressedPointer", x, y, button: 0, clicks: 1, handle: null, label: false } as const,
		{ _tag: "MovedPointer", x: x + dx, y, pressed: true } as const,
		{ _tag: "ReleasedPointer", x: x + dx, y } as const,
	]) {
		went.send({ ...message, target: id, ...keys })
	}
	return went
}

describe("a line and a frame", () => {
	it("holds on to a shape in a frame from just off its edge, as to one outside", () => {
		const made = drawn([203, 150], [597, 150])
		assert.strictEqual(line(made)?.from?.shape, "in")
		assert.strictEqual(line(made)?.to?.shape, "out")
	})

	it("is on the board, where nothing cuts it off, when it leaves the frame", () => {
		assert.isNull(line(drawn([203, 150], [597, 150]))?.parent)
		// its far end on nothing
		assert.isNull(line(drawn([203, 150], [500, 380]))?.parent)
	})

	it("is in the frame with both its ends", () => {
		assert.strictEqual(line(drawn([150, 203], [150, 277]))?.parent, "f")
		assert.strictEqual(line(drawn([20, 20], [60, 60]))?.parent, "f")
	})

	it("goes out with the shape it is on, and comes back with it, one step each", () => {
		const made = drawn([150, 203], [150, 277])
		const out = moved(made, "in2", 500)
		assert.isNull(out.shapes().find((each) => each.id === "in2")?.parent)
		assert.isNull(line(out)?.parent)
		const back = moved(out, "in2", -500)
		assert.strictEqual(line(back)?.parent, "f")
		back.undo()
		assert.isNull(line(back)?.parent)
	})
})
