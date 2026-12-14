import { describe, expect, it } from "vitest"
import { BOUND_PARAMETERS, COMPOUND_TERMS, memory } from "./sqlite.ts"

// The test database refuses what a deployed board's would, naming the statement and the limit.
describe("the test database's limits", () => {
	const terms = (n: number) =>
		Array.from({ length: n }, (_, i) => `SELECT ${i} AS n`).join(" UNION ALL ")
	const marks = (n: number) => `SELECT ${Array.from({ length: n }, () => "?").join(", ")}`

	it(`takes ${COMPOUND_TERMS} terms in a compound SELECT and refuses more`, () => {
		const sql = memory()
		expect(sql.all(terms(COMPOUND_TERMS))).toHaveLength(COMPOUND_TERMS)
		expect(() => sql.all(terms(COMPOUND_TERMS + 1))).toThrow(
			`more than ${COMPOUND_TERMS} terms in a compound SELECT:\n${terms(COMPOUND_TERMS + 1)}`,
		)
	})

	it(`takes ${BOUND_PARAMETERS} bound parameters and refuses more`, () => {
		const sql = memory()
		const binds = (n: number) => Array.from({ length: n }, (_, i) => i)
		expect(sql.all(marks(BOUND_PARAMETERS), ...binds(BOUND_PARAMETERS))).toHaveLength(1)
		expect(() => sql.run(marks(BOUND_PARAMETERS + 1), ...binds(BOUND_PARAMETERS + 1))).toThrow(
			`more than ${BOUND_PARAMETERS} bound parameters`,
		)
	})
})
