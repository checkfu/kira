import { assert, describe, it } from "vitest"
import { FIRST_GRADIENT, readGradient, runAs, writeGradient } from "../src/design/Gradient.ts"
import type { Gradient } from "../src/design/Gradient.ts"
import { handlesOf, pulled, pullOf } from "../src/design/GradientPull.ts"
import type { Pull } from "../src/design/GradientPull.ts"

const size = { width: 200, height: 100 }
const three: Gradient = {
	...FIRST_GRADIENT,
	stops: [
		{ color: "red", at: 0 },
		{ color: "lime", at: 25 },
		{ color: "blue", at: 100 },
	],
}
const placesOf = (gradient: Gradient) =>
	handlesOf(gradient, size).pulls.map(
		({ pull, at }) => `${pull} ${Math.round(at.x)},${Math.round(at.y)}`,
	)
const css = (gradient: Gradient, pull: Pull, x: number, y: number) =>
	writeGradient(pulled(gradient, pull, { x, y }, size))

describe("a gradient's handles on the canvas", () => {
	it("puts a linear one's along its line, from its first stop to its last", () => {
		assert.deepStrictEqual(placesOf(three), ["start 100,0", "stop:1 100,25", "end 100,100"])
		assert.deepStrictEqual(placesOf({ ...three, shape: { _tag: "Linear", angle: 90 } }), [
			"start 0,50",
			"stop:1 50,50",
			"end 200,50",
		])
	})

	it("puts a radial one's at its center and its reach, and a conic one's at its center and start", () => {
		assert.deepStrictEqual(placesOf(runAs(three, "Radial")), [
			"center 100,50",
			"radius-x 200,50",
			"radius-y 100,100",
		])
		assert.deepStrictEqual(
			placesOf({
				...three,
				shape: { _tag: "Conic", angle: 90, center: { x: 25, y: 50 } },
			}),
			["center 50,50", "angle 85,50"],
		)
	})

	it("turns a linear one by its end, the other end staying, the stops between keeping their share", () => {
		// the start stays at the left edge: its end carried to the middle makes it half as long
		assert.strictEqual(
			css({ ...three, shape: { _tag: "Linear", angle: 90 } }, "end", 100, 50),
			"linear-gradient(90deg, red 0%, lime 12.5%, blue 50%)",
		)
		// near an edge it is on it
		assert.strictEqual(
			css({ ...three, shape: { _tag: "Linear", angle: 90 } }, "end", 197, 53),
			"linear-gradient(90deg, red 0%, lime 25%, blue 100%)",
		)
		// an end carried onto the other says nothing
		assert.strictEqual(css(three, "end", 100, 0), writeGradient(three))
	})

	it("slides a stop between along the line, wherever the pointer is beside it", () => {
		assert.strictEqual(
			css(three, "stop:1", 180, 75),
			"linear-gradient(180deg, red 0%, lime 75%, blue 100%)",
		)
	})

	it("carries a center and a reach in percent of the layer, and a conic start by its angle", () => {
		const radial = runAs(FIRST_GRADIENT, "Radial")
		const conic = runAs(FIRST_GRADIENT, "Conic")
		assert.include(css(radial, "center", 40, 20), "50% 50% at 20% 20%")
		assert.include(css(radial, "radius-x", 150, 0), "25% 50% at 50% 50%")
		assert.include(css(radial, "radius-y", 0, 50), "50% 1% at 50% 50%")
		assert.include(css(conic, "angle", 180, 50), "from 90deg at 50% 50%")
		assert.include(css(conic, "angle", 100, 20), "from 0deg at 50% 50%")
	})

	it("carries a circle's one reach in pixels, as far one way as another", () => {
		const circle = runAs(FIRST_GRADIENT, "Circle")
		// to the farthest corner of 200 by 100
		assert.deepStrictEqual(placesOf(circle), ["center 100,50", "reach 212,50"])
		assert.include(css(circle, "reach", 130, 90), "circle 50px at 50% 50%")
		// on the edge when it is near it
		assert.include(css(circle, "reach", 197, 50), "circle 100px at 50% 50%")
		assert.include(css(circle, "center", 50, 25), "circle farthest-corner at 25% 25%")
	})

	it("makes only gradients that read back as they are", () => {
		for (const kind of ["Linear", "Radial", "Circle", "Conic"] as const) {
			const gradient = runAs(three, kind)
			for (const { pull } of handlesOf(gradient, size).pulls) {
				for (const [x, y] of [
					[-31, 17],
					[77, 133],
					[123.4, 56.7],
				] as const) {
					const next = pulled(gradient, pull, { x, y }, size)
					assert.deepStrictEqual(readGradient(writeGradient(next)), next)
				}
			}
		}
	})

	it("reads a handle's name, and no other", () => {
		assert.strictEqual(pullOf("stop:2"), "stop:2")
		assert.strictEqual(pullOf("radius-x"), "radius-x")
		assert.isUndefined(pullOf("stop:x"))
		assert.isUndefined(pullOf(undefined))
	})
})
