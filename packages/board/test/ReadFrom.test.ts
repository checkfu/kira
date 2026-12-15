import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Mark unread from here: the reader's read position in a channel moves back to just before a
// message, so it and what came after count as new again. Personal state: no history.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CAL = "cal@example.com"
const ada = (at = 10) => person(ADA, at)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	for (const [email, name] of [
		[BEA, "Bea"],
		[CAL, "Cal"],
	] as const) {
		board.people.invite(email, ada(1))
		board.people.join(email, name, person(email, 1))
	}
	board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
	for (const [id, at] of [
		["m1", 10],
		["m2", 20],
		["m3", 30],
	] as const) {
		board.messages.post(
			{ id, homeType: "channel", home: "c1", body: `Said ${id}` },
			person(BEA, at),
			id,
		)
	}
	return board
}

const unread = (board: ReturnType<typeof setUp>, reader = ADA) =>
	board.channels.list(reader).find((channel) => channel.id === "c1")?.unread

describe("marking a channel unread from a message", () => {
	it("makes that message and what came after new again, and only for the reader", () => {
		const board = setUp()
		board.notices.seen("channel", "c1", ada(100))
		assert.strictEqual(unread(board), 0)
		board.channels.unseenFrom("c1", "m2", ada(110))
		assert.strictEqual(unread(board), 2)
		// Bea's own are never new to her, and Cal's position is his
		assert.strictEqual(unread(board, BEA), 0)
		board.notices.seen("channel", "c1", person(CAL, 100))
		assert.strictEqual(unread(board, CAL), 0)
		// seen again, it clears; marked from the first, all three
		board.notices.seen("channel", "c1", ada(120))
		assert.strictEqual(unread(board), 0)
		board.channels.unseenFrom("c1", "m1", ada(130))
		assert.strictEqual(unread(board), 3)
	})

	it("is for a message that is in that channel, and for a channel the reader may read", () => {
		const board = setUp()
		const tag = (work: () => unknown) => {
			try {
				work()
				return "ran"
			} catch (error) {
				return isRefused(error) ? error.tag : String(error)
			}
		}
		board.channels.create({ id: "c2", title: "random" }, person(BEA, 2), "c2")
		assert.strictEqual(
			tag(() => board.channels.unseenFrom("c2", "m1", ada(110))),
			"NotFound",
		)
		board.channels.start({ id: "d1", with: [BEA] }, person(BEA, 40), "d1")
		board.messages.post(
			{ id: "dm1", homeType: "channel", home: "d1", body: "Secret" },
			person(BEA, 41),
			"dm1",
		)
		assert.strictEqual(
			tag(() => board.channels.unseenFrom("d1", "dm1", person(CAL, 50))),
			"NotFound",
		)
	})
})
