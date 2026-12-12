import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { DELIVERY_KEPT } from "../src/Deliveries.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { actorOf } from "../src/Bots.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

describe("deliveries taken from outside senders", () => {
	it("knows a delivery taken before, by sender, for thirty days", () => {
		const board = makeBoard(memory())
		board.deliveries.keep("github", "d1", 1000)
		assert.strictEqual(board.deliveries.taken("github", "d1"), true)
		// another sender's id is its own
		assert.strictEqual(board.deliveries.taken("other", "d1"), false)
		// a delivery past thirty days goes as a new one is kept
		board.deliveries.keep("github", "d2", 1000 + DELIVERY_KEPT + 1)
		assert.strictEqual(board.deliveries.taken("github", "d1"), false)
		assert.strictEqual(board.deliveries.taken("github", "d2"), true)
	})
})

describe("an automation's webhook address", () => {
	it("is made by a person, once per key, and never by a bot", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(BOT, "Claude", person(ADA, 2))
		board.automations.create({ id: "a1", title: "Triage" }, person(ADA, 3), "a1")
		assert.strictEqual(board.automations.makeHook("a1", "d1", person(ADA, 4), "h1"), true)
		// sent again, nothing new is made, and the caller is told so
		assert.strictEqual(board.automations.makeHook("a1", "d2", person(ADA, 5), "h1"), false)
		assert.deepStrictEqual(board.automations.hookDigests("a1", 6), ["d1"])
		const bot = actorOf(ADA, BOT, "mcp", 7)
		try {
			board.automations.makeHook("a1", "d3", bot, "h2")
			assert.fail("a bot made an address")
		} catch (error) {
			assert.ok(isRefused(error) && error.tag === "PeopleOnly")
		}
		assert.deepStrictEqual(
			board.history("automation", "a1").map((line) => line.field),
			["created", "hook_made_at"],
		)
	})
})
