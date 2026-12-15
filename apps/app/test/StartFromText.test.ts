import { assert, describe, it } from "vitest"
import { startFromOf } from "../src/StartFromText.ts"

// What is typed to say where a session starts from: a branch, or #12 for a pull request.

describe("where a session starts from, as typed", () => {
	it("is nothing when nothing is typed, a branch for a name, a pull request for #12", () => {
		assert.deepStrictEqual(startFromOf(""), { _tag: "Nothing" })
		assert.deepStrictEqual(startFromOf("   "), { _tag: "Nothing" })
		assert.deepStrictEqual(startFromOf(" release/2 "), {
			_tag: "From",
			base: { kind: "branch", name: "release/2" },
		})
		assert.deepStrictEqual(startFromOf("#12"), { _tag: "From", base: { kind: "pull", number: 12 } })
		// a number alone is a branch's name, not a pull request
		assert.deepStrictEqual(startFromOf("2024"), {
			_tag: "From",
			base: { kind: "branch", name: "2024" },
		})
	})

	it("refuses what is no branch's name, as git or a shell would read it, and what is no pull request's number", () => {
		for (const typed of ["--evil", "-b", "two words", 'q"uote', "a..b", "x@{1}", "$(id)", "a;b"]) {
			assert.strictEqual(startFromOf(typed)._tag, "Refused", typed)
		}
		for (const typed of ["#", "#0", "#x", "#-1", "#1.5", "#123456789", "# 12"]) {
			assert.strictEqual(startFromOf(typed)._tag, "Refused", typed)
		}
	})
})
