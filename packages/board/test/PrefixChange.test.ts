import { assert, describe, it } from "@effect/vitest"
import { Effect, Result, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { backup, restore } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { migrate, rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = { headers: { [ACTOR_HEADER]: "ada@example.com" } }
const BEN = { headers: { [ACTOR_HEADER]: "ben@example.com" } }

/** A workspace Ada started under ACME, with Ben a member, and issue 12 filed. */
const started = (sql = memory()) => {
	const board = makeBoard(sql)
	board.claim("ACME", "ada@example.com", "Ada", person("ada@example.com", 1))
	board.people.invite("ben@example.com", person("ada@example.com", 2))
	board.people.join("ben@example.com", "Ben", person("ben@example.com", 3))
	return board
}

const Line = Schema.Struct({
	seq: Schema.Int,
	field: Schema.String,
	was: Schema.String,
	now: Schema.String,
})

/** The lines of history the workspace's own row has: its prefix's changes, oldest first. */
const prefixLines = (sql: Sql) =>
	rows(sql, Line, "SELECT seq, field, was, now FROM changes WHERE type = 'workspace' ORDER BY seq")

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)

/** The issue a key names at the door, or the refusal's tag. */
const doorGet = (board: Board, key: string) => {
	const call: DoorCall = {
		actor: person("ada@example.com", 10, "mcp"),
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_x`,
	}
	const result = answering(() => makeDoor(board).get({ key }, call))
	return Result.isSuccess(result) ? result.success.issue?.title : result.failure.refused
}

/** File issues until `number` exists, the last titled for the test. */
const fileUpTo = (board: Board, number: number) => {
	for (let n = 1; n <= number; n += 1) {
		board.issues.file(
			{ id: `issue_${n}`, title: n === number ? "The twelfth" : `Issue ${n}` },
			person("ada@example.com", 10 + n),
			`file${n}`,
		)
	}
}

describe("the issue prefix can be changed after the workspace is started", () => {
	it.effect("the old and the new key reach the same issue, and the new one is shown", () =>
		Effect.gen(function* () {
			const board = started()
			fileUpTo(board, 12)
			const api = yield* clientOf(board)
			const before = yield* api.WorkspacePrefix(undefined, ADA)
			assert.deepStrictEqual(before, { prefix: "ACME", next: 13, former: [] })
			// any member changes it, and the answer says what the next issue will be called
			const after = yield* api.WorkspacePrefixSet({ to: "KIRA", was: "ACME", key: "p1" }, BEN)
			assert.deepStrictEqual(after, { prefix: "KIRA", next: 13, former: ["ACME"] })
			assert.strictEqual((yield* api.Me(undefined, ADA)).prefix, "KIRA")
			// the issue page asks for the number alone: its key's letters are read by the page against
			// the prefixes this answers (WorkspacePrefix), so it is the same issue under any of them
			assert.strictEqual((yield* api.IssueGet({ number: 12 }, ADA)).issue.title, "The twelfth")
			// the door finds it by either key, and names it by the new one
			assert.strictEqual(doorGet(board, "ACME-12"), "The twelfth")
			assert.strictEqual(doorGet(board, "KIRA-12"), "The twelfth")
			assert.strictEqual(board.search("KIRA-12", 5, "ada@example.com").issues[0]?.number, 12)
			assert.strictEqual(board.search("ACME-12", 5, "ada@example.com").issues[0]?.number, 12)
		}),
	)

	it.effect("a key of a prefix the workspace never had is not found", () =>
		Effect.gen(function* () {
			const board = started()
			fileUpTo(board, 12)
			const api = yield* clientOf(board)
			yield* api.WorkspacePrefixSet({ to: "KIRA", key: "p1" }, ADA)
			assert.strictEqual(doorGet(board, "NOPE-12"), "NotFound")
			assert.strictEqual(board.prefixes.has("NOPE"), false)
		}),
	)

	it.effect("undo puts the old prefix back, and the change is in history", () =>
		Effect.gen(function* () {
			const sql = memory()
			const board = started(sql)
			const api = yield* clientOf(board)
			yield* api.WorkspacePrefixSet({ to: "KIRA", key: "p1" }, ADA)
			const [line] = prefixLines(sql)
			assert.deepStrictEqual(
				[line?.field, line?.was, line?.now],
				["prefix", JSON.stringify("ACME"), JSON.stringify("KIRA")],
			)
			const undone = yield* api.Undo({ seq: line?.seq ?? 0, key: "u1" }, ADA)
			assert.strictEqual(undone.type, "workspace")
			assert.strictEqual((yield* api.WorkspacePrefix(undefined, ADA)).prefix, "ACME")
			// the one that was undone still names the issues
			assert.isTrue(board.prefixes.has("KIRA"))
		}),
	)

	it.effect("a former prefix may be used again, and a prefix is one to five capitals", () =>
		Effect.gen(function* () {
			const sql = memory()
			const board = started(sql)
			const api = yield* clientOf(board)
			yield* api.WorkspacePrefixSet({ to: "KIRA", key: "p1" }, ADA)
			const back = yield* api.WorkspacePrefixSet({ to: "ACME", key: "p2" }, ADA)
			assert.deepStrictEqual(back, { prefix: "ACME", next: 1, former: ["KIRA"] })
			for (const to of ["", "kira", "TOOLONG", "AB1", "A-B"]) {
				const refused = yield* Effect.flip(api.WorkspacePrefixSet({ to, key: `bad${to}` }, ADA))
				assert.strictEqual(refused.tag, "BadInput")
			}
			// the one who saw an earlier prefix is refused, nothing overwritten
			const stale = yield* Effect.flip(
				api.WorkspacePrefixSet({ to: "ZZ", was: "KIRA", key: "p3" }, ADA),
			)
			assert.strictEqual(stale.tag, "Changed")
			assert.strictEqual((yield* api.WorkspacePrefix(undefined, ADA)).prefix, "ACME")
			// sent again with the same key, it changes nothing twice
			yield* api.WorkspacePrefixSet({ to: "ZZ", key: "p4" }, ADA)
			yield* api.WorkspacePrefixSet({ to: "ZZ", key: "p4" }, ADA)
			// ACME to KIRA, back to ACME, then ZZ: three lines, the repeat wrote none
			assert.strictEqual(prefixLines(sql).length, 3)
		}),
	)

	it("a workspace that never picked a prefix reads as KIR, and keeps it once changed", () => {
		const board = makeBoard(memory())
		assert.strictEqual(board.prefixes.current(), "KIR")
		board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
		board.prefixes.set("ENG", undefined, person("ada@example.com", 2), "p1")
		assert.strictEqual(board.prefixes.current(), "ENG")
		assert.isTrue(board.prefixes.has("KIR"))
		assert.isTrue(board.prefixes.has("ENG"))
	})

	it("the prefix it has and the ones it had come back with a backup", () => {
		const sql = memory()
		const board = started(sql)
		fileUpTo(board, 3)
		board.prefixes.set("KIRA", undefined, person("ada@example.com", 20), "p1")
		const fresh = memory()
		makeBoard(fresh)
		restore(fresh, backup(sql))
		const restored = makeBoard(fresh)
		assert.strictEqual(restored.prefixes.current(), "KIRA")
		assert.isTrue(restored.prefixes.has("ACME"))
		assert.strictEqual(doorGet(restored, "ACME-3"), "The twelfth")
	})

	it("a workspace from before keeps the prefix its settings held", () => {
		const sql = memory()
		// the workspace ran everything before the entry that reads its settings, and the entry is
		// named by what it does, not by its place: other entries land after it as the file grows
		const before = MIGRATIONS.findIndex((each) => each.includes("INSERT INTO prefixes"))
		migrate(sql, MIGRATIONS.slice(0, before))
		sql.run("INSERT INTO settings (name, value) VALUES ('prefix', 'ENG')")
		migrate(sql, MIGRATIONS)
		const board = makeBoard(sql)
		assert.strictEqual(board.prefixes.current(), "ENG")
		assert.deepStrictEqual(board.prefixes.shown(), { prefix: "ENG", next: 1, former: [] })
		assert.isFalse(sql.all("SELECT 1 FROM settings WHERE name = 'prefix'").length > 0)
	})
})
