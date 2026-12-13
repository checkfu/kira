import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { STANDING_LASTS_MOST } from "../src/Standing.ts"
import type { Input } from "../src/Standing.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const DAY = 86_400_000

/** A bot with a working connection whose "send" tool asks each time. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.connections.start(
		{ id: "c1", owner: BOT, server: "https://chat.example.com/mcp" },
		person(ADA, 3),
		"k-c",
	)
	board.connections.checked(
		"c1",
		{
			attempt: 1,
			ok: true,
			tools: [{ name: "send", description: "Sends a message.", readOnly: false }],
		},
		4,
	)
	board.connections.confirm(
		"c1",
		board.connections.get("c1")?.foundDigest ?? "",
		["send"],
		person(ADA, 5),
		"k-ok",
	)
	return board
}
const grant = (board: ReturnType<typeof setUp>, uses = 2, expiresAt = 10 + 7 * DAY) =>
	board.standing.grant(
		{
			id: "s1",
			bot: BOT,
			connection: "c1",
			tool: "send",
			fixed: { channel: "#ops" },
			uses,
			expiresAt,
		},
		person(ADA, 10),
		"k-grant",
	)
const call = (input: Input, marked = false) => ({
	bot: BOT,
	connection: "c1",
	tool: "send",
	input,
	marked,
})
const refusedOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
}

describe("standing approvals", () => {
	it("each use is counted, and the last one spends it", () => {
		const board = setUp()
		assert.deepStrictEqual([grant(board).state, grant(board).remaining], ["active", 2])
		assert.strictEqual(
			board.standing.use(call({ channel: "#ops", text: "Deployed" }), 20)?.remaining,
			1,
		)
		assert.strictEqual(
			board.standing.use(call({ channel: "#ops", text: "Rolled back" }), 21)?.state,
			"spent",
		)
		assert.isUndefined(board.standing.use(call({ channel: "#ops", text: "Again" }), 22))
		// kept as which fields it set, never what they said
		assert.deepStrictEqual(
			board.standing.uses("s1").map((use) => use.summary),
			["channel, text", "channel, text"],
		)
		assert.notInclude(JSON.stringify(board.history("standing", "s1")), "Deployed")
	})

	it("covers only the fields it fixed, and only its tool", () => {
		const board = setUp()
		grant(board)
		assert.isUndefined(board.standing.use(call({ channel: "#general", text: "Hi" }), 20))
		assert.isUndefined(board.standing.use(call({ text: "Hi" }), 20))
		assert.isUndefined(board.standing.use({ ...call({ channel: "#ops" }), tool: "other" }, 20))
		assert.strictEqual(board.standing.get("s1")?.remaining, 2)
	})

	it("a marked actor never uses one, and a tool that always runs needs none", () => {
		const board = setUp()
		grant(board)
		assert.isUndefined(board.standing.use(call({ channel: "#ops" }, true), 20))
		board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 21), "k-always")
		assert.isUndefined(board.standing.use(call({ channel: "#ops" }), 22))
		assert.strictEqual(board.standing.get("s1")?.remaining, 2)
	})

	it("ends within thirty days, and expires on its day", () => {
		const board = setUp()
		assert.strictEqual(
			refusedOf(() => grant(board, 2, 10 + STANDING_LASTS_MOST + 1)),
			"BadInput",
		)
		grant(board, 2, 10 + DAY)
		board.standing.expire(10 + DAY)
		assert.strictEqual(board.standing.get("s1")?.state, "expired")
		assert.isUndefined(board.standing.use(call({ channel: "#ops" }), 10 + DAY + 1))
	})

	it("only a person grants or revokes one, and a disconnected connection revokes its own", () => {
		const board = setUp()
		const claude = board.bots.admit(ADA, BOT, "mcp", 11)
		assert.strictEqual(
			refusedOf(() =>
				board.standing.grant(
					{
						id: "s2",
						bot: BOT,
						connection: "c1",
						tool: "send",
						fixed: {},
						uses: 1,
						expiresAt: 10 + DAY,
					},
					claude,
					"k-bot",
				),
			),
			"PeopleOnly",
		)
		grant(board)
		assert.strictEqual(
			refusedOf(() => board.standing.revoke("s1", claude, "k-bot-revoke")),
			"PeopleOnly",
		)
		board.connections.disconnect("c1", person(ADA, 30), "k-gone")
		assert.strictEqual(board.standing.get("s1")?.state, "revoked")
		assert.strictEqual(
			refusedOf(() => board.standing.revoke("s1", person(ADA, 31), "k-again")),
			"NotAllowedHere",
		)
	})

	it("a person revokes one; a grant names a listed tool on a working connection of that bot", () => {
		const board = setUp()
		assert.strictEqual(
			refusedOf(() =>
				board.standing.grant(
					{
						id: "s3",
						bot: BOT,
						connection: "c1",
						tool: "delete",
						fixed: {},
						uses: 1,
						expiresAt: 10 + DAY,
					},
					person(ADA, 10),
					"k-missing",
				),
			),
			"NotFound",
		)
		grant(board)
		assert.strictEqual(board.standing.revoke("s1", person(ADA, 12), "k-revoke").state, "revoked")
		assert.isUndefined(board.standing.use(call({ channel: "#ops" }), 13))
	})

	it("goes with its bot, and with the bot's person", () => {
		const board = setUp()
		grant(board)
		board.disconnectBot(BOT, person(ADA, 40))
		assert.strictEqual(board.standing.get("s1")?.state, "revoked")
	})
})
