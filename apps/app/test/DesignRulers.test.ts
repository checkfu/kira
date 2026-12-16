import { assert, describe, it } from "vitest"
import { guidesAfter, guidesOnScreen, majorStep, rulerTicks } from "../src/design/Rulers.ts"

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

// The guides dragged out of the rulers: where a drag leaves them, and where they are on the stage.

describe("ruler guides", () => {
	const some = { x: [100, 300], y: [50] }

	it("adds one where a drag from a ruler is let go, in order and once", () => {
		assert.deepStrictEqual(guidesAfter(some, { axis: "x", was: null, at: 200 }), {
			x: [100, 200, 300],
			y: [50],
		})
		assert.deepStrictEqual(guidesAfter(some, { axis: "y", was: null, at: 10 }), {
			x: [100, 300],
			y: [10, 50],
		})
		// one already there is not doubled
		assert.deepStrictEqual(guidesAfter(some, { axis: "x", was: null, at: 100 }), some)
	})

	it("moves one that was dragged, and takes it away when it is let go over a ruler", () => {
		assert.deepStrictEqual(guidesAfter(some, { axis: "x", was: 100, at: 400 }), {
			x: [300, 400],
			y: [50],
		})
		assert.deepStrictEqual(guidesAfter(some, { axis: "x", was: 100, at: null }), {
			x: [300],
			y: [50],
		})
		// a drag from a ruler let go over it makes none
		assert.deepStrictEqual(guidesAfter(some, { axis: "y", was: null, at: null }), some)
		// moved onto another, they are one
		assert.deepStrictEqual(guidesAfter(some, { axis: "x", was: 100, at: 300 }), {
			x: [300],
			y: [50],
		})
	})

	it("keeps at most as many as a page holds, dropping what a drag would add past them", () => {
		const full = { x: Array.from({ length: 100 }, (_, at) => at), y: [] }
		assert.strictEqual(guidesAfter(full, { axis: "x", was: null, at: 500 }).x.length, 100)
		assert.strictEqual(guidesAfter(full, { axis: "y", was: null, at: 500 }).y.length, 1)
	})

	it("finds where they are on the stage, as the camera shows the page", () => {
		const camera = { x: 100, y: 0, zoom: 2 }
		assert.deepStrictEqual(guidesOnScreen(some, camera), { xs: [0, 400], ys: [100] })
	})
})
