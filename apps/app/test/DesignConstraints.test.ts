import { assert, describe, it } from "vitest"
import {
	constrained,
	CONSTRAINTS,
	constraintOf,
	heldStill,
	loosened,
	readOffset,
	shifted,
} from "../src/design/Constraints.ts"

// What a layer keeps to in its frame. Each check works out where the browser would draw the layer
// from its styles, so a change of constraint, a move or a resize is judged by what is seen.

type Styles = Readonly<Record<string, string>>

/** Where a layer's two edges are across its frame, as CSS places them; `drawn` is an auto size. */
const edgesOf = (own: Styles, room: number, drawn: number) => {
	const px = (value: string | undefined) => {
		const read = readOffset(value)
		return read === null ? null : (read.share * room) / 100 + read.px
	}
	const left = px(own["left"])
	const right = px(own["right"])
	const size = px(own["width"]) ?? (left !== null && right !== null ? room - left - right : drawn)
	const at = left ?? (right === null ? 0 : room - right - size)
	const moved = at - ((own["translate"] ?? "").startsWith("-50%") ? size / 2 : 0)
	return { left: moved, right: moved + size }
}

const merged = (own: Styles, more: Styles): Styles =>
	Object.fromEntries(Object.entries({ ...own, ...more }).filter(([, value]) => value !== ""))

const near = (got: { left: number; right: number }, want: { left: number; right: number }) => {
	assert.closeTo(got.left, want.left, 0.02)
	assert.closeTo(got.right, want.right, 0.02)
}

const at = { near: 30, size: 50, room: 200 }
const first = { position: "absolute", left: "30px", width: "50px" } satisfies Styles
const kept = (as: (typeof CONSTRAINTS)[number], picture = false) =>
	merged(first, constrained(first, "x", as, at, picture))

describe("what a layer keeps to in its frame", () => {
	it("is written as the CSS that does it, and read back from that", () => {
		assert.deepStrictEqual(kept("end"), { position: "absolute", width: "50px", right: "120px" })
		assert.deepStrictEqual(kept("inset"), { position: "absolute", left: "30px", right: "120px" })
		assert.deepStrictEqual(kept("stretch"), { position: "absolute", left: "15%", right: "60%" })
		assert.deepStrictEqual(kept("center"), {
			position: "absolute",
			width: "50px",
			left: "calc(50% - 45px)",
			translate: "-50%",
		})
		for (const picture of [false, true]) {
			for (const as of CONSTRAINTS) {
				assert.strictEqual(constraintOf(kept(as, picture), "x"), as)
			}
		}
		// at the frame's very edges, a share of nothing is still a share
		const whole = { near: 0, size: 200, room: 200 }
		assert.strictEqual(
			constraintOf(merged(first, constrained(first, "x", "stretch", whole, false)), "x"),
			"stretch",
		)
	})

	it("never moves the layer when it is changed, from any to any other", () => {
		for (const picture of [false, true]) {
			for (const from of CONSTRAINTS) {
				for (const to of CONSTRAINTS) {
					const before = kept(from, picture)
					const after = merged(before, constrained(before, "x", to, at, picture))
					assert.strictEqual(constraintOf(after, "x"), to, `${from} to ${to}`)
					near(edgesOf(after, 200, 50), { left: 30, right: 80 })
				}
			}
		}
	})

	it("says where the layer goes when its frame is 100 wider", () => {
		const wider = (as: (typeof CONSTRAINTS)[number]) => edgesOf(kept(as), 300, 50)
		near(wider("start"), { left: 30, right: 80 })
		near(wider("end"), { left: 130, right: 180 })
		near(wider("inset"), { left: 30, right: 180 })
		near(wider("center"), { left: 80, right: 130 })
		near(wider("stretch"), { left: 45, right: 120 })
		// a picture does not stretch by itself: its size is written, and says the same
		near(edgesOf(kept("inset", true), 300, 50), { left: 30, right: 180 })
		near(edgesOf(kept("stretch", true), 300, 50), { left: 45, right: 120 })
	})

	it("is the same after a move or a resize", () => {
		for (const picture of [false, true]) {
			for (const as of CONSTRAINTS) {
				const moved = merged(kept(as, picture), shifted(kept(as, picture), "x", 12, 12))
				assert.strictEqual(constraintOf(moved, "x"), as)
				near(edgesOf(moved, 200, 50), { left: 42, right: 92 })
			}
		}
		const inset = merged(kept("inset"), shifted(kept("inset"), "x", -10, 5))
		near(edgesOf(inset, 200, 50), { left: 20, right: 85 })
	})

	it("can be left where it is while its frame grows, whatever it keeps to", () => {
		for (const picture of [false, true]) {
			for (const as of CONSTRAINTS) {
				const own = kept(as, picture)
				// its frame's left goes 40 out and its right 60: the layer is 40 further from its left
				const after = merged(own, heldStill(own, "x", -40, 100))
				assert.strictEqual(constraintOf(after, "x"), as)
				near(edgesOf(after, 300, 50), { left: 70, right: 120 })
			}
		}
		const share = { position: "absolute", left: "0px", width: "50%" }
		near(edgesOf(merged(share, heldStill(share, "x", 0, 100)), 300, 0), { left: 0, right: 100 })
	})

	it("is taken off with the size it gave, the other way's untouched", () => {
		assert.deepStrictEqual(loosened(kept("inset"), "x", 50), { right: "", width: "50px" })
		const both = { ...kept("center"), top: "50%", translate: "-50% -50%" }
		assert.deepStrictEqual(loosened(both, "x", 50), { translate: "0 -50%" })
		assert.strictEqual(constraintOf(both, "y"), "center")
	})

	it("is the near edge for a layer with a size of its own and both edges, as CSS has it", () => {
		const own = { position: "absolute", left: "1px", right: "2px", width: "50px" }
		assert.strictEqual(constraintOf(own, "x"), "start")
		// an offset in another unit is left as it is
		assert.deepStrictEqual(shifted({ position: "absolute", left: "2rem" }, "x", 5, 5), {})
	})
})
