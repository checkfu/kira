import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { rows } from "../src/Sql.ts"
import type { Bind, Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { Schema } from "effect"
import { memory } from "./sqlite.ts"

// A member's own backup holds what kira shows them, and nothing that is a teammate's alone.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
/** Bots of Ada's: one of her own, one she shares and one she offers as a template. */
const MINE = `agent_${"a".repeat(32)}`
const SHARED = `agent_${"b".repeat(32)}`
const OFFERED = `agent_${"c".repeat(32)}`
const CHAT = "chat_00000001"
/** A word in all that is Ada's alone. */
const OWN = "zephyr"

const put = (sql: Sql, table: string, row: Readonly<Record<string, Bind>>) =>
	sql.run(
		`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row)
			.map(() => "?")
			.join(", ")})`,
		...Object.values(row),
	)

const workspace = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 2))
	for (const [id, name, instructions] of [
		[MINE, "Max", `Mind the ${OWN}`],
		[SHARED, "Pal", "Help all"],
		[OFFERED, "Tem", "Copy me"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions }, person(ADA, 3), null)
		board.hosted.made(id, { agent: `h_${name}`, vault: `v_${name}`, keyDigest: name }, 4)
	}
	board.hosted.edit(SHARED, { shared: true }, person(ADA, 5))
	board.hosted.edit(OFFERED, { offered: true }, person(ADA, 5))
	board.hosted.edit(MINE, { instructions: `Mind the ${OWN} now` }, person(ADA, 6))
	board.hosted.edit(SHARED, { instructions: "Help everyone" }, person(ADA, 6))
	board.hosted.edit(SHARED, { publish: true }, person(ADA, 7))
	board.hosted.startChat({ id: CHAT, bot: MINE, text: `${OWN} plan` }, person(ADA, 7))
	board.editChat(CHAT, "title", `${OWN} plan`, `${OWN} week`, person(ADA, 8), "title")
	board.hosted.startChat({ id: "chat_00000002", bot: SHARED, text: "Hello" }, person(BEN, 8))
	put(sql, "code_waiting", { id: "w", session: CHAT, text: OWN, by: ADA, at: 9 })
	put(sql, "session_events", { session: CHAT, seq: 1, type: "said", payload: OWN })
	const task = { bot: MINE, person: ADA, prompt: OWN, created_at: 9, updated_at: 9 }
	put(sql, "bot_tasks", { id: "t", ...task, cron: "0 9 * * *", timezone: "UTC" })
	put(sql, "bot_watches", { id: "h", ...task, phrase: OWN, seen_at: 9 })
	put(sql, "secret_asks", {
		id: "s",
		bot: MINE,
		person: ADA,
		name: OWN,
		site: "example.com",
		header: "authorization",
		before: "",
		why: OWN,
		asked_at: 9,
	})
	put(sql, "automation_secrets", {
		owner: ADA,
		name: OWN,
		site: "example.com",
		header: "authorization",
		before: "",
		vault: "v",
		credential: "c",
		made_at: 9,
	})
	for (const [id, who, why] of [
		[901, ADA, OWN],
		[902, BEN, "his own"],
	] as const) {
		put(sql, "notices", { id, person: who, subject_type: "bot", subject: MINE, state: "unread" })
		put(sql, "notice_causes", {
			notice: id,
			seq: 1,
			reason: "asked",
			source_type: "bot_chat",
			source: "x",
			live: 1,
			why,
		})
	}
	return sql
}

/** How many rows of each table that holds something of Ada's alone say so. */
const naming = (held: ReturnType<typeof backup>) =>
	Object.entries(held.tables).flatMap(([table, each]) =>
		JSON.stringify(each).includes(OWN) ? [table] : [],
	)

describe("a member's own backup", () => {
	it("holds what is a teammate's alone in no table, and all of it for its person", () => {
		const sql = workspace()
		assert.deepStrictEqual(naming(backup(sql, BEN)), [])
		assert.sameMembers(naming(backup(sql, ADA)), [
			"code_sessions",
			"code_waiting",
			"session_events",
			"bot_tasks",
			"bot_watches",
			"secret_asks",
			"automation_secrets",
			"hosted_bots",
			"notice_causes",
			"changes",
		])
		// the deployer's dump is asked for by nobody, and holds every row
		assert.sameMembers(naming(backup(sql)), naming(backup(sql, ADA)))
	})

	it("still holds what they are shown: their chat, their inbox, and a bot shared or offered", () => {
		const { tables } = backup(workspace(), BEN)
		const of = (table: string, column: string) => (tables[table] ?? []).map((row) => row[column])
		assert.deepStrictEqual(of("code_sessions", "id"), ["chat_00000002"])
		assert.deepStrictEqual(of("notices", "id"), [902])
		assert.deepStrictEqual(of("notice_causes", "notice"), [902])
		assert.sameMembers(of("hosted_bots", "bot"), [SHARED, OFFERED])
		const told = (tables["changes"] ?? []).filter((row) => row["type"] === "hosted_bot")
		assert.isNotEmpty(told)
		assert.deepStrictEqual([...new Set(told.map((row) => row["record"]))], [SHARED])
		assert.isTrue(told.some((row) => row["field"] === "instructions"))
	})

	it("can be restored without them: nothing left in it needs a row it lacks", () => {
		const taken = backup(workspace(), BEN)
		const fresh = memory()
		const board = makeBoard(fresh)
		restore(fresh, taken)
		assert.deepStrictEqual(rows(fresh, Schema.Unknown, "PRAGMA foreign_key_check"), [])
		assert.deepStrictEqual(backup(fresh, BEN).tables, taken.tables)
		// her bot is a name there, and the lists of bots read as before
		assert.isUndefined(board.hosted.get(MINE))
		assert.deepStrictEqual(
			board.hosted
				.of(ADA)
				.map(({ id }) => id)
				.sort(),
			[SHARED, OFFERED],
		)
		assert.deepStrictEqual(
			board.hosted.sharedWith(BEN).map(({ id }) => id),
			[SHARED],
		)
	})
})
