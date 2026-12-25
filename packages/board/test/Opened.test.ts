import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { memory } from "./sqlite.ts"

// Where a person last was: a chat or a group they opened, or wrote in. A bot's answer or a task
// run in the background moves a conversation's own clock, never this (Landing.ts).

const BEA = "bea@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
	board.hosted.made(MAX, { agent: "a-max", vault: "v-max", keyDigest: "k-max" }, 3)
	board.hosted.make({ id: SAM, name: "Sam", emoji: "🦉", instructions: "" }, person(BEA, 4), null)
	board.hosted.made(SAM, { agent: "a-sam", vault: "v-sam", keyDigest: "k-sam" }, 5)
	return board
}

describe("where a person last was", () => {
	it("is the conversation they opened or wrote in, not the one a bot moved", () => {
		const board = setUp()
		board.hosted.startChat(
			{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Hello", main: true },
			person(BEA, 6),
		)
		// written in: the first message marks it, without its being opened
		assert.deepStrictEqual(board.opened.list(BEA), [
			{ conversation: `chat_${"1".repeat(32)}`, at: 6 },
		])
		// a group made lands the person in it
		board.botGroups.create(
			{ id: `group_${"1".repeat(24)}`, title: "Planning", bots: [MAX, SAM], lead: MAX },
			person(BEA, 9),
			"k-g1",
		)
		assert.deepStrictEqual(board.opened.list(BEA)[0], {
			conversation: `group_${"1".repeat(24)}`,
			at: 9,
		})
		// reading a group is not having it open: the read marks nothing
		board.botGroups.view(`group_${"1".repeat(24)}`, person(BEA, 10))
		assert.strictEqual(board.opened.list(BEA)[0]?.at, 9)
		// the page says it opened: that is the mark, at the command's own time
		board.hosted.open(`chat_${"1".repeat(32)}`, person(BEA, 20))
		assert.deepStrictEqual(board.opened.list(BEA)[0], {
			conversation: `chat_${"1".repeat(32)}`,
			at: 20,
		})
		board.botGroups.open(`group_${"1".repeat(24)}`, person(BEA, 30))
		assert.deepStrictEqual(board.opened.list(BEA)[0], {
			conversation: `group_${"1".repeat(24)}`,
			at: 30,
		})
	})

	it("is kept under one spelling of the person, and for a conversation that is theirs only", () => {
		const board = setUp()
		board.hosted.startChat(
			{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Hello", main: true },
			person(BEA, 6),
		)
		board.hosted.open(`chat_${"1".repeat(32)}`, person("Bea@Example.com", 8))
		assert.deepStrictEqual(board.opened.list("BEA@example.com"), [
			{ conversation: `chat_${"1".repeat(32)}`, at: 8 },
		])
		// someone else's chat, and a group that is not there, are no conversation of theirs
		board.people.invite("ada@example.com", person(BEA, 7))
		board.people.join("ada@example.com", "Ada", person("ada@example.com", 9))
		assert.strictEqual(
			refusedAs(() => board.hosted.open(`chat_${"1".repeat(32)}`, person("ada@example.com", 10))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => board.botGroups.open(`group_${"9".repeat(24)}`, person(BEA, 10))),
			"NotFound",
		)
		assert.deepStrictEqual(board.opened.list("ada@example.com"), [])
	})
})
