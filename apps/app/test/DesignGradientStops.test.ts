import { assert, describe, it } from "vitest"
import { FIRST_GRADIENT, readGradient, runAs, writeGradient } from "../src/design/Gradient.ts"
import type { Gradient } from "../src/design/Gradient.ts"
import { barred } from "../src/design/GradientBar.ts"
import {
	colorAt,
	distributed,
	quarterTurned,
	reversed,
	stopAdded,
	stopMoved,
	stopRemoved,
} from "../src/design/GradientStops.ts"

const gradient: Gradient = {
	...FIRST_GRADIENT,
	stops: [
		{ color: "#000000", at: 0 },
		{ color: "#ffffff", at: 50 },
		{ color: "#ff000080", at: 100 },
	],
}
const places = (each: Gradient | undefined) =>
	each?.stops.map((stop) => `${stop.color} ${stop.at}`).join(", ")

describe("a gradient's stops", () => {
	it("adds one in the color drawn there, in its place among the others", () => {
		assert.strictEqual(
			places(stopAdded(gradient, 25)),
			"#000000 0, #808080 25, #ffffff 50, #ff000080 100",
		)
		assert.strictEqual(colorAt(gradient.stops, 75), "#ff8080c0")
		// a token's color is not known here: the nearer stop's is taken
		const named = [
			{ color: "var(--brand)", at: 0 },
			{ color: "#fff", at: 100 },
		]
		assert.strictEqual(colorAt(named, 40), "var(--brand)")
		assert.strictEqual(colorAt(named, 60), "#fff")
	})

	it("carries one along, past another, and no further than the ends", () => {
		assert.strictEqual(places(stopMoved(gradient, 0, 70)), "#ffffff 50, #000000 70, #ff000080 100")
		assert.strictEqual(places(stopMoved(gradient, 1, 140)), "#000000 0, #ffffff 100, #ff000080 100")
	})

	it("takes one away, but never leaves fewer than two", () => {
		const two = stopRemoved(gradient, 1)
		assert.strictEqual(places(two), "#000000 0, #ff000080 100")
		assert.strictEqual(stopRemoved(two, 0), two)
	})

	it("reverses, evens out and turns a quarter", () => {
		const moved = stopMoved(gradient, 1, 20)
		assert.strictEqual(places(reversed(moved)), "#ff000080 0, #ffffff 80, #000000 100")
		assert.strictEqual(places(distributed(moved)), places(gradient))
		assert.deepStrictEqual(
			quarterTurned({ ...gradient, shape: { _tag: "Linear", angle: 300 } }).shape,
			{
				_tag: "Linear",
				angle: 30,
			},
		)
	})

	it("says each step of a carried knob from where it was pressed, so passing one loses nothing", () => {
		const from = writeGradient(gradient)
		const step = (index: number, at: number, off = false) =>
			({ _tag: "Carried", from, index, at, off, live: true }) as const
		// what is drawn by the second step already has the stop past its neighbor
		const first = barred(gradient, step(0, 60))
		assert.isDefined(first)
		assert.strictEqual(places(barred(first, step(0, 80))), "#ffffff 50, #000000 80, #ff000080 100")
		assert.strictEqual(places(barred(first, step(0, 80, true))), "#ffffff 50, #ff000080 100")
		assert.isUndefined(barred(gradient, { _tag: "Picked", index: 0 }))
	})

	it("reads back every gradient the editor makes", () => {
		for (const kind of ["Linear", "Radial", "Circle", "Conic"] as const) {
			for (const space of [null, "oklab", "oklch"]) {
				const made = [stopAdded(gradient, 33.333), reversed(gradient), quarterTurned(gradient)].map(
					(each) => ({ ...runAs(each, kind), space }),
				)
				for (const each of made) {
					assert.deepStrictEqual(readGradient(writeGradient(each)), each)
				}
			}
		}
	})
})
