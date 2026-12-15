import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { rows } from "../src/Sql.ts"
import { memory } from "./sqlite.ts"

// KIR-584. A block that throws leaves nothing behind, at any depth, on the tests' database. The
// object's own is asked the same in apps/server/test/BoardSql.test.ts.

const opened = () => {
	const sql = memory()
	sql.run("CREATE TABLE t (v TEXT)")
	const add = (v: string) => sql.run("INSERT INTO t VALUES (?)", v)
	const held = () =>
		rows(sql, Schema.Struct({ v: Schema.String }), "SELECT v FROM t ORDER BY rowid").map(
			(row) => row.v,
		)
	const caught = (work: () => void) => {
		try {
			sql.atomically(() => {
				work()
				throw new Error("no")
			})
		} catch {
			// the block around it goes on
		}
	}
	return { sql, add, held, caught }
}

describe("a block inside another", () => {
	it("takes back only its own when it throws and the one around it goes on", () => {
		const { sql, add, held, caught } = opened()
		sql.atomically(() => {
			add("before")
			caught(() => add("inner"))
			add("after")
			caught(() => {
				add("inner again")
				// one that ended well inside it goes with it
				sql.atomically(() => add("deeper"))
			})
		})
		assert.deepStrictEqual(held(), ["before", "after"])
	})

	it("goes with the one around it when that throws", () => {
		const { sql, add, held, caught } = opened()
		caught(() => sql.atomically(() => add("inner")))
		assert.deepStrictEqual(held(), [])
		// and the database takes a block again
		sql.atomically(() => add("next"))
		assert.deepStrictEqual(held(), ["next"])
	})
})
