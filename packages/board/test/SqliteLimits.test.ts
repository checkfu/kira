import { describe, expect, it } from "vitest"
import { BOUND_PARAMETERS, COLUMNS, COMPOUND_TERMS, LIKE_PATTERN_BYTES, memory } from "./sqlite.ts"

// The test database refuses what a deployed board's would, naming the statement and the limit.
const terms = (n: number) =>
	Array.from({ length: n }, (_, i) => `SELECT ${i} AS n`).join(" UNION ALL ")
const marks = (n: number) => `SELECT ${Array.from({ length: n }, () => "?").join(", ")}`
const binds = (n: number) => Array.from({ length: n }, (_, i) => i)

describe("the test database's limits", () => {
	it(`takes ${COMPOUND_TERMS} terms in a compound SELECT and refuses more`, () => {
		const sql = memory()
		expect(sql.all(terms(COMPOUND_TERMS))).toHaveLength(COMPOUND_TERMS)
		expect(() => sql.all(terms(COMPOUND_TERMS + 1))).toThrow(
			`more than ${COMPOUND_TERMS} terms in a compound SELECT:\n${terms(COMPOUND_TERMS + 1)}`,
		)
	})

	it(`takes ${BOUND_PARAMETERS} bound parameters and refuses more`, () => {
		const sql = memory()
		expect(sql.all(marks(BOUND_PARAMETERS), ...binds(BOUND_PARAMETERS))).toHaveLength(1)
		expect(() => sql.run(marks(BOUND_PARAMETERS + 1), ...binds(BOUND_PARAMETERS + 1))).toThrow(
			`more than ${BOUND_PARAMETERS} bound parameters`,
		)
	})

	it(`takes a LIKE pattern of ${LIKE_PATTERN_BYTES} bytes and refuses a longer one`, () => {
		const sql = memory()
		const like = "SELECT 'a walk' LIKE ? AS found"
		expect(sql.all(like, `%${"w".repeat(LIKE_PATTERN_BYTES - 2)}%`)).toHaveLength(1)
		expect(() => sql.all(like, `%${"w".repeat(LIKE_PATTERN_BYTES - 1)}%`)).toThrow(
			`a LIKE or GLOB pattern of more than ${LIKE_PATTERN_BYTES} bytes:\n${like}`,
		)
	})
	it(`takes a table of ${COLUMNS} columns and refuses one more, added later too`, () => {
		const sql = memory()
		const names = Array.from({ length: COLUMNS }, (_, i) => `c${i}`).join(", ")
		sql.run(`CREATE TABLE wide (${names})`)
		expect(() => sql.run("ALTER TABLE wide ADD COLUMN more")).toThrow(
			`more than ${COLUMNS} columns`,
		)
	})
})
