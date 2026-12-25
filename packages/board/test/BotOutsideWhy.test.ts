import { assert, describe, it } from "vitest"
import { asksMore } from "../src/AsksMore.ts"
import { makeBoard } from "../src/Board.ts"
import { WORKSPACE } from "../src/Connections.ts"
import type { FoundTool } from "../src/Connections.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-860: a bot its person trusts is marked as outside while it holds a tool whose words are from
// outside, because its agent cannot say when one was used. That is a different thing from a bot
// that really was handed outside words today, or one its person does not trust. The board marks
// all three as it always has; this says which of them only holds tools, so a screen may draw the
// mark where it means something to the reader.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const AGENT = `agent_${"c".repeat(32)}`
const READ: FoundTool = { name: "search", description: "Finds pages.", readOnly: true }
const NOW = 1_800_000_000_000

const withTool = (owner = AGENT) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	board.connections.start(
		{ id: "c1", owner, server: "https://tools.example.com/mcp" },
		person(ADA, 10),
		"k-start",
	)
	board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ] }, 11)
	board.connections.confirm(
		"c1",
		board.connections.get("c1")?.foundDigest ?? "",
		["search"],
		person(ADA, 12),
		"k-confirm",
	)
	return board
}

describe("why a trusted bot's words are marked as from outside", () => {
	it("is only that it holds a tool, until its session is handed something from outside", () => {
		const board = withTool()
		assert.isTrue(board.bots.admit(ADA, AGENT, "mcp", NOW).outside === true)
		assert.strictEqual(board.bots.outsideWhy(AGENT, ADA, NOW), "holdsTool")
		// handed outside words today: the mark now says what happened, not what could
		board.bots.mark(AGENT, NOW, "words from outside, in a message")
		assert.strictEqual(board.bots.outsideWhy(AGENT, ADA, NOW), "read")
		// the next day it is only the tool again
		assert.strictEqual(board.bots.outsideWhy(AGENT, ADA, NOW + 86_400_000), "holdsTool")
	})

	it("is that it is not trusted, for a bot its person does not trust; read, for one acting for a teammate", () => {
		const board = withTool()
		assert.strictEqual(board.bots.outsideWhy(AGENT, BEA, NOW), "read")
		board.bots.set(AGENT, "trusted", false, person(ADA, 20))
		assert.strictEqual(board.bots.outsideWhy(AGENT, ADA, NOW), "untrusted")
	})

	it("is not that for a workspace's app it takes, which asks first and marks nothing it writes", () => {
		const board = withTool(WORKSPACE)
		const unasked = () => {
			const actor = board.bots.admit(ADA, AGENT, "mcp", NOW)
			// its words are its own all along: only what it may do unasked changes
			assert.isUndefined(actor.outside)
			assert.isFalse(board.bots.writesOutside(AGENT, ADA, NOW))
			return board.bots.mayActUnasked(actor)
		}
		// connected for the workspace, and not taken: nothing of the bot's
		assert.isTrue(unasked())
		board.connections.attach("c1", AGENT, true, person(ADA, 20), "k-take")
		assert.isFalse(unasked())
		assert.deepStrictEqual(asksMore(board, AGENT, NOW), {
			_tag: "Holds",
			apps: ["tools.example.com"],
		})
		board.connections.setPolicy("c1", "search", "ask", "off", person(ADA, 21), "k-off")
		assert.isTrue(unasked())
		board.connections.setPolicy("c1", "search", "off", "ask", person(ADA, 22), "k-on")
		assert.isFalse(unasked())
		board.connections.bringsOutside("c1", true, false, person(ADA, 23), "k-clean")
		assert.isTrue(unasked())
		board.connections.bringsOutside("c1", false, true, person(ADA, 24), "k-brings")
		board.connections.attach("c1", AGENT, false, person(ADA, 25), "k-leave")
		assert.isTrue(unasked())
		assert.isUndefined(asksMore(board, AGENT, NOW))
	})

	it("asks first with an app of its own too, whose words mark what it writes", () => {
		const board = withTool()
		const actor = board.bots.admit(ADA, AGENT, "mcp", NOW)
		assert.isTrue(actor.outside)
		assert.isFalse(board.bots.mayActUnasked(actor))
	})

	it("is not that for a bot that holds no such tool: it is not marked at all", () => {
		const board = withTool()
		board.connections.bringsOutside("c1", true, false, person(ADA, 21), "k-out")
		assert.isFalse(board.bots.admit(ADA, AGENT, "mcp", NOW).outside === true)
		assert.strictEqual(board.bots.outsideWhy(AGENT, ADA, NOW), "read")
	})
})
