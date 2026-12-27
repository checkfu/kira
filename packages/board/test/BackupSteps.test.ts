import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Backup, backup, restore } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { migrate, rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

// KIR-585. A backup says how far its workspace had come, and an older one is brought on as a
// workspace of that age is. What a version can't take, it refuses rather than loses.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const refusedWith = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? `${error.tag}: ${error.message}` : String(error)
	}
	return null
}
const Any = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Null]))
/** The tables of an older workspace, whole, as a backup of it would hold them. */
const held = (sql: Sql, names: ReadonlyArray<string>) =>
	Object.fromEntries(names.map((name) => [name, rows(sql, Any, `SELECT * FROM ${name}`)]))

/** A workspace from when a bot's chats had a table of their own, with one in it. */
const older = (): Backup => {
	const step = MIGRATIONS.findIndex((entry) => entry.includes("DROP TABLE IF EXISTS bot_chats"))
	assert.isAbove(step, 0)
	const sql = unmigrated()
	migrate(sql, MIGRATIONS.slice(0, step))
	sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
	sql.run(
		"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, 'Max', ?, 1, 1, 1, 1)",
		MAX,
		ADA,
	)
	sql.run(
		`INSERT INTO hosted_bots (bot, name, emoji, instructions, agent, vault, created_at, updated_at)
		VALUES (?, 'Max', '', '', 'host-agent', 'vlt', 1, 1)`,
		MAX,
	)
	sql.run(
		`INSERT INTO bot_chats (id, bot, person, title, first, run, created_at, updated_at)
		VALUES (?, ?, ?, 'Plan my week', 'Plan my week', 'sess_1', 2, 3)`,
		CHAT,
		MAX,
		ADA,
	)
	return {
		version: 1,
		step,
		tables: held(sql, ["people", "bots", "hosted_bots", "bot_chats", "code_sessions"]),
	}
}
const chatsIn = (sql: Sql) =>
	makeBoard(sql)
		.hosted.chatsOf(ADA)
		.map((chat) => [chat.id, chat.title, chat.run])

describe("a backup of an older workspace", () => {
	it("is brought on from where it was: what a later version moved is moved, not lost", () => {
		const sql = memory()
		const board = makeBoard(sql)
		restore(sql, older())
		assert.deepStrictEqual(
			board.hosted.chatsOf(ADA).map((chat) => [chat.id, chat.title, chat.run]),
			[[CHAT, "Plan my week", "sess_1"]],
		)
		// the workspace is whole after: its tables as a new one's, and it goes on working
		const shape = (of: Sql) =>
			rows(
				of,
				Schema.Struct({ name: Schema.String }),
				"SELECT name FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY name",
			)
		const fresh = memory()
		makeBoard(fresh)
		assert.deepStrictEqual(shape(sql), shape(fresh))
		board.issues.file({ id: "a", title: "Find the login page" }, person(ADA, 9), "k1")
		assert.deepStrictEqual(
			board.issues.list({ text: "login" }, { take: 5 }).entries.map((issue) => issue.id),
			["a"],
		)
		// and what it holds now is today's, to take and put back again
		const again = memory()
		makeBoard(again)
		restore(again, backup(sql))
		assert.deepStrictEqual(backup(again), backup(sql))
	})

	it("keeps a daily cost at its recorded time when another charge arrives", () => {
		const step =
			MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE side_costs_before")) + 1
		assert.isAbove(step, 0)
		const sql = memory()
		const board = makeBoard(sql)
		const at = Date.UTC(2027, 1, 8, 4)
		restore(sql, {
			version: 1,
			step,
			tables: {
				side_costs: [
					{
						session: CHAT,
						purpose: "notes",
						day: Math.floor(at / 86_400_000),
						at,
						micros: 42,
						unpriced: 1,
					},
				],
			},
		})
		assert.deepStrictEqual(board.costs.of(CHAT), { _tag: "AtLeast", micros: 42 })
		const later = at + 2 * 3_600_000
		board.costs.keepSide(CHAT, "notes", { at: later, micros: 7, unpriced: 0 })
		const again = memory()
		const copy = makeBoard(again)
		restore(again, backup(sql))
		assert.deepStrictEqual(copy.costs.of(CHAT), { _tag: "AtLeast", micros: 49 })
		assert.deepStrictEqual(
			copy.usage({ period: "month", by: "kind", offset: -300 }, person(ADA, later)).days,
			[
				{ day: "2027-02-07", amount: 0.000042 },
				{ day: "2027-02-08", amount: 0.000007 },
			],
		)
	})

	it("from before cycles comes back with its issues in none, and its cycles go in one of today", () => {
		const step = MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE cycles"))
		assert.isAbove(step, 0)
		const issue = { id: "a", number: 1, title: "Mix the dough", status: "todo", priority: "none" }
		const sql = memory()
		const board = makeBoard(sql)
		restore(sql, {
			version: 1,
			step,
			tables: { issues: [{ ...issue, created_at: 1, updated_at: 1 }] },
		})
		assert.strictEqual(board.issues.get("a")?.cycle, null)
		assert.deepStrictEqual(board.cycles.list(), [])
		board.cycles.create(
			{ id: "c1", name: "Cycle 1", start: 20_270_104, end: 20_270_117 },
			person(ADA, 2),
			"c1",
		)
		board.issues.edit("a", "cycle", null, "c1", person(ADA, 3), "in")
		const again = memory()
		const copy = makeBoard(again)
		restore(again, backup(sql))
		assert.deepStrictEqual(copy.cycles.list(), board.cycles.list())
		assert.strictEqual(copy.issues.get("a")?.cycle, "c1")
	})

	it("is refused, not cut, when it doesn't say how old it is and holds what this version can't place", () => {
		const sql = memory()
		makeBoard(sql)
		const { step: _, ...unsaid } = older()
		assert.match(refusedWith(() => restore(sql, unsaid)) ?? "", /^BadInput: .*bot_chats/u)
		// nothing of it went in
		assert.deepStrictEqual(chatsIn(sql), [])
		assert.deepStrictEqual(backup(sql).tables["people"], [])
	})
})

describe("what a restore refuses", () => {
	const taken = () => {
		const sql = memory()
		makeBoard(sql).people.join(ADA, "Ada", person(ADA, 1))
		return backup(sql)
	}
	it("says where a backup stands, and reads one from before it did", () => {
		assert.strictEqual(taken().step, MIGRATIONS.length)
		const { step: _, ...before } = taken()
		const read = Schema.decodeSync(Backup)(before)
		assert.isUndefined(read.step)
		const sql = memory()
		const board = makeBoard(sql)
		restore(sql, read)
		assert.strictEqual(board.people.list().length, 1)
	})

	it("is a newer version's backup, and a table that is no workspace's or the database's own", () => {
		const sql = memory()
		makeBoard(sql)
		const one = taken()
		assert.match(
			refusedWith(() => restore(sql, { ...one, step: MIGRATIONS.length + 1 })) ?? "",
			/^BadInput: A newer version/u,
		)
		for (const table of ["nothing_known", "migrations", "approvals", "sqlite_sequence"]) {
			for (const step of [undefined, MIGRATIONS.length, MIGRATIONS.length - 1]) {
				const said = refusedWith(() =>
					restore(sql, {
						version: 1,
						...(step === undefined ? {} : { step }),
						tables: { ...one.tables, [table]: [{ step: 1 }] },
					}),
				)
				assert.include(
					said ?? "",
					`BadInput: The backup has a table this version doesn't, ${table}`,
				)
			}
		}
		assert.deepStrictEqual(backup(sql).tables["people"], [])
		// and it still takes a good one
		restore(sql, one)
		assert.deepStrictEqual(backup(sql), one)
	})

	it("leaves a workspace that holds something as it is, however old the backup", () => {
		const sql = memory()
		makeBoard(sql).people.join(ADA, "Ada", person(ADA, 1))
		const before = backup(sql)
		assert.match(refusedWith(() => restore(sql, older())) ?? "", /^IdTaken/u)
		assert.deepStrictEqual(backup(sql), before)
	})
})
