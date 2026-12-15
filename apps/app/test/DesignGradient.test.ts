import { assert, describe, it } from "vitest"
import {
	FIRST_GRADIENT,
	readGradient,
	recolored,
	runAs,
	writeGradient,
} from "../src/design/Gradient.ts"

// A gradient is read from the CSS a layer keeps and written back to it: what an agent or a
// paste wrote stays the truth, and anything the editor can't show is left to the CSS field.

describe("a layer's gradient", () => {
	it("reads an angle, sides and stops, placing those written without a place", () => {
		assert.deepStrictEqual(readGradient("linear-gradient(45deg, #fff 10%, rgb(0, 0, 0) 90%)"), {
			shape: { _tag: "Linear", angle: 45 },
			space: null,
			stops: [
				{ color: "#fff", at: 10 },
				{ color: "rgb(0, 0, 0)", at: 90 },
			],
		})
		assert.deepStrictEqual(readGradient("linear-gradient(to right, red, var(--brand), blue)"), {
			shape: { _tag: "Linear", angle: 90 },
			space: null,
			stops: [
				{ color: "red", at: 0 },
				{ color: "var(--brand)", at: 50 },
				{ color: "blue", at: 100 },
			],
		})
	})

	it("leaves anything else to the CSS field", () => {
		assert.isUndefined(readGradient(""))
		assert.isUndefined(readGradient("url(/files/a.png)"))
		// where a stop in pixels is depends on the layer's size
		assert.isUndefined(readGradient("linear-gradient(red 20px, blue)"))
		assert.isUndefined(readGradient("linear-gradient(red 0% 50%, blue)"))
		assert.isUndefined(readGradient("linear-gradient(red, 30%, blue)"))
		assert.isUndefined(readGradient("linear-gradient(to top right, red, blue)"))
		assert.isUndefined(readGradient("repeating-linear-gradient(red, blue 10%)"))
		assert.isUndefined(readGradient("linear-gradient(red)"))
	})

	it("reads a radial and a conic one, and the color space of any", () => {
		assert.deepStrictEqual(readGradient("radial-gradient(red, blue)")?.shape, {
			_tag: "Radial",
			center: { x: 50, y: 50 },
			radius: { x: 70.71, y: 70.71 },
		})
		assert.deepStrictEqual(readGradient("radial-gradient(30% 40% at 10% 20%, red, blue)")?.shape, {
			_tag: "Radial",
			center: { x: 10, y: 20 },
			radius: { x: 30, y: 40 },
		})
		assert.deepStrictEqual(
			readGradient("conic-gradient(from 45deg at 50% 25% in oklch longer hue, red, blue 90deg)"),
			{
				shape: { _tag: "Conic", angle: 45, center: { x: 50, y: 25 } },
				space: "oklch longer hue",
				stops: [
					{ color: "red", at: 0 },
					{ color: "blue", at: 25 },
				],
			},
		)
		assert.strictEqual(readGradient("linear-gradient(in oklab, red, blue)")?.space, "oklab")
	})

	it("reads a circle in each way one is written, and keeps it a circle when it is written back", () => {
		const back = (css: string) => {
			const read = readGradient(css)
			return read === undefined ? undefined : writeGradient(read)
		}
		assert.strictEqual(
			back("radial-gradient(circle, red, blue)"),
			"radial-gradient(circle farthest-corner at 50% 50%, red 0%, blue 100%)",
		)
		assert.strictEqual(
			back("radial-gradient(closest-side circle at 20% 30%, red, blue)"),
			"radial-gradient(circle closest-side at 20% 30%, red 0%, blue 100%)",
		)
		assert.strictEqual(
			back("radial-gradient(circle 120px at top left, red, blue)"),
			"radial-gradient(circle 120px at 0% 0%, red 0%, blue 100%)",
		)
		// a length alone is a circle's
		assert.strictEqual(
			back("radial-gradient(80.5px at right, red, blue)"),
			"radial-gradient(circle 80.5px at 100% 50%, red 0%, blue 100%)",
		)
		assert.strictEqual(
			back("radial-gradient(circle at bottom in oklab, red, blue)"),
			"radial-gradient(circle farthest-corner at 50% 100% in oklab, red 0%, blue 100%)",
		)
		// what a circle can't be, and a place that says nothing, stay as they are written
		assert.isUndefined(readGradient("radial-gradient(circle 40%, red, blue)"))
		assert.isUndefined(readGradient("radial-gradient(circle 4em, red, blue)"))
		assert.isUndefined(readGradient("radial-gradient(circle at left left, red, blue)"))
	})

	it("spreads stops without a place between those beside them", () => {
		assert.deepStrictEqual(
			readGradient("linear-gradient(red 20%, lime, blue, white 80%)")?.stops.map((stop) => stop.at),
			[20, 40, 60, 80],
		)
	})

	it("runs the same colors another way, and reads back each way it writes", () => {
		for (const kind of ["Linear", "Radial", "Circle", "Conic"] as const) {
			for (const space of [null, "oklab", "oklch"]) {
				const made = { ...runAs(FIRST_GRADIENT, kind), space }
				assert.strictEqual(made.shape._tag, kind)
				assert.deepStrictEqual(readGradient(writeGradient(made)), made)
			}
		}
	})

	it("writes back what it read, and one stop recolored", () => {
		assert.deepStrictEqual(readGradient(writeGradient(FIRST_GRADIENT)), FIRST_GRADIENT)
		assert.strictEqual(
			writeGradient(recolored(FIRST_GRADIENT, 1, "#22aa55")),
			"linear-gradient(180deg, #ffffff 0%, #22aa55 100%)",
		)
	})
})
