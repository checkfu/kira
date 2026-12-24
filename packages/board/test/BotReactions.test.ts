import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The emoji a person puts on a bot's answers: theirs alone, and told to the bot once.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_0123456789ab"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, person(ADA, 4))
	const mark = (emoji: string, on = true, who = ADA, at = 5) =>
		board.botReactions.set(
			{ chat: CHAT, turn: "turn_1", emoji, on, said: "It is Tuesday" },
			person(who, at),
		)
	const refused = (work: () => void): string | undefined => {
		try {
			work()
			return undefined
		} catch (error) {
			return isRefused(error) ? error.tag : String(error)
		}
	}
	return { board, mark, refused }
}

describe("a person's emoji on a bot's answer", () => {
	it("is put on once, taken off, and read back by its person alone", () => {
		const { board, mark, refused } = setUp()
		mark("👍")
		mark("👍")
		mark("👀")
		assert.deepStrictEqual(board.botReactions.of(CHAT, person(ADA, 6)), [
			{ turn: "turn_1", emoji: "👍" },
			{ turn: "turn_1", emoji: "👀" },
		])
		mark("👍", false)
		assert.deepStrictEqual(board.botReactions.of(CHAT, person(ADA, 6)), [
			{ turn: "turn_1", emoji: "👀" },
		])
		assert.strictEqual(
			refused(() => mark("👍", true, BEN)),
			"NotFound",
		)
		assert.strictEqual(
			refused(() => void board.botReactions.of(CHAT, person(BEN, 6))),
			"NotFound",
		)
	})

	it("is told once, and one put on while the bot was being told is told after", () => {
		const { board, mark } = setUp()
		mark("👍")
		const heard = board.botReactions.toTell(CHAT)
		assert.deepStrictEqual(
			heard.map(({ emoji, said }) => [emoji, said]),
			[["👍", "It is Tuesday"]],
		)
		mark("👀")
		board.botReactions.told(CHAT, heard)
		assert.deepStrictEqual(
			board.botReactions.toTell(CHAT).map(({ emoji }) => emoji),
			["👀"],
		)
		// taken off before the bot heard of it: there is nothing to tell
		mark("👀", false)
		assert.isEmpty(board.botReactions.toTell(CHAT))
	})

	it("can be read and not changed once its bot is retired", () => {
		const { board, mark, refused } = setUp()
		mark("👍")
		board.disconnectBot(MAX, person(ADA, 6))
		assert.lengthOf(board.botReactions.of(CHAT, person(ADA, 7)), 1)
		assert.strictEqual(
			refused(() => mark("👍", false)),
			"NotFound",
		)
	})
})
