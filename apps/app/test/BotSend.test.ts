import { assert, describe, it } from "vitest"
import { NOT_SENT, sendEnded, sendOutcome } from "../src/bots/Send.ts"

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
})
