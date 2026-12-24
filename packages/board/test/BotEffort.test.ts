import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { appliedOf } from "../src/HostedBots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const COPY = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt_1", keyDigest: "d1" }, 3)
	return board
}

describe("how hard a bot thinks", () => {
	it("is its person's to set, with history and Undo, and its agent is told of each", () => {
		const board = setUp()
		assert.isNull(board.hosted.get(MAX)?.effort)
		board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
		board.hosted.edit(MAX, { effort: "high" }, person(ADA, 5))
		assert.deepInclude(board.hosted.get(MAX), { effort: "high", behind: true })
		const line = board.line(board.lastLine())
		assert.deepInclude(line, { type: "hosted_bot", field: "effort", was: null, now: "high" })

		board.hosted.heard(MAX, 6, appliedOf([], null, "", "high"))
		board.undo(line?.seq ?? 0, person(ADA, 7), "u1")
		assert.deepInclude(board.hosted.get(MAX), { effort: null, behind: true })
		assert.throws(
			() => board.hosted.edit(MAX, { effort: "low" }, person(BOB, 8)),
			/belongs to someone else/u,
		)
	})

	it("is named to a conversation begun before it changed, and goes with a copy", () => {
		const board = setUp()
		board.hosted.heard(MAX, 4, appliedOf([], null, ""))
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(ADA, 5))
		board.hosted.attach(CHAT, "sesn_1", 6)
		board.hosted.edit(MAX, { effort: "max" }, person(ADA, 7))
		board.hosted.heard(MAX, 8, appliedOf([], null, "", "max"))
		assert.deepStrictEqual(board.hosted.ownChat(CHAT, person(ADA, 9)).changed, ["effort"])
		assert.strictEqual(board.copyBot(MAX, COPY, "UTC", person(ADA, 10), null).bot.effort, "max")
	})
})
