import { assert, describe, it } from "vitest"
import type { Question } from "@kira/board/Questions"
import { answerWords, leftOutWords, measureWords } from "@kira/board/ChartWords"
import { blankQuestion, drawnOf, numberOf } from "../src/dashboard/Charts.ts"

// A chart's numbers are its rows' own: each label an x in the rows' order, each series its points.

describe("a chart drawn from its rows", () => {
	it("is one series for the whole when nothing splits it", () => {
		const drawn = drawnOf(
			[
				{ label: "todo", series: null, value: 3, unpriced: 0 },
				{ label: "done", series: null, value: 1, unpriced: 0 },
			],
			(value) => value ?? "None",
			() => "Count",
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
				{ label: "2026-12-10", series: "agent", value: 2, unpriced: 0 },
				{ label: "2026-12-10", series: "person", value: 5, unpriced: 0 },
				{ label: "2026-12-11", series: "person", value: 4, unpriced: 0 },
			],
			(value) => value ?? "None",
			(value) => (value === "person" ? "People" : (value ?? "None")),
		)
		assert.deepStrictEqual(
			drawn.series.map((each) => [each.label, each.points.map((point) => point.y)]),
			[
				["agent", [2, null]],
				["People", [5, 4]],
			],
		)
	})

	// SEEN: two automations of one title were one bar, with the last one's count alone
	it("keeps two things of one name apart", () => {
		const row = (label: string, value: number) => ({ label, series: null, value, unpriced: 0 })
		const drawn = drawnOf(
			[row("auto_a", 3), row("auto_b", 2)],
			() => "Nightly",
			() => "Count",
		)
		assert.deepStrictEqual(drawn.series[0]?.points, [
			{ x: "Nightly", y: 3 },
			{ x: "Nightly (2)", y: 2 },
		])
	})

	// an amount nobody priced is never $0, on its own or among others
	it("says an amount that is not known as not known, and what an amount leaves out", () => {
		const cost: Question = { ...blankQuestion("lake_spend"), measure: { sum: "amount" } }
		const row = (value: number | null, unpriced: number) => ({
			label: null,
			series: null,
			value,
			unpriced,
		})
		assert.deepStrictEqual(
			[row(1.5, 0), row(1.5, 2), row(null, 2), row(null, 0)].map((each) => answerWords(cost, each)),
			["$1.50", "At least $1.50", "Not known", "None"],
		)
		assert.strictEqual(numberOf([row(null, 2)]), null)
		assert.strictEqual(leftOutWords([row(1.5, 0)]), null)
		assert.strictEqual(
			leftOutWords([row(1.5, 2), row(null, 1)]),
			"The agent service gave no price for 3 requests: they are left out here.",
		)
	})

	it("says one number and what it measures", () => {
		assert.strictEqual(numberOf([{ label: null, series: null, value: 42, unpriced: 0 }]), 42)
		assert.strictEqual(numberOf([]), 0)
		assert.strictEqual(measureWords(blankQuestion()), "Count")
		assert.strictEqual(
			measureWords({ ...blankQuestion(), measure: { sum: "priority" } }),
			"Sum of priority",
		)
	})
})
