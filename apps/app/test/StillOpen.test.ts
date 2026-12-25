import { refusal } from "@kira/board/Refused"
import { CodeHostFailed, CodeNotAllowed, CodeNotFound } from "@kira/wire/CodeApi"
import { Cause, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { assert, describe, it } from "vitest"
import { stillOpen } from "../src/StillOpen.ts"

// What an open page shows of a read that worked once and then failed.

const failedWith = (error: unknown) =>
	AsyncResult.failureWithPrevious(Cause.fail(error), {
		previous: Option.some(AsyncResult.success("what was read")),
	})

describe("what was read before a read failed", () => {
	it("is shown no more once the server says it is not there for this reader", () => {
		for (const error of [
			refusal("NotFound"),
			refusal("NotYours"),
			refusal("NotAMember"),
			new CodeNotFound({ error: "There is no such session." }),
			new CodeNotAllowed({ error: "Only its person may." }),
		]) {
			assert.isTrue(Option.isNone(stillOpen(failedWith(error))), error._tag)
		}
	})

	it("stays while kira can't be reached or can't answer, and while a person signs in again", () => {
		for (const error of [
			refusal("Unavailable"),
			refusal("SignedOut"),
			new CodeHostFailed({ error: "The agent service did not answer." }),
			"Couldn't reach the server.",
		]) {
			assert.deepStrictEqual(stillOpen(failedWith(error)), Option.some("what was read"))
		}
	})

	it("is the answer itself while a read works, and nothing before the first", () => {
		assert.deepStrictEqual(stillOpen(AsyncResult.success(1)), Option.some(1))
		assert.isTrue(Option.isNone(stillOpen(AsyncResult.initial())))
	})
})
