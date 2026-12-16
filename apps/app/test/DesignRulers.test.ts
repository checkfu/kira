import { assert, describe, it } from "vitest"
import { majorStep, rulerTicks } from "../src/design/Rulers.ts"

// The rulers' ticks: a label at a round number of the canvas's own pixels, whatever the zoom, and
// small ticks between while there is room for them.

describe("a ruler's ticks", () => {
	it("steps by a round number that keeps the labels apart as the zoom changes", () => {
		assert.strictEqual(majorStep(1), 100)
		assert.strictEqual(majorStep(2), 50)
		assert.strictEqual(majorStep(0.5), 200)
		assert.strictEqual(majorStep(0.1), 1000)
		assert.strictEqual(majorStep(8), 10)
		assert.strictEqual(majorStep(0.04), 2000)
	})

	it("labels the round numbers in view, each where it is drawn, with ticks between", () => {
		const ticks = rulerTicks(0, 400, 1)
		const labelled = ticks.filter((tick) => tick.label !== null)
		assert.deepStrictEqual(
			labelled.map((tick) => [tick.label, tick.px]),
			[
				["0", 0],
				["100", 100],
				["200", 200],
				["300", 300],
				["400", 400],
			],
		)
		// ten to a label: a tick every 10
		assert.strictEqual(ticks.length, 41)
		assert.isTrue(ticks.filter((tick) => tick.major).every((tick) => tick.label !== null))
	})

	it("starts at what the camera shows, panned and zoomed", () => {
		// the canvas from 160 on, at twice the size: 200 is 80 screen pixels in
		const ticks = rulerTicks(160, 400, 2)
		const first = ticks.find((tick) => tick.label !== null)
		assert.deepStrictEqual([first?.label, first?.px], ["200", 80])
		assert.isTrue(ticks.every((tick) => tick.px >= 0 && tick.px <= 400))
		// negative places are labelled with their sign
		assert.strictEqual(rulerTicks(-250, 300, 1).find((tick) => tick.at === -200)?.label, "-200")
	})

	it("labels farther apart as the canvas is seen from farther off", () => {
		const far = rulerTicks(0, 400, 0.1)
		assert.deepStrictEqual(
			far.filter((tick) => tick.label !== null).map((tick) => tick.label),
			["0", "1000", "2000", "3000", "4000"],
		)
		// small ticks every tenth of a label's step, never closer than 8 pixels
		assert.isTrue(far.length > 5)
	})

	it("counts fractions close up without drifting", () => {
		const near = rulerTicks(0, 200, 40)
		assert.deepStrictEqual(
			near.filter((tick) => tick.label !== null).map((tick) => tick.label),
			["0", "2", "4"],
		)
	})
})
