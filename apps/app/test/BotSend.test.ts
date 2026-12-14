import { assert, describe, it } from "vitest"
import { Refused } from "@kira/board/Refused"
import {
	MESSAGE_NOT_SENT,
	NOT_SENT,
	notSentWords,
	sendEnded,
	sendOutcome,
} from "../src/bots/Send.ts"

// What a composer is told of a message sent to a bot: it keeps the words until this says they went.
describe("a message sent to a bot", () => {
	it("is nothing to the composer before one is sent, and on its way while it is", () => {
		assert.isNull(sendOutcome(NOT_SENT))
		assert.deepStrictEqual(sendOutcome({ _tag: "Pending", request: "r1" }), {
			_tag: "Pending",
			request: "r1",
		})
	})

	it("is refused with why when it did not go, so the words stay, and accepted when it did", () => {
		assert.deepStrictEqual(sendOutcome(sendEnded("r1", "Couldn't reach the server.")), {
			_tag: "Refused",
			request: "r1",
			reason: "Couldn't reach the server.",
		})
		assert.deepStrictEqual(sendOutcome(sendEnded("r1", null)), { _tag: "Accepted", request: "r1" })
	})

	// SEEN: offline, a message that did not go said "This change couldn't be saved."
	it("says the board's own reason when it refused, and that the message was not sent when it never got there", () => {
		assert.strictEqual(
			notSentWords(new Refused({ tag: "Unavailable", message: "Rex is paused." })),
			"Rex is paused.",
		)
		assert.strictEqual(notSentWords({ _tag: "UiRpcError" }), MESSAGE_NOT_SENT)
		assert.strictEqual(
			MESSAGE_NOT_SENT,
			"Your message wasn't sent. Check your connection and try again.",
		)
	})
})
