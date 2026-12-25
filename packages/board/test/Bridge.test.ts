import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { bridgedChannelId, mirroredMessageId } from "../src/Bridge.ts"
import type { Mirrored } from "../src/Bridge.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bridge mirrors an outside chat workspace in and sends nothing back: facts from outside, each
// delivered at least once and in any order.

const ADA = "ada@example.com"
const CHANNEL = bridgedChannelId("chat", "C1")
const MESSAGE = mirroredMessageId("chat", "M1")

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bridge.channel("chat", "C1", "general", 2)
	return board
}
const seen = (more: Partial<Mirrored> = {}): Mirrored => ({
	system: "chat",
	id: "M1",
	channel: "C1",
	from: { id: "U1", name: "Sam" },
	sentAt: 10,
	body: "Ship it today, @ada@example.com",
	...more,
})

describe("a bridge", () => {
	it("mirrors a channel once, its id from the outside one, apart from a name already here", () => {
		const board = setUp()
		board.channels.create({ id: "c-mine", title: "random" }, person(ADA, 3), "k-c")
		assert.strictEqual(board.bridge.channel("chat", "C1", "general", 4), CHANNEL)
		board.bridge.channel("chat", "C2", "random", 5)
		assert.strictEqual(board.channels.get(CHANNEL)?.bridged, "chat:C1")
		assert.strictEqual(board.channels.get(bridgedChannelId("chat", "C2"))?.title, "random (chat)")
	})

	it("makes a message once and never overwrites it, from a contact, telling nobody", () => {
		const board = setUp()
		board.bridge.message(seen())
		board.bridge.message(seen({ body: "something else" }))
		const shown = board.messages.thread("channel", CHANNEL)
		assert.deepStrictEqual(
			shown.map((each) => [each.id, each.body, each.author, each.source, each.placeholder]),
			[[MESSAGE, "Ship it today, @ada@example.com", "chat:U1", "chat:M1", false]],
		)
		assert.strictEqual(board.notices.inbox(ADA).entries.length, 0)
	})

	it("takes an edit only when newer than the last, and keeps a delete", () => {
		const board = setUp()
		board.bridge.message(seen())
		board.bridge.edit("chat", "M1", "C1", 30, "Ship it tomorrow")
		board.bridge.edit("chat", "M1", "C1", 20, "Ship it Friday")
		assert.strictEqual(board.messages.get(MESSAGE)?.body, "Ship it tomorrow")
		assert.strictEqual(board.messages.get(MESSAGE)?.editedAt, 30)
		board.bridge.delete("chat", "M1", "C1", 40)
		assert.isTrue(board.messages.get(MESSAGE)?.archived)
	})

	it("story 24: an edit and a delete, each delivered twice and out of order, are one message shown as retracted", () => {
		const board = setUp()
		board.bridge.delete("chat", "M1", "C1", 40)
		board.bridge.edit("chat", "M1", "C1", 30, "Ship it tomorrow")
		board.bridge.message(seen())
		board.bridge.delete("chat", "M1", "C1", 40)
		board.bridge.edit("chat", "M1", "C1", 30, "Ship it tomorrow")
		board.bridge.message(seen())
		const all = board.messages.thread("channel", CHANNEL)
		assert.deepStrictEqual(
			all.map((each) => [each.id, each.body, each.archived, each.placeholder, each.author]),
			[[MESSAGE, "Ship it tomorrow", true, false, "chat:U1"]],
		)
	})

	it("holds a reply's first message till it comes, and the channel stays the bridge's", () => {
		const board = setUp()
		board.bridge.message(seen({ id: "M2", parent: "M1", sentAt: 12, body: "Agreed" }))
		assert.isTrue(board.messages.get(MESSAGE)?.placeholder)
		board.bridge.message(seen())
		assert.isFalse(board.messages.get(MESSAGE)?.placeholder)
		assert.strictEqual(board.messages.get(mirroredMessageId("chat", "M2"))?.parent, MESSAGE)
		// a person replies in a thread, but starts none
		board.messages.post(
			{ id: "m-reply", homeType: "channel", home: CHANNEL, parent: MESSAGE, body: "Noted" },
			person(ADA, 50),
			"k-reply",
		)
		try {
			board.messages.post(
				{ id: "m-top", homeType: "channel", home: CHANNEL, body: "Hi" },
				person(ADA, 51),
				"k-top",
			)
			assert.fail("a top-level post in a mirrored channel")
		} catch (error) {
			assert.isTrue(isRefused(error) && error.tag === "NotAllowedHere")
		}
	})

	it("writes lines nobody can undo", () => {
		const board = setUp()
		board.bridge.message(seen())
		board.bridge.edit("chat", "M1", "C1", 30, "Ship it tomorrow")
		const edit = board.history("message", MESSAGE).find((line) => line.field === "mirror_edited_at")
		assert.isDefined(edit)
		try {
			board.records.undo(edit?.seq ?? 0, person(ADA, 60), "k-undo")
			assert.fail("undid a mirrored edit")
		} catch (error) {
			assert.strictEqual(isRefused(error) ? error.tag : String(error), "CannotUndo")
		}
		assert.strictEqual(board.messages.get(MESSAGE)?.body, "Ship it tomorrow")
	})

	it("gives a mirrored channel no listener: it would never wake", () => {
		const board = setUp()
		const BOT = `agent_${"b".repeat(32)}`
		board.bots.connect(BOT, "Claude", person(ADA, 3))
		try {
			board.channels.edit(CHANNEL, "listener", null, BOT, person(ADA, 4), "k-listen")
			assert.fail("a listener on a mirrored channel")
		} catch (error) {
			assert.isTrue(isRefused(error) && error.tag === "BadInput")
		}
	})
})
