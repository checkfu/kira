import { assert, describe, it } from "vitest"
import { blankQuestion, drawnOf, measureWords, numberOf } from "../src/dashboard/Charts.ts"

// A chart's numbers are its rows' own: each label an x in the rows' order, each series its points.

describe("a chart drawn from its rows", () => {
	it("is one series for the whole when nothing splits it", () => {
		const drawn = drawnOf(
			[
				{ label: "todo", series: null, value: 3 },
				{ label: "done", series: null, value: 1 },
			],
			(value) => value ?? "None",
			"Count",
		)
		assert.deepStrictEqual(drawn.xs, ["todo", "done"])
		assert.deepStrictEqual(drawn.series, [
			{
				id: "all",
				label: "Count",
				points: [
					{ x: "todo", y: 3 },
					{ x: "done", y: 1 },
				],
			},
		])
	})

	it("is a series per group within each bucket, a day a group lacks reading as no reading", () => {
		const drawn = drawnOf(
			[
				{ label: "2026-12-10", series: "agent", value: 2 },
				{ label: "2026-12-10", series: "person", value: 5 },
				{ label: "2026-12-11", series: "person", value: 4 },
			],
			(value) => (value === "person" ? "People" : (value ?? "None")),
			"Count",
		)
		assert.deepStrictEqual(
			drawn.series.map((each) => [each.label, each.points.map((point) => point.y)]),
			[
				["agent", [2, null]],
				["People", [5, 4]],
			],
		)
	})

	it("says one number and what it measures", () => {
		assert.strictEqual(numberOf([{ label: null, series: null, value: 42 }]), 42)
		assert.strictEqual(numberOf([]), 0)
		assert.strictEqual(measureWords(blankQuestion()), "Count")
		assert.strictEqual(
			measureWords({ ...blankQuestion("lake_error_counts"), measure: { sum: "count" } }),
			"Sum of count",
		)
	})
})
