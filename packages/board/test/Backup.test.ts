import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { LEFT_OUT, TABLES } from "../src/Backup.ts"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { memory } from "./sqlite.ts"

describe("a backup", () => {
	it("holds every table the workspace has, but the ones it says it leaves out", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		const here = rows(
			sql,
			Schema.Struct({ name: Schema.String }),
			"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
		).map((table) => table.name)
		const kept: ReadonlyArray<string> = TABLES
		const left = LEFT_OUT.map((each) => each.table)
		// a new table is put in the backup, or said to be left out and why: never forgotten
		assert.deepStrictEqual(
			here.filter((table) => !kept.includes(table) && !left.includes(table)),
			[],
		)
		// and neither list names a table that is gone, or the same table twice
		assert.deepStrictEqual(
			[...kept, ...left].filter((table) => !here.includes(table)),
			[],
		)
		assert.deepStrictEqual(
			kept.filter((table) => left.includes(table)),
			[],
		)
	})
})
