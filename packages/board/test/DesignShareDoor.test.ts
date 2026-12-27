import { inspect } from "node:util"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, Logger, Option, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { backup } from "../src/Backup.ts"
import { backupLines } from "../src/BackupLines.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, DOOR_URL_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { FIRST_PAGE } from "../src/Designs.ts"
import { digestOf } from "../src/HookSecret.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An agent asks to show a design to people outside. A person says yes, and the link is theirs: the
// agent, the approval and the database never hold it.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const AT = "https://door.example"

interface Given {
	readonly days?: number
	readonly version?: number | undefined
	readonly label?: string
}

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	board.docs.create({ id: "home", kind: "design", title: "Home screen" }, person(ADA, 2), "k")
	const door = makeDoor(board)
	let ids = 0
	const call = (): DoorCall => {
		ids += 1
		const seed = ids
		return {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: Date.now() },
			link: (path) => path,
			newId: (type) => `${type}_${seed}`,
		}
	}
	const act = (command: "DesignShare" | "DesignUnshare" | "DesignNameVersion", input: Given) =>
		answering(() => door.act({ command, input: { design: "home", ...input } }, call()))
	const shareAgain = () =>
		door.act({ command: "DesignShare", input: { design: "home" }, key: "share" }, call())
	const why = (command: "DesignShare" | "DesignUnshare", input: Given = {}) => {
		const said = act(command, input)
		return said._tag === "Failure" ? said.failure.refused : said.success.done
	}
	const waiting = () => board.approvals.open(Date.now())
	const answered = (yes: boolean, headers: Record<string, string> = { [DOOR_URL_HEADER]: AT }) =>
		Effect.gen(function* () {
			const api = yield* RpcTest.makeClient(Api)
			return yield* api.ApprovalAnswer(
				{ id: waiting()[0]?.id ?? "", yes },
				{ headers: { [ACTOR_HEADER]: ADA, ...headers } },
			)
		}).pipe(Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))))
	const opens = (link: string) =>
		Effect.map(digestOf(link.slice(`${AT}/s/`.length)), (digest) =>
			Option.isSome(board.publicLinks.view(digest, Date.now(), (file) => file)),
		)
	const links = () => board.publicLinks.list(Date.now())
	return { sql, board, door, call, act, shareAgain, why, waiting, answered, opens, links }
}

describe("a public link an agent asks for", () => {
	it("keeps a later version label when a keyed request is retried", () => {
		const { sql, board, door, call } = setUp()
		const original = {
			command: "DesignNameVersion",
			key: "label",
			input: { design: "home", label: "Draft" },
		} as const
		door.act(original, call())
		board.designs.nameVersion("home", { label: "Approved" }, person(ADA, 5))
		const reopened = makeDoor(makeBoard(sql))
		const result = reopened.act(original, call())
		assert.strictEqual(board.designs.history("home")[0]?.label, "Approved")
		assert.include(result.done, "ran before")
		const changed = answering(() =>
			reopened.act({ ...original, input: { design: "home", label: "" } }, call()),
		)
		assert.strictEqual(changed._tag === "Failure" && changed.failure.refused, "IdTaken")
	})

	it.live("does not turn off a newer public link when an earlier revocation is retried", () =>
		Effect.gen(function* () {
			const { sql, door, call, why, answered, links } = setUp()
			const revoke = { command: "DesignUnshare", key: "revoke", input: { design: "home" } } as const
			door.act(revoke, call())
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			assert.strictEqual((yield* answered(true)).state, "used")
			const replay = makeDoor(makeBoard(sql)).act(revoke, call())
			assert.lengthOf(links(), 1)
			assert.include(replay.done, "ran before")
			door.act({ ...revoke, key: "fresh" }, call())
			assert.deepStrictEqual(links(), [])
		}),
	)

	it("says on what a person is asked that a key in the design is hidden from guests", () => {
		const { board, why, waiting } = setUp()
		const key = "sk_test_madeup0123456789"
		board.docs.edit("home", "title", "Home screen", `Home ${key}`, person(ADA, 3), "rename")
		assert.strictEqual(why("DesignShare"), "NeedsApproval")
		assert.include(
			waiting()[0]?.shown ?? "",
			"Hides: What looks like a key or a password in it, as “…”.",
		)
	})

	it.live("waits for a yes though it is trusted, and only the person's answer holds the link", () =>
		Effect.gen(function* () {
			const { board, door, call, act, why, waiting, answered, opens, links } = setUp()
			board.designs.edit(
				"home",
				0,
				[
					{
						id: "o",
						_tag: "AddLayer",
						layer: "card",
						kind: "frame",
						home: { page: FIRST_PAGE },
						place: "i",
						name: "Card",
					},
				],
				person(ADA, 3),
			)
			const named = act("DesignNameVersion", { label: "For the client" })
			assert.strictEqual(named._tag, "Success")
			const mark = board.designs.history("home").find(({ label }) => label !== null)?.mark
			assert.strictEqual(why("DesignShare", { days: 7, version: mark }), "NeedsApproval")
			assert.deepStrictEqual(links(), [])
			const [ask] = waiting()
			assert.deepStrictEqual(ask?.shown.split("\n"), [
				"Design: Home screen",
				"Shows: Only the version “For the client”",
				"Stops working: In 7 days",
			])
			const settled = yield* answered(true)
			assert.strictEqual(settled.state, "used", settled.result ?? "")
			assert.match(settled.link ?? "", /^https:\/\/door\.example\/s\/[0-9a-f]{64}$/u)
			assert.isTrue(yield* opens(settled.link ?? ""))
			const [link] = links()
			assert.strictEqual(link?.madeBy, ADA)
			assert.strictEqual(link?.version, String(mark))
			assert.isAbove(link?.expiresAt ?? 0, yield* Clock.currentTimeMillis)
			// what the agent can read of it afterwards
			const told = JSON.stringify([
				door.approvals(call()),
				board.approvals.list(yield* Clock.currentTimeMillis, 50),
				links(),
			])
			assert.notInclude(told, (settled.link ?? "").slice(-64))
			assert.strictEqual(why("DesignUnshare"), "Turned off the public link to Home screen")
			assert.isFalse(yield* opens(settled.link ?? ""))
			assert.strictEqual(why("DesignUnshare"), "No public link to Home screen was open")
		}),
	)

	it.live("is kept nowhere: no table, backup, session, or log holds what opens it", () =>
		Effect.gen(function* () {
			const { sql, board, door, call, why, answered, opens } = setUp()
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			const logged: Array<unknown> = []
			const settled = yield* answered(true).pipe(
				Effect.provide(
					Logger.layer([Logger.make(({ message, cause }) => logged.push(message, cause))]),
				),
			)
			const link = settled.link ?? ""
			assert.isTrue(yield* opens(link))
			const tables = rows(
				sql,
				Schema.Struct({ name: Schema.String }),
				"SELECT name FROM sqlite_master WHERE type = 'table'",
			).map(({ name }) => JSON.stringify([name, sql.all(`SELECT * FROM "${name}"`)]))
			const lines = backupLines(sql)
			let backedUp = ""
			for (let next = lines.next(); next !== undefined; next = lines.next()) {
				backedUp += next
			}
			lines.close()
			const now = yield* Clock.currentTimeMillis
			const kept = {
				tables: tables.join("\n"),
				backup: JSON.stringify(backup(sql)) + backedUp,
				agent: JSON.stringify([door.approvals(call()), why("DesignShare")]),
				did: JSON.stringify(board.timeline.of({ bot: CLAUDE, take: 50 }, person(ADA, now))),
				result: settled.result ?? "",
				log: inspect(logged, { depth: null }),
			}
			for (const [where, text] of Object.entries(kept)) {
				assert.notInclude(text, link.slice(-64), where)
				assert.notInclude(text, "/s/", where)
			}
			// the places looked in are where it would be: each holds the rest of what happened
			assert.include(kept.tables, yield* digestOf(link.slice(-64)))
			assert.include(kept.backup, yield* digestOf(link.slice(-64)))
			assert.include(kept.agent, "Made a public link to Home screen")
		}),
	)

	it.live("makes none on a no, in a batch, or where links are off, and then asks nobody", () =>
		Effect.gen(function* () {
			const { board, door, call, why, waiting, answered, links } = setUp()
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			const denied = yield* answered(false)
			assert.deepStrictEqual([denied.state, denied.link], ["denied", undefined])
			const many = door.actMany(
				{ commands: [{ command: "DesignShare", input: { design: "home" } }] },
				call(),
			)
			assert.include(many[0], { refused: "NeedsApproval" })
			yield* answered(false)
			assert.strictEqual(why("DesignShare", { version: 1 }), "NotFound")
			board.publicLinks.turn(false)
			assert.strictEqual(why("DesignShare"), "NotAllowedHere")
			assert.deepStrictEqual([waiting(), links()], [[], []])
		}),
	)

	it.live(
		"is one link when the call is sent again with its key, and its person is asked once",
		() =>
			Effect.gen(function* () {
				const { shareAgain, waiting, answered, links } = setUp()
				assert.throws(shareAgain, "outside the workspace")
				assert.strictEqual((yield* answered(true)).state, "used")
				assert.include(shareAgain().done, "ran before")
				assert.deepStrictEqual([waiting().length, links().length], [0, 1])
			}),
	)

	it.live("still waits when this deployment has no address to open links at", () =>
		Effect.gen(function* () {
			const { why, waiting, answered, links } = setUp()
			assert.strictEqual(why("DesignShare"), "NeedsApproval")
			const refused = yield* Effect.flip(answered(true, {}))
			assert.include(refused.message, "address")
			assert.strictEqual(waiting().length, 1)
			assert.deepStrictEqual(links(), [])
		}),
	)
})
