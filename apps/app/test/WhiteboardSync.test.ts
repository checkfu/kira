import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { carried, changesBetween } from "../src/whiteboard/Sync.ts"

const rect = (id: string, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	x: 0,
	y: 0,
	w: 10,
	h: 10,
	...more,
})

describe("what changed between two scenes", () => {
	it("is nothing for the same scene", () => {
		const scene = [rect("a")]
		assert.deepStrictEqual(changesBetween(scene, scene), [])
		assert.deepStrictEqual(changesBetween(scene, [rect("a")]), [])
	})

	it("names a new shape, on top", () => {
		const a = rect("a")
		const b = rect("b", { x: 5 })
		assert.deepStrictEqual(changesBetween([a], [a, b]), [{ _tag: "Create", shapes: [b] }])
	})

	it("makes a parent before what is inside it", () => {
		const group = rect("g", { kind: "group" })
		const child = rect("c", { parent: "g" })
		assert.deepStrictEqual(changesBetween([], [child, group]), [
			{ _tag: "Create", shapes: [group, child] },
		])
	})

	it("names only the top of what is gone", () => {
		const group = rect("g", { kind: "group" })
		const child = rect("c", { parent: "g" })
		const other = rect("o")
		assert.deepStrictEqual(changesBetween([group, child, other], [other]), [
			{ _tag: "Remove", ids: ["g"] },
		])
	})

	it("patches the fields that changed, and drops one that is gone with null", () => {
		const before = rect("a", { opacity: 0.5, rotation: 30 })
		const after = rect("a", { opacity: 1, x: 4 })
		assert.deepStrictEqual(changesBetween([before], [after]), [
			{ _tag: "Patch", patches: [{ id: "a", patch: { x: 4, opacity: 1, rotation: null } }] },
		])
	})

	it("tells a parent its children's new order, and a move into another parent", () => {
		const a = rect("a")
		const b = rect("b")
		const frame = rect("f", { kind: "frame" })
		// b sent to the back
		assert.deepStrictEqual(changesBetween([a, b], [b, a], "back"), [
			{ _tag: "Reorder", parent: null, order: ["b", "a"], moving: ["b"] },
		])
		assert.deepStrictEqual(changesBetween([a, b], [b, a], "front"), [
			{ _tag: "Reorder", parent: null, order: ["b", "a"], moving: ["a"] },
		])
		// a moved into the frame
		const inside = { ...a, parent: "f" }
		assert.deepStrictEqual(changesBetween([frame, a, b], [frame, inside, b]), [
			{ _tag: "Reparent", ids: ["a"], parent: "f", before: null },
		])
	})

	it("makes again a shape that became another kind", () => {
		const before = rect("a")
		const after = rect("a", { kind: "ellipse" })
		assert.deepStrictEqual(changesBetween([before], [after]), [
			{ _tag: "Remove", ids: ["a"] },
			{ _tag: "Create", shapes: [after] },
		])
	})

	it("carries a change as JSON would: without the fields that hold nothing", () => {
		assert.deepStrictEqual(carried([{ a: 1, b: undefined, c: [{ d: undefined, e: null }] }]), [
			{ a: 1, c: [{ e: null }] },
		])
	})
})
