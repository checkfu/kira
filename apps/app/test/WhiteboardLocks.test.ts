import { assert, describe, it } from "vitest"
import type { Shape } from "../src/ui/uicontext/components/canvas/Scene.ts"
import { lockedIds } from "../src/whiteboard/Locks.ts"

const box = (id: string, more: Partial<Shape> = {}): Shape => ({
	id,
	kind: "rect",
	name: id,
	parent: null,
	x: 0,
	y: 0,
	w: 120,
	h: 80,
	...more,
})

describe("what Unlock all unlocks", () => {
	it("is every shape that is locked itself, and nothing when none is", () => {
		assert.deepStrictEqual(
			lockedIds([box("a"), box("b", { locked: true }), box("c", { locked: false })]),
			["b"],
		)
		assert.deepStrictEqual(lockedIds([box("a")]), [])
	})
})
