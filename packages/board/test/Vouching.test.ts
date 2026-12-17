import { assert, describe, it } from "@effect/vitest"
import {
	NO_ONE,
	vouches,
	vouchingForAccount,
	vouchingOf,
	vouchingSetting,
} from "../src/Vouching.ts"
import type { Vouching } from "../src/Vouching.ts"

describe("what a deployment says of whom it vouches for", () => {
	it("is read back as it was written", () => {
		const these: Vouching = { _tag: "These", emails: ["ada@example.com", "cy@example.com"] }
		assert.deepStrictEqual(vouchingOf(vouchingSetting(these)), these)
		assert.deepStrictEqual(vouchingOf(vouchingSetting({ _tag: "Anyone" })), { _tag: "Anyone" })
	})

	it("is no one when the setting is missing, empty, or not one", () => {
		for (const setting of [
			undefined,
			"",
			"   ",
			"not json",
			"{}",
			'{"_tag":"Everyone"}',
			'{"_tag":"These"}',
		]) {
			assert.deepStrictEqual(vouchingOf(setting), NO_ONE, String(setting))
		}
		assert.isFalse(vouches(NO_ONE, "ada@example.com"))
	})

	it("names an address however it is cased or spaced", () => {
		const these: Vouching = { _tag: "These", emails: [" Ada@Example.com "] }
		assert.isTrue(vouches(these, "ada@example.com"))
		assert.isTrue(vouches(these, "ADA@EXAMPLE.COM "))
		assert.isFalse(vouches(these, "ada@example.org"))
		assert.isTrue(vouches({ _tag: "Anyone" }, "anyone@example.com"))
	})

	it("is the account's people who accepted their place, each once", () => {
		assert.deepStrictEqual(
			vouchingForAccount([
				{ email: "Ada@Example.com", status: "accepted" },
				{ email: "ada@example.com", status: "accepted" },
				{ email: "cy@example.com", status: "pending" },
				{ email: null, status: "accepted" },
				{ status: "accepted" },
				{ email: "not an address", status: "accepted" },
				{ email: "dan@example.com", status: "accepted" },
			]),
			{ _tag: "These", emails: ["ada@example.com", "dan@example.com"] },
		)
		assert.deepStrictEqual(vouchingForAccount([]), NO_ONE)
	})
})
