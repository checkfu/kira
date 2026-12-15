import { describe, expect, it } from "vitest"
import { filledColumns } from "../src/FilledColumns.ts"

const columns = [{ key: "state" }, { key: "next" }, { key: "spent" }]

describe("a list's columns", () => {
	it("leave out one no row fills, only where that was asked", () => {
		const records = [
			{ values: { state: "", next: "", spent: null } },
			{ values: { state: "", next: "in 7d" } },
		]
		expect(filledColumns(columns, ["next", "spent"], records)).toEqual([
			{ key: "state" },
			{ key: "next" },
		])
	})
})
