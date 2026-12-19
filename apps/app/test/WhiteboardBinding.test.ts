import { assert, describe, it } from "vitest"
import {
	bindDistance,
	gapFor,
	holdAt,
	sideMiddles,
} from "../src/ui/uicontext/components/canvas/Binding.ts"
import {
	applyChanges,
	connectorEnds,
	indexScene,
	runCommand,
} from "../src/ui/uicontext/components/canvas/Scene.ts"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { keys, worked } from "./worked.ts"

// How an end of an arrow is on a shape: at a place on its line, at one inside it, or facing the
// other end; and how it goes with the shape.

const box: Shape = {
	id: "b",
	kind: "rect",
	name: "Box",
	parent: null,
	x: 100,
	y: 100,
	w: 200,
	h: 200,
}

type Made = ReturnType<typeof worked>

const arrowOf = (made: Made) => made.shapes().find((each) => each.kind === "arrow")

const ends = (shapes: ReadonlyArray<Shape>) => {
	const arrow = shapes.find((each) => each.kind === "arrow")
	return arrow === undefined
		? []
		: connectorEnds(indexScene(shapes), arrow).map((p) => [Math.round(p.x), Math.round(p.y)])
}

/** An arrow drawn from open board to `to`. */
const drawn = (
	to: readonly [number, number],
	held = keys,
	shapes: ReadonlyArray<Shape> = [box],
) => {
	const made = worked(shapes, "arrow", [])
	made.pull([-200, 160], to, held)
	return made
}

describe("where an arrow's end is put on a shape", () => {
	it("keeps its place on the line when let go near it, wherever the other end goes", () => {
		const made = drawn([106, 160])
		assert.deepStrictEqual(arrowOf(made)?.to, {
			x: 106,
			y: 160,
			shape: "b",
			fixed: [0, 0.3],
			mode: "orbit",
		})
		assert.deepStrictEqual(ends(made.shapes())[1], [94, 160])
		// the other end goes over the box: still on the left side
		const id = arrowOf(made)?.id ?? ""
		const above = applyChanges(made.shapes(), [
			{ _tag: "Patch", patches: [{ id, patch: { from: { x: 200, y: -300 } } }] },
		])
		assert.deepStrictEqual(ends(above)[1], [94, 160])
	})

	it("faces the other end when let go in the middle, and keeps a place inside elsewhere", () => {
		assert.deepStrictEqual(arrowOf(drawn([210, 190]))?.to, { x: 210, y: 190, shape: "b" })
		const inside = drawn([140, 160])
		assert.deepStrictEqual(arrowOf(inside)?.to?.mode, "inside")
		assert.deepStrictEqual(ends(inside.shapes())[1], [140, 160])
	})

	it("is its own with Mod held, and keeps its place inside with Alt", () => {
		assert.deepStrictEqual(arrowOf(drawn([200, 200], { ...keys, mod: true }))?.to, {
			x: 200,
			y: 200,
		})
		const pinned = drawn([200, 200], { ...keys, alt: true })
		assert.deepStrictEqual(ends(pinned.shapes())[1], [200, 200])
	})

	it("goes to the middle of a side when let go near it", () => {
		const made = drawn([97, 205])
		assert.deepStrictEqual(arrowOf(made)?.to?.fixed, [0, 0.5])
		assert.deepStrictEqual(ends(made.shapes())[1], [94, 200])
	})

	it("is changed the same ways when it is dragged later", () => {
		const made = drawn([106, 160])
		made.send({ _tag: "PressedKey", key: "Escape", repeat: false, ...keys })
		const id = arrowOf(made)?.id ?? ""
		const again = worked(made.shapes(), "select", [id])
		again.pull([94, 160], [160, 96])
		assert.deepStrictEqual(arrowOf(again)?.to?.fixed, [0.3, 0])
		again.pull([160, 94], [200, 200], { ...keys, mod: true })
		assert.deepStrictEqual(arrowOf(again)?.to, { x: 200, y: 200 })
	})

	it("reaches a little further when zoomed out, and stops clear of its own line", () => {
		assert.deepStrictEqual(
			[bindDistance(2), bindDistance(1), bindDistance(0.5), bindDistance(0.1)],
			[15, 15, 20, 30],
		)
		assert.deepStrictEqual([gapFor(undefined), gapFor(4)], [6, 7])
		// off a corner it is still on the line, not inside
		assert.strictEqual(holdAt(box, { x: 88, y: 88 }, { zoom: 1, inside: false }).mode, "orbit")
	})
})

const to = (end: Shape["to"], rotation: number) =>
	ends([
		{ ...box, rotation },
		{ ...box, id: "a", kind: "arrow", from: { x: 600, y: 200 }, to: end },
	])[1]

// SEEN in a browser (KIR-1229): an arrow let go over a shape's words bound to the words' label,
// ran inside the outline to the text, and named an id the door never lists.
describe("an end let go over a shape's words", () => {
	const words: Shape = {
		id: "b-label",
		kind: "text",
		name: "Words",
		parent: "b",
		x: 150,
		y: 185,
		w: 100,
		h: 30,
		text: "From the door",
	}

	it("binds to the shape that holds them, and stops at its outline", () => {
		const made = drawn([200, 200], keys, [box, words])
		assert.strictEqual(arrowOf(made)?.to?.shape, "b")
		// where it would stop on the shape with no words: at its outline, with the gap
		const bare = drawn([200, 200])
		assert.deepStrictEqual(arrowOf(made)?.to, arrowOf(bare)?.to)
		assert.deepStrictEqual(ends(made.shapes())[1], ends(bare.shapes())[1])
	})
})

describe("an end on a shape that turns", () => {
	const turned: Shape = { ...box, rotation: 45 }

	it("is on the side as it is drawn", () => {
		// the turned box's right corner is at 200 + 100√2, its upper right side half way to the top
		const far = Math.SQRT1_2 * 100
		const middle = sideMiddles(turned)[0]
		assert.closeTo(middle?.x ?? 0, 200 + far, 0.01)
		assert.closeTo(middle?.y ?? 0, 200 - far, 0.01)
		const made = drawn([200 + far + 3, 200 - far - 3], keys, [turned])
		assert.deepStrictEqual(arrowOf(made)?.to?.fixed, [0.5, 0])
		const off = (100 + 6) * Math.SQRT1_2
		assert.deepStrictEqual(ends(made.shapes())[1], [Math.round(200 + off), Math.round(200 - off)])
	})

	it("goes round with it, with a place and without", () => {
		const right = { x: 300, y: 200, shape: "b", fixed: [1, 0.5], mode: "orbit" } as const
		assert.deepStrictEqual(to(right, 0), [306, 200])
		assert.deepStrictEqual(to(right, 90), [200, 306])
		const facing = { x: 200, y: 200, shape: "b" }
		assert.deepStrictEqual(to(facing, 0), [306, 200])
		// its corner now points at the other end
		assert.isAtLeast(to(facing, 45)?.[0] ?? 0, 341)
	})

	it("goes to the other side when both are turned over", () => {
		const arrow: Shape = {
			...box,
			id: "a",
			kind: "arrow",
			from: { x: 0, y: 160 },
			to: { x: 100, y: 160, shape: "b", fixed: [0, 0.3], mode: "orbit" },
		}
		const flipped = (selection: ReadonlyArray<string>) =>
			applyChanges(
				[box, arrow],
				runCommand([box, arrow], selection, "flip-x", () => "n").changes,
			).find((each) => each.id === "a")?.to?.fixed
		assert.deepStrictEqual(flipped(["a", "b"]), [1, 0.3])
		assert.deepStrictEqual(flipped(["a"]), [0, 0.3])
	})
})

it("an arrow over a shape shows which one it would be on before it is pressed", () => {
	const made = worked([box], "arrow", [])
	const over = (x: number, mod: boolean) => {
		made.send({ _tag: "MovedPointer", by: "mouse", x, y: 160, ...keys, mod })
		return made.hover()
	}
	assert.strictEqual(over(90, false), "b")
	assert.isNull(over(90, true))
	assert.isNull(over(60, false))
})
