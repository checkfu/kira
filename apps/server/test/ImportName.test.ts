import { assert, describe, it } from "@effect/vitest"
import { nameOf } from "../src/ImportJob.ts"

// KIR-567: what kind of thing broke is said by its tag or its class, never by its message.
describe("what kind of thing broke an import", () => {
	it("is a refusal's tag, else an error's _tag, else its class, else what it is", () => {
		assert.strictEqual(
			nameOf({ tag: "NotYours", _tag: "Other", message: "secret words" }),
			"NotYours",
		)
		assert.strictEqual(nameOf({ _tag: "CheckfuError", message: "secret words" }), "CheckfuError")
		assert.strictEqual(nameOf(new TypeError("secret words")), "TypeError")
		assert.strictEqual(nameOf("a string"), "string")
		assert.strictEqual(nameOf(null), "object")
		assert.strictEqual(nameOf(undefined), "undefined")
	})
})
