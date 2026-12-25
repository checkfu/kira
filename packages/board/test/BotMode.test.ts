import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { appliedOf } from "../src/HostedBots.ts"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { memory, unmigrated } from "./sqlite.ts"

// How much a bot does without asking: one choice, which its trust and its agent follow.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const COPY = `agent_${"b".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt_1", keyDigest: "d1" }, 3)
	return board
}
type Made = ReturnType<typeof setUp>

const stands = (board: Made, id = MAX) => [
	board.hosted.get(id)?.mode,
	board.bots.get(id)?.trusted,
	board.hosted.get(id)?.behind,
]
const heard = (board: Made, at: number) => board.hosted.heard(MAX, at, appliedOf([], null, ""))

describe("how much a bot does without asking", () => {
	it("starts free, as bots did, and what it writes is marked in any other mode", () => {
		const board = setUp()
		assert.deepStrictEqual(stands(board), ["free", true, false])
		board.hosted.edit(MAX, { mode: "careful" }, person(ADA, 4))
		assert.deepStrictEqual(stands(board), ["careful", false, true])
		assert.isTrue(board.bots.admit(ADA, MAX, "mcp", 5).untrusted)
		heard(board, 5)
		board.hosted.edit(MAX, { mode: "free" }, person(ADA, 6))
		assert.deepStrictEqual(stands(board), ["free", true, true])
		assert.isUndefined(board.bots.admit(ADA, MAX, "mcp", 7).untrusted)
	})

	it("is a line of its history, which its person can undo and the bot itself cannot touch", () => {
		const board = setUp()
		board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
		board.hosted.edit(MAX, { mode: "careful" }, person(ADA, 5))
		const line = board.line(board.lastLine())
		assert.deepInclude(line, { type: "hosted_bot", field: "mode", was: "free", now: "careful" })
		const itself: Actor = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: 6 }
		assert.strictEqual(
			refusedAs(() => board.undo(line?.seq ?? 0, itself, "u1")),
			"PeopleOnly",
		)
		assert.strictEqual(
			refusedAs(() => board.hosted.edit(MAX, { mode: "free" }, person(BOB, 7))),
			"NotYours",
		)
		assert.deepStrictEqual(stands(board), ["careful", false, true])
		board.undo(line?.seq ?? 0, person(ADA, 8), "u2")
		assert.deepStrictEqual(stands(board), ["free", true, true])
	})

	it("follows the trust a page from before sets, and stays careful when trust is taken away", () => {
		const board = setUp()
		board.bots.set(MAX, "trusted", false, person(ADA, 4))
		assert.deepStrictEqual(stands(board), ["usual", false, true])
		board.bots.set(MAX, "trusted", true, person(ADA, 5))
		assert.deepStrictEqual(stands(board), ["free", true, true])
		board.hosted.edit(MAX, { mode: "careful" }, person(ADA, 6))
		board.bots.set(MAX, "trusted", false, person(ADA, 7))
		assert.strictEqual(board.hosted.get(MAX)?.mode, "careful")
	})

	it("goes without the tools its person turned off, a line of history they alone write", () => {
		const board = setUp()
		board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
		// two switches flipped in one moment, by a page that had not read the first: both hold
		board.hosted.edit(MAX, { tools: [{ tool: "computer", on: false }] }, person(ADA, 5))
		board.hosted.edit(MAX, { tools: [{ tool: "web", on: false }] }, person(ADA, 5))
		assert.deepStrictEqual(board.hosted.get(MAX)?.toolsOff, ["web", "computer"])
		assert.isTrue(board.hosted.get(MAX)?.behind)
		const line = board.line(board.lastLine())
		assert.strictEqual(
			refusedAs(() =>
				board.hosted.edit(MAX, { tools: [{ tool: "web", on: true }] }, person(BOB, 6)),
			),
			"NotYours",
		)
		const itself: Actor = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: 6 }
		assert.strictEqual(
			refusedAs(() => board.undo(line?.seq ?? 0, itself, "u1")),
			"PeopleOnly",
		)
		// one that is off already, turned off again, is no change
		board.hosted.edit(MAX, { tools: [{ tool: "computer", on: false }] }, person(ADA, 7))
		assert.strictEqual(board.line(board.lastLine())?.seq, line?.seq)
		board.copyBot(MAX, COPY, "UTC", person(ADA, 8), null)
		assert.deepStrictEqual(board.hosted.get(COPY)?.toolsOff, ["web", "computer"])
		board.undo(line?.seq ?? 0, person(ADA, 9), "u2")
		assert.deepStrictEqual(board.hosted.get(MAX)?.toolsOff, ["computer"])
	})

	it("goes with a copy of one's own bot", () => {
		const board = setUp()
		board.hosted.edit(MAX, { mode: "careful" }, person(ADA, 4))
		board.copyBot(MAX, COPY, "UTC", person(ADA, 5), null)
		assert.deepStrictEqual(stands(board, COPY).slice(0, 2), ["careful", false])
	})

	it("is what each bot from before did: trusted or never asked is free, not trusted is usual", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) =>
			entry.includes("ADD COLUMN mode TEXT NOT NULL DEFAULT 'free'"),
		)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		for (const [id, trusted] of [
			["unsaid", 0],
			["trusted", 1],
			["withheld", 2],
		] as const) {
			sql.run(
				"INSERT INTO bots (id, client, owner, connected, connected_at, trusted) VALUES (?, 'Max', ?, 1, 1, ?)",
				id,
				ADA,
				trusted,
			)
			sql.run(
				"INSERT INTO hosted_bots (bot, name, emoji, instructions, created_at, updated_at) VALUES (?, 'Max', 'M', '', 1, 1)",
				id,
			)
		}
		migrate(sql, MIGRATIONS)
		assert.deepStrictEqual(
			rows(
				sql,
				Schema.Struct({ bot: Schema.String, mode: Schema.String }),
				"SELECT bot, mode FROM hosted_bots ORDER BY bot",
			).map(({ bot, mode }) => [bot, mode]),
			[
				["trusted", "free"],
				["unsaid", "free"],
				["withheld", "usual"],
			],
		)
	})
})
