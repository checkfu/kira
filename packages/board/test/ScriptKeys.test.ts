import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { SCRIPT_KEYS_MOST } from "../src/ScriptKeys.ts"
import { rows } from "../src/Sql.ts"
import { actorOf } from "../src/Bots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A person's key for a script: a connected app of theirs that the door opens for by the key's digest,
// while it is connected and no longer.

const ADA = "ada@example.com"
const idOf = (at: number) => `agent_${at.toString(16).padStart(32, "0")}`
const CI = idOf(1)

const refused = (work: () => unknown): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const setUp = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	return { sql, board }
}

describe("a key for a script", () => {
	it("opens the door as a connected app of its person's, untrusted until they say", () => {
		const { board } = setUp()
		const made = board.scriptKeys.make(CI, "CI", "d1", person(ADA, 2))
		assert.deepInclude(made, { client: "CI", owner: ADA, trusted: false, script: true })
		assert.deepStrictEqual(board.scriptKeys.byKey("d1"), { bot: CI, person: ADA })
		assert.isUndefined(board.scriptKeys.byKey("d2"))
		assert.isTrue(board.bots.admit(ADA, CI, "mcp", 3).outside)
		board.bots.set(CI, "trusted", true, person(ADA, 4))
		assert.isUndefined(board.bots.admit(ADA, CI, "mcp", 5).outside)
		// an app that signed in is no key
		board.bots.connect(idOf(2), "Claude", person(ADA, 6))
		assert.deepStrictEqual(
			board.bots.of(ADA).map((bot) => [bot.client, bot.script]),
			[
				["Claude", false],
				["CI", true],
			],
		)
	})

	it("stops at once when it is paused, and opens nothing once it is disconnected", () => {
		const { board } = setUp()
		board.scriptKeys.make(CI, "CI", "d1", person(ADA, 2))
		board.bots.set(CI, "paused", true, person(ADA, 3))
		assert.strictEqual(
			refused(() => board.bots.admit(ADA, CI, "mcp", 4)),
			"Paused",
		)
		board.bots.set(CI, "paused", false, person(ADA, 5))
		board.disconnectBot(CI, person(ADA, 6))
		assert.isUndefined(board.scriptKeys.byKey("d1"))
	})

	it("is a person's to make, never an agent's, and so many each", () => {
		const { board } = setUp()
		board.bots.connect(idOf(999), "Claude", person(ADA, 2))
		assert.strictEqual(
			refused(() => board.scriptKeys.make(CI, "CI", "d1", actorOf(ADA, idOf(999), "mcp", 3))),
			"PeopleOnly",
		)
		for (let made = 0; made < SCRIPT_KEYS_MOST; made += 1) {
			board.scriptKeys.make(idOf(made + 1), "CI", `d${made}`, person(ADA, 4))
		}
		assert.strictEqual(
			refused(() => board.scriptKeys.make(idOf(900), "CI", "more", person(ADA, 5))),
			"TooMany",
		)
		// what was refused left no app behind
		assert.isUndefined(board.bots.get(idOf(900)))
		// one disconnected makes room
		board.disconnectBot(CI, person(ADA, 6))
		assert.strictEqual(
			refused(() => board.scriptKeys.make(idOf(901), "CI", "more", person(ADA, 7))),
			"ran",
		)
	})

	it("is kept as a digest that no backup holds", () => {
		const { sql, board } = setUp()
		board.scriptKeys.make(CI, "CI", "d1", person(ADA, 2))
		assert.deepStrictEqual(
			rows(sql, Schema.Struct({ digest: Schema.String }), "SELECT digest FROM script_keys"),
			[{ digest: "d1" }],
		)
		assert.deepStrictEqual(backup(sql).tables["script_keys"], [{ bot: CI }])
	})
})
