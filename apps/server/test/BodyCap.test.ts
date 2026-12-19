import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { assert, describe, it } from "vitest"
import { MOST_CALL_BYTES, saysTooMuch } from "../src/BodyCap.ts"

const call = (length?: string) =>
	HttpServerRequest.fromWeb(
		new Request("https://kira.test/api/rpc", {
			method: "POST",
			headers: length === undefined ? {} : { "content-length": length },
		}),
	)

// KIR-232: a call that says it is larger than a call may be is refused before it is read
describe("a call's size", () => {
	it("is refused only when it says more than a call may carry", () => {
		assert.isFalse(saysTooMuch(call()))
		assert.isFalse(saysTooMuch(call("120")))
		assert.isFalse(saysTooMuch(call(String(MOST_CALL_BYTES))))
		assert.isTrue(saysTooMuch(call(String(MOST_CALL_BYTES + 1))))
		assert.isFalse(saysTooMuch(call("not a number")))
	})
})
