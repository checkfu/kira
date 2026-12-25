import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup, TABLES } from "../src/Backup.ts"
import { backupLines, restoringLines } from "../src/BackupLines.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { migrate, rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)

/** A workspace with something in it: people, issues, docs with versions, a conversation. */
const workspace = (issues: number) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (let index = 0; index < issues; index += 1) {
		board.issues.file(
			{ id: `issue_${index}`, title: `Issue ${index}`, description: 'é\n"words" '.repeat(20) },
			ada(index + 2),
			`file-${index}`,
		)
	}
	board.docs.create({ id: "doc", title: "Plan", text: "First words" }, ada(500), "doc")
	return { sql, board }
}

/** Every line, with what happens between two stretches. */
const linesOf = (
	sql: Sql,
	most?: number,
	between: (turn: number) => void = () => {},
	reader?: string,
) => {
	const lines = backupLines(sql, reader, most)
	const turns: Array<string> = []
	try {
		for (let text = lines.next(); text !== undefined; text = lines.next()) {
			turns.push(text)
			between(turns.length)
		}
	} finally {
		lines.close()
	}
	return turns
}

const restored = (turns: ReadonlyArray<string>) => {
	const sql = memory()
	makeBoard(sql)
	sql.atomically(() => {
		const into = restoringLines(sql)
		for (const line of turns.join("").split("\n").slice(0, -1)) {
			into.take(line)
		}
		into.done()
	})
	return sql
}

const refusedWith = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.message : String(error)
	}
	return null
}

const Named = Schema.Struct({ name: Schema.String })
const named = (sql: Sql) => rows(sql, Named, "SELECT name FROM sqlite_master ORDER BY name")

describe("a backup in lines", () => {
	it("is the same workspace, whether read at once or a few rows at a time", () => {
		const { sql } = workspace(40)
		const whole = backup(sql)
		assert.deepStrictEqual(backup(restored(linesOf(sql))), whole)
		const turns = linesOf(sql, 2000)
		assert.isAbove(turns.length, 20)
		assert.deepStrictEqual(backup(restored(turns)), whole)
	})

	it("reads no more in one go than it was told, but for a row that is larger alone", () => {
		const { sql, board } = workspace(60)
		board.docs.create({ id: "long", title: "Long" }, ada(900), "long")
		sql.run("UPDATE docs SET text = ? WHERE id = 'long'", "x".repeat(50_000))
		const over = linesOf(sql, 4000).filter((text) => text.length > 3 * 4000)
		assert.isNotEmpty(over)
		for (const text of over) {
			const [line = ""] = text.split("\n").filter((each) => each.length > 40_000)
			assert.lengthOf(
				Schema.decodeUnknownSync(Schema.Struct({ rows: Schema.Array(Schema.Any) }))(
					JSON.parse(line),
				).rows,
				1,
			)
		}
	})

	it("is the workspace as it stood at the first line, whatever people do between stretches", () => {
		const { sql, board } = workspace(40)
		const stood = backup(sql)
		const turns = linesOf(sql, 2000, (turn) => {
			// new rows, changed rows and rows that go, in tables read already and tables still to be read
			board.issues.file({ id: `late_${turn}`, title: "Late" }, ada(1000 + turn), `late-${turn}`)
			if (turn < 40) {
				board.issues.edit(
					`issue_${turn}`,
					"title",
					`Issue ${turn}`,
					"Changed",
					ada(1000 + turn),
					`edit-${turn}`,
				)
			}
			sql.run("DELETE FROM changes WHERE seq = (SELECT max(seq) FROM changes) - ?", turn * 2)
			sql.run("UPDATE follows SET at = at + 1")
			// a row told apart by its own words takes others, and one takes the place it left
			sql.run("UPDATE follows SET person = ? WHERE person = ? AND subject = 'issue_30'", BEN, ADA)
			sql.run("UPDATE follows SET person = ? WHERE person = ? AND subject = 'issue_31'", BEN, ADA)
		})
		assert.isAbove(turns.length, 20)
		assert.notDeepEqual(backup(sql), stood)
		assert.deepStrictEqual(backup(restored(turns)), stood)
	})

	it("of one person's is what they could read at the first line, and nothing that lost its privacy since", () => {
		const { sql, board } = workspace(40)
		board.channels.start({ id: "dm", with: [ADA] }, ada(600), "dm")
		board.messages.post(
			{ id: "said", homeType: "channel", home: "dm", body: "heron" },
			ada(601),
			"s",
		)
		const [own, others] = [backup(sql, ADA), backup(sql, BEN)]
		assert.include(JSON.stringify(own), "heron")
		assert.notInclude(JSON.stringify(others), "heron")
		const erase = (turn: number) => {
			// the conversation's rows are gone, and only they said its messages were private
			if (turn === 1) {
				sql.run("DELETE FROM channel_members WHERE channel = 'dm'")
				sql.run("DELETE FROM channels WHERE id = 'dm'")
				sql.run("UPDATE messages SET body = body || '!'")
			}
		}
		const turns = linesOf(sql, 2000, erase, BEN)
		assert.isAbove(turns.length, 10)
		assert.include(JSON.stringify(backup(sql, BEN)), "heron!")
		assert.notInclude(turns.join(""), "heron")
		assert.deepStrictEqual(backup(restored(turns)), others)
	})

	it("is read one at a time: the workspace's own ends a person's, and theirs waits", () => {
		const { sql, board } = workspace(5)
		const before = named(sql)
		const own = board.ownBackup(ada(1000))
		assert.isString(own.next(1000))
		assert.match(String(refusedWith(() => board.ownBackup(ada(2000)))), /being made just now/u)
		// one nobody has read from for a minute has stalled
		const second = board.ownBackup(ada(61_000))
		assert.match(String(refusedWith(() => own.next(61_000))), /Another backup began/u)
		// closing one that was ended leaves the one being read alone
		own.close()
		const whole = board.backupLines(62_000)
		assert.match(String(refusedWith(() => second.next(62_000))), /Another backup began/u)
		assert.match(String(refusedWith(() => board.ownBackup(ada(900_000)))), /being made just now/u)
		assert.isString(whole.next(62_000))
		whole.close()
		board.ownBackup(ada(900_000)).close()
		assert.deepStrictEqual(named(sql), before)
	})

	it("leaves nothing behind in the workspace, nor does one that ended with its object", () => {
		const { sql } = workspace(10)
		const before = named(sql)
		linesOf(sql, 1000)
		assert.deepStrictEqual(named(sql), before)
		const cut = backupLines(sql, undefined, 1000)
		cut.next()
		assert.notDeepEqual(named(sql), before)
		// woken again
		makeBoard(sql)
		assert.deepStrictEqual(named(sql), before)
	})

	it("refuses one cut short, one with rows missing, and what is none", () => {
		const { sql } = workspace(10)
		const turns = linesOf(sql, 1000)
		assert.strictEqual(
			refusedWith(() => restored(turns.slice(0, -1))),
			"The backup was cut short.",
		)
		assert.strictEqual(
			refusedWith(() => restored(turns.toSpliced(2, 1))),
			"The backup is missing some of its rows.",
		)
		for (const text of ["", "{}", "nonsense", `{"end":true,"rows":0}`]) {
			assert.strictEqual(
				refusedWith(() => restored([`${text}\n`])),
				"That is not a backup.",
			)
		}
	})

	it("of an older workspace is brought on to today's tables", () => {
		const old = unmigrated()
		migrate(old, MIGRATIONS.slice(0, -1))
		old.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		const people = `{"table":"people","columns":["email","name","joined_at"],"rows":[["${ADA}","Ada",1]]}`
		const sql = restored([
			`{"version":2,"step":${MIGRATIONS.length - 1}}\n${people}\n{"end":true,"rows":1}\n`,
		])
		assert.deepStrictEqual(
			makeBoard(sql)
				.people.list()
				.map(({ email }) => email),
			[ADA],
		)
		assert.strictEqual(
			refusedWith(() => restored([`{"version":2,"step":${MIGRATIONS.length + 1}}\n`])),
			"A newer version of kira took this backup. Upgrade this workspace first, then restore it.",
		)
	})
})

describe("what a backup's watching rests on", () => {
	it("no trigger changes the row that was just put in: a log would take it for one that stood before", () => {
		const sql = memory()
		migrate(sql, MIGRATIONS)
		const held: ReadonlyArray<string> = TABLES
		const made = rows(
			sql,
			Schema.Struct({ name: Schema.String, sql: Schema.String }),
			"SELECT name, sql FROM sqlite_master WHERE type = 'trigger'",
		).filter((trigger) => /\bAFTER INSERT ON\b/u.test(trigger.sql))
		assert.isNotEmpty(made)
		assert.deepStrictEqual(
			made.filter((trigger) =>
				[...trigger.sql.matchAll(/\b(?:INTO|UPDATE|DELETE\s+FROM)\s+(\w+)/gu)].some(
					([, table = ""]) => held.includes(table),
				),
			),
			[],
		)
	})

	it("no statement replaces a row of a table a backup holds: the row that goes sets off no trigger", () => {
		const src = join(import.meta.dirname, "../src")
		const replaced = readdirSync(src)
			.filter((name) => name !== "Tables.ts")
			.flatMap((name) =>
				[
					...readFileSync(join(src, name), "utf8").matchAll(
						/\b(?:OR REPLACE(?:\s+INTO)?|REPLACE\s+INTO)\s+(\w+)/gu,
					),
				].map(([, table]) => table ?? ""),
			)
		assert.include(replaced, "host_hook")
		const held: ReadonlyArray<string> = TABLES
		assert.deepStrictEqual(
			replaced.filter((table) => held.includes(table)),
			[],
		)
	})
})
