import { assert, describe, it } from "vitest"
import { Drag, dragging, released, saidOf, shownBy, turnBegan } from "../src/design/Drag.ts"

// What a design's page is dragging: each state, each move, and each pair of drags a person
// can reach, where a second starts while the first is going.

const turn = Drag.Turning({
	from: 0,
	reach: 60,
	stood: 0,
	said: { layer: "a", styles: { rotate: "30deg" } },
})
const size = Drag.Sizing({ said: { layer: "a", styles: { width: "120px" } } })
const tint = Drag.Tinting({ said: { layer: "a", styles: { color: "#ff0000" } } })
const space = Drag.Spacing({
	spacing: "gap",
	value: 12,
	said: { layer: "a", styles: { "column-gap": "12px" } },
})
const move = Drag.Moving({
	said: { layer: "a", styles: { left: "10px", top: "20px" } },
	along: [{ layer: "b", styles: { left: "40px" } }],
})
const drags = [turn, size, space, tint, move] as const

describe("what a design's page is dragging", () => {
	it("says nothing and shows nothing moved when nothing is dragged", () => {
		assert.strictEqual(saidOf(Drag.None()), null)
		assert.deepStrictEqual(shownBy(Drag.None()), [])
	})

	it("tells the others the layer dragged, and draws those carried with it too", () => {
		for (const drag of drags) {
			assert.deepStrictEqual(saidOf(drag), drag.said)
		}
		assert.deepStrictEqual(shownBy(turn), [turn.said])
		assert.deepStrictEqual(shownBy(size), [size.said])
		assert.deepStrictEqual(shownBy(space), [space.said])
		assert.deepStrictEqual(shownBy(tint), [tint.said])
		assert.deepStrictEqual(shownBy(move), [move.said, ...move.along])
	})

	it("starts from nothing, and goes on as what it is now", () => {
		for (const drag of drags) {
			assert.deepStrictEqual(dragging(Drag.None(), drag), drag)
			assert.deepStrictEqual(dragging(drag, drag), drag)
		}
	})

	it("ends at nothing, whatever was dragged", () => {
		for (const drag of [Drag.None(), ...drags]) {
			assert.deepStrictEqual(released(drag), Drag.None())
		}
	})

	// The three drags on the canvas each hold the one pointer until they end, so none can follow
	// another. A color is pulled in its picker, off the canvas: if its end is never said (the
	// picker went away under the pointer), the next drag on the canvas finds it still going.
	it("lets a color still being pulled go when a drag on the canvas starts", () => {
		for (const next of [turn, size, move]) {
			const now = dragging(tint, next)
			assert.deepStrictEqual(now, next)
			// nothing of the color is told or drawn any more
			assert.deepStrictEqual(shownBy(now), shownBy(next))
		}
	})

	it("remembers where a turn began only while that turn lasts", () => {
		assert.deepStrictEqual(turnBegan(turn, false), { from: 0, reach: 60, stood: 0 })
		// a new press starts over, and no other drag lends its start
		assert.strictEqual(turnBegan(turn, true), null)
		assert.strictEqual(turnBegan(Drag.None(), false), null)
		assert.strictEqual(turnBegan(move, false), null)
	})
})
