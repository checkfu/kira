import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Search inside one conversation: the words the board's search finds, only where they were said in
// that channel, and never a direct conversation the reader is not in.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CAL = "cal@example.com"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [email, name] of [
		[BEA, "Bea"],
		[CAL, "Cal"],
	] as const) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, name, person(email, 1))
	}
	board.channels.create({ id: "c1", title: "general" }, person(ADA, 2), "c1")
	board.channels.create({ id: "c2", title: "random" }, person(ADA, 2), "c2")
	const say = (id: string, home: string, body: string, by = ADA) =>
		board.messages.post({ id, homeType: "channel", home, body }, person(by, 10), id)
	say("m1", "c1", "Lunch at noon?")
	say("m2", "c2", "Lunch is on me")
	say("m3", "c1", "Roadmap review today")
	return { board, say }
}

describe("search inside a conversation", () => {
	it("finds the words only where they were said in that channel", () => {
		const { board } = setUp()
		const everywhere = board.search("lunch", 20, ADA).messages.map((message) => message.id)
		assert.deepStrictEqual([...everywhere].sort(), ["m1", "m2"])
		const inside = board.search("lunch", 20, ADA, "c1").messages.map((message) => message.id)
		assert.deepStrictEqual(inside, ["m1"])
		// nothing else of the workspace answers in a conversation's search
		const answer = board.search("lunch", 20, ADA, "c1")
		assert.deepStrictEqual(
			[answer.issues.length, answer.docs.length, answer.projects.length],
			[0, 0, 0],
		)
	})

	it("finds nothing in a direct conversation of other people's", () => {
		const { board } = setUp()
		const direct = board.channels.start({ id: "d1", with: [CAL] }, person(BEA, 3), "d1")
		board.messages.post(
			{ id: "dm1", homeType: "channel", home: direct.id, body: "Lunch is a secret" },
			person(BEA, 11),
			"dm1",
		)
		assert.deepStrictEqual(board.search("lunch", 20, ADA, direct.id).messages, [])
		assert.deepStrictEqual(
			board.search("lunch", 20, BEA, direct.id).messages.map((message) => message.id),
			["dm1"],
		)
	})
})
