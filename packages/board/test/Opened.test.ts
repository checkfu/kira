import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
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
		// a newer group, read once, marks nothing: reads don't write where they were
		board.botGroups.create(
			{ id: `group_${"1".repeat(24)}`, title: "Planning", bots: [MAX, SAM], lead: MAX },
			person(BEA, 9),
			"k-g1",
		)
		board.botGroups.view(`group_${"1".repeat(24)}`, person(BEA, 10))
		assert.deepStrictEqual(
			board.opened.list(BEA).some((each) => each.conversation === `group_${"1".repeat(24)}`),
			false,
		)
		// written in: the group is where they last were
		board.botGroups.say(`group_${"1".repeat(24)}`, "Plan the week", person(BEA, 11), MAX, null)
		assert.deepStrictEqual(board.opened.list(BEA)[0], {
			conversation: `group_${"1".repeat(24)}`,
			at: 11,
		})
		// seen does not mark: reading marks nothing; the page says where the person is
		board.hosted.seen(`chat_${"1".repeat(32)}`, 20, person(BEA, 20))
		assert.deepStrictEqual(board.opened.list(BEA)[0], {
			conversation: `group_${"1".repeat(24)}`,
			at: 11,
		})
	})
})
