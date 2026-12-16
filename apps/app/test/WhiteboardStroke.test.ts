import { assert, describe, it } from "vitest"
import { sketchRoute } from "../src/ui/uicontext/components/canvas/Sketch.ts"

// A hand-drawn line or arrow is drawn twice, as a pen goes over it again, and the second pass stays
// beside the first. SEEN on a long diagonal arrow: the two passes bowed apart on their own, up to
// four pixels, and read as two arrows side by side, not as one drawn by hand.

const numbers = (d: string) => (d.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number)

type Pt = readonly [number, number]

const along = (n: ReadonlyArray<number>): ReadonlyArray<Pt> => {
	const at = (t: number, i: number) => {
		const u = 1 - t
		return (
			u * u * u * n[i]! +
			3 * u * u * t * n[i + 2]! +
			3 * u * t * t * n[i + 4]! +
			t * t * t * n[i + 6]!
		)
	}
	return Array.from({ length: 1001 }, (_, k): Pt => [at(k / 1000, 0), at(k / 1000, 1)])
}

/** How far the second pass strays from the first, point by point: the most any of it is from the nearest of the first. */
const apart = (d: string) => {
	const [pass1, pass2] = d.split(/ (?=M)/u).map(numbers)
	assert.isDefined(pass1)
	assert.isDefined(pass2)
	assert.strictEqual(pass1!.length, 8)
	assert.strictEqual(pass2!.length, 8)
	const first = along(pass1!)
	return Math.max(
		...along(pass2!).map(([x, y]) => Math.min(...first.map(([u, v]) => Math.hypot(x - u, y - v)))),
	)
}

describe("a line drawn by hand", () => {
	it("goes over itself within a pixel or two, however long it is", () => {
		for (const id of ["a", "arrow-1", "n7", "w-4", "x", "long"]) {
			for (const to of [
				{ x: 600, y: 400 },
				{ x: 1200, y: -500 },
				{ x: 120, y: 60 },
			]) {
				const d = sketchRoute(id, { x: 0, y: 0 }, to, "straight", 1)
				assert.isAtMost(apart(d), 1.5, `${id} to ${to.x},${to.y}`)
			}
		}
	})

	it("stays within a few pixels of the straight line, however long it is", () => {
		for (const id of ["a", "arrow-1", "n7", "w-4", "x", "long"]) {
			const to = { x: 1200, y: 800 }
			const [pass1] = sketchRoute(id, { x: 0, y: 0 }, to, "straight", 1)
				.split(/ (?=M)/u)
				.map(numbers)
			const length = Math.hypot(to.x, to.y)
			// how far each sample of the line is from the straight one
			const off = along(pass1!).map(([x, y]) => Math.abs(x * to.y - y * to.x) / length)
			assert.isAtMost(Math.max(...off), 4, id)
		}
	})

	it("goes over itself no further at more roughness, and not at all at none", () => {
		const loose = sketchRoute("a", { x: 0, y: 0 }, { x: 600, y: 400 }, "straight", 2)
		assert.isAtMost(apart(loose), 3)
		const exact = sketchRoute("a", { x: 0, y: 0 }, { x: 600, y: 400 }, "straight", 0)
		assert.strictEqual(apart(exact), 0)
	})
})
