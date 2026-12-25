import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup, EVERYONES, HELD_BACK, restore, TABLES } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { OWN, putOwnRows } from "./ownRows.ts"
import { memory } from "./sqlite.ts"

// Whose the rows of each table are. Every table is said to be everyone's or has a rule for whose each
// row is (Backup.ts), and each rule is tried here with a row that is one person's own.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`

/** Ada and Ben, and a bot of Ada's. */
const workspace = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 2))
	board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, person(ADA, 3), null)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	return { sql, board }
}

const counted = (tables: Readonly<Record<string, ReadonlyArray<unknown>>>) =>
	Object.fromEntries(Object.entries(tables).map(([table, held]) => [table, held.length]))

describe("whose the rows of a table are", () => {
	it("is said of every table: everyone's, or by a rule", () => {
		const everyones: ReadonlyArray<string> = EVERYONES
		// a new table is in one of the two, by what kira's pages show a teammate of it
		assert.deepStrictEqual(
			TABLES.filter((table) => everyones.includes(table) === (HELD_BACK[table] !== undefined)),
			[],
		)
		assert.lengthOf([...everyones, ...Object.keys(HELD_BACK)], TABLES.length)
	})

	it("holds in a backup: a person's own rows are in theirs, and in no teammate's", () => {
		const { sql, board } = workspace()
		const before = { ada: counted(backup(sql, ADA).tables), ben: backup(sql, BEN).tables }
		// Ada's bot is there already: she has its row, and Ben only its name
		assert.deepStrictEqual([before.ada["hosted_bots"], before.ben["hosted_bots"]], [1, []])
		const filled = putOwnRows(sql, { person: ADA, bot: MAX }, ["hosted_bots"])
		const ben = backup(sql, BEN).tables
		// by table, so what fails says which
		assert.deepStrictEqual(
			TABLES.filter((table) => JSON.stringify(ben[table]) !== JSON.stringify(before.ben[table])),
			[],
		)
		const ada = counted(backup(sql, ADA).tables)
		assert.deepStrictEqual(
			filled.filter((table) => ada[table] !== (before.ada[table] ?? 0) + 1),
			[],
		)
		// what they download is written another way, and says the same
		const lines = board.ownBackup(person(BEN, 90))
		const said: Array<string> = []
		for (let line = lines.next(90); line !== undefined; line = lines.next(90)) {
			said.push(line)
		}
		assert.isNotEmpty(said)
		assert.notInclude(said.join(""), OWN)
	})

	it("leaves a backup that can be restored: no row in it needs one that was held back", () => {
		const { sql } = workspace()
		putOwnRows(sql, { person: ADA, bot: MAX }, ["hosted_bots"])
		const taken = backup(sql, BEN)
		const fresh = memory()
		const board = makeBoard(fresh)
		restore(fresh, taken)
		const Broken = Schema.Struct({ table: Schema.String })
		assert.deepStrictEqual(rows(fresh, Broken, "PRAGMA foreign_key_check"), [])
		// Ada's bot is a name there, and her list of bots reads without it
		assert.isUndefined(board.hosted.get(MAX))
		assert.deepStrictEqual(board.hosted.of(ADA), [])
	})
})
