import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import { migrate, rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

// "Delete for good" of a coding session leaves nothing of what it was called or said of it: its
// history keeps who did what and when, as an erased issue's does, and no words.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const DAY = Date.parse("2026-12-20T00:00:00Z")
const ada = (at: number) => person(ADA, DAY + at)
const bob = (at: number) => person(BOB, DAY + at)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio" } as const
/** How many entries v0.0.2's list of migrations has: what a workspace made with it has run. */
const V002 = 212
const WORDS = [
	"First name",
	"Second name",
	"Third name",
	"Fix the login page",
	"Rename this helper",
]

const Line = Schema.Struct({
	seq: Schema.Int,
	key: Schema.String,
	type: Schema.String,
	record: Schema.String,
	field: Schema.String,
	was: Schema.NullOr(Schema.String),
	now: Schema.NullOr(Schema.String),
	by: Schema.String,
	kind: Schema.String,
	door: Schema.String,
	at: Schema.Int,
})
const linesOf = (sql: Sql, record: string) =>
	rows(
		sql,
		Line,
		"SELECT seq, key, type, record, field, was, now, by, kind, door, at FROM changes WHERE record = ? ORDER BY seq",
		record,
	)

/** Two people, and a session of Ada's renamed twice, with a comment on its lines, put away. */
const renamedTwice = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BOB, ada(2))
	board.people.join(BOB, "Bob", bob(3))
	board.machines.connect(MINI, ada(4))
	board.machines.saidAcp(MINI.id, true)
	for (const id of ["gone", "stays"]) {
		board.code.start(
			{ id, title: "First name", prompt: "Fix the login page", machine: MINI.id, harness: "acp" },
			ada(5),
			`${id}:start`,
		)
		board.code.edit(id, "title", "First name", "Second name", ada(6), `${id}:one`)
		board.code.edit(id, "title", "Second name", "Third name", ada(7), `${id}:two`)
	}
	board.codeComments.add(
		{
			id: "note",
			session: "gone",
			path: "a.ts",
			side: "after",
			from: 1,
			to: 1,
			quoted: "",
			text: "Rename this helper",
		},
		ada(8),
		"note",
	)
	board.code.edit("gone", "archived", false, true, ada(9), "gone:away")
	/** What Bob, a teammate, reads of Ada's day: on the page that lists it, and through his agent. */
	const page = () =>
		board.undoGroups.changes({ by: ADA, from: DAY, until: DAY + 86_400_000 }, bob(20))
	const door = () =>
		makeDoor(board).activity(
			{ take: 100 },
			{ actor: bob(20), link: (path) => path, newId: (type) => type },
		)
	return { sql, board, page, door }
}

describe("a coding session deleted for good", () => {
	it("leaves none of its words in history: not on the page, by the door, in the rows or in a backup", () => {
		const { sql, board, page, door } = renamedTwice()
		// each is there to be read until then
		assert.include(JSON.stringify(page()), "Second name")
		assert.include(JSON.stringify(door()), "archived a code session")
		const others = linesOf(sql, "stays")
		const before = linesOf(sql, "gone")
		board.code.purge("gone", ada(10), "gone:purge")

		const ofIt = <Row extends { readonly record: string }>(lines: ReadonlyArray<Row>) =>
			lines.filter((line) => line.record === "gone" || line.record === "note")
		// nothing of it still stands, so nothing of it is listed to be undone
		assert.deepStrictEqual(ofIt(page()), [])
		const kept = JSON.stringify([
			linesOf(sql, "gone"),
			linesOf(sql, "note"),
			board.history("code_session", "gone"),
		])
		for (const word of WORDS) {
			assert.notInclude(kept, word)
		}
		// who did what, and when, stays as it was, with the deletion after it
		const after = linesOf(sql, "gone")
		assert.deepStrictEqual(
			after.slice(0, -1),
			before.map((line) => ({ ...line, was: null, now: null })),
		)
		const last = after.at(-1)
		assert.deepStrictEqual([last?.field, last?.by, last?.at], ["purged", ADA, DAY + 10])
		// what a line no longer holds is not guessed at
		assert.notInclude(JSON.stringify(door()), `"restored a code session`)
		assert.include(JSON.stringify(door()), "archived or restored a code session")
		assert.include(JSON.stringify(door()), "erased a code session for good")
		// the other session's lines are as they were, and still read
		assert.deepStrictEqual(linesOf(sql, "stays"), others)
		assert.include(JSON.stringify(page()), "Second name")

		board.code.edit("stays", "archived", false, true, ada(11), "stays:away")
		board.code.purge("stays", ada(12), "stays:purge")
		const all = JSON.stringify([page(), door(), backup(sql, BOB).tables["changes"]])
		for (const word of WORDS) {
			assert.notInclude(all, word)
		}
	})

	it("is not counted or tried by an undo of the day's changes", () => {
		const { sql, board, page } = renamedTwice()
		board.code.purge("gone", ada(10), "gone:purge")
		const group = { by: ADA, from: DAY, until: DAY + 86_400_000 }
		const standing = page().map((line) => line.seq)
		const { run } = board.undoGroups.plan(group, ada(21))
		assert.sameMembers(
			run.lines.map((line) => line.seq),
			standing,
		)
		const gone = new Set(linesOf(sql, "gone").map((line) => line.seq))
		assert.isNotEmpty(run.lines)
		assert.isFalse(run.lines.some((line) => gone.has(line.seq)))
	})

	it("is deleted once, when the same press is sent again", () => {
		const { sql, board } = renamedTwice()
		board.code.purge("gone", ada(10), "gone:purge")
		const once = linesOf(sql, "gone")
		board.code.purge("gone", ada(11), "gone:purge")
		assert.deepStrictEqual(linesOf(sql, "gone"), once)
	})

	it("deleted before this holds nothing in history either, and nothing else is touched", () => {
		const sql = unmigrated()
		migrate(sql, MIGRATIONS.slice(0, V002))
		for (const [id, bot] of [
			["stays", null],
			["chat", "bot_1"],
		] as const) {
			sql.run(
				"INSERT INTO code_sessions (id, owner, title, harness, bot, archived, created_at, updated_at) VALUES (?, ?, 'Third name', 'claude-code', ?, 1, 1, 1)",
				id,
				ADA,
				bot,
			)
		}
		sql.run(
			"INSERT INTO code_comments (id, session, path, side, from_line, to_line, quoted, text, by, created_at, updated_at) VALUES ('note_stays', 'stays', 'a.ts', 'after', 1, 1, '', 'Reworded', ?, 1, 1)",
			ADA,
		)
		// as v0.0.2 left them: the row of one is gone, and every line of it still says its names
		const line = (type: string, record: string, field: string, was: string, now: string) =>
			sql.run(
				"INSERT INTO changes (key, type, record, field, was, now, by, kind, door, at) VALUES (?, ?, ?, ?, ?, ?, ?, 'person', 'app', 7)",
				`${type}:${record}:${field}:${now}`,
				type,
				record,
				field,
				was,
				now,
				ADA,
			)
		for (const id of ["gone", "stays", "chat"]) {
			line("code_session", id, "created", "null", '{"title":"First name"}')
			line("code_session", id, "title", '"First name"', '"Second name"')
			line("code_session", id, "title", '"Second name"', '"Third name"')
			line("code_session", id, "archived", "false", "true")
		}
		for (const id of ["note_gone", "note_stays"]) {
			line("code_comment", id, "created", "null", '{"text":"Rename this helper"}')
			line("code_comment", id, "text", '"Rename this helper"', '"Reworded"')
		}
		// of another kind, with an id no session has: not this migration's to touch
		line("issue", "gone", "title", '"An issue"', '"Renamed"')
		const whole = Schema.Record(Schema.String, Schema.Unknown)
		const all = () => rows(sql, whole, "SELECT * FROM changes ORDER BY seq")
		const before = all()
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			all(),
			before.map((each) =>
				(each["type"] === "code_session" && each["record"] === "gone") ||
				each["record"] === "note_gone"
					? { ...each, was: null, now: null }
					: each,
			),
		)
	})
})
