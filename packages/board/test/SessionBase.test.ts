import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { baseWords, isRefName, SessionBase, trustOf } from "../src/SessionBase.ts"

// Where a session starts from: a branch the person names, or a pull request. A branch name reaches
// git on a machine as an argument, so what it may be is checked here and again there: no shell
// ever reads it, and it can never look like an option.

describe("a branch name", () => {
	it("takes the names branches have", () => {
		for (const name of [
			"main",
			"release/2.1",
			"feature/KIR-12_login-fix",
			"v1.0.0",
			"a",
			"user/topic.part",
			// real names use + @ and #
			"c++/port",
			"user@work/fix",
			"fix#12",
			"release+hotfix",
			"héllo",
		]) {
			assert.isTrue(isRefName(name), name)
		}
	})

	it("refuses one that begins with a dash, however it goes on", () => {
		for (const name of ["-b", "--upload-pack=x", "-", "--", "-main"]) {
			assert.isFalse(isRefName(name), name)
		}
	})

	it("refuses a space, a quote and the characters a shell or git reads", () => {
		for (const name of [
			"my branch",
			"a\tb",
			"a\nb",
			'say "hi"',
			"it's",
			"a`b",
			"a$(b)",
			"a;b",
			"a|b",
			"a&b",
			"a>b",
			"a<b",
			String.raw`a\b`,
			"a*b",
			"a?b",
			"a[b]",
			"a~b",
			"a^b",
			"a:b",
			"a@{b}",
			"a\0b",
			"a\u007Fb",
		]) {
			assert.isFalse(isRefName(name), JSON.stringify(name))
		}
	})

	it("refuses a name with the sequences git reads as something else: two dots and @{", () => {
		for (const name of ["a..b", "..", "a@{1}", "@{-1}", "main@{upstream}", "x@{"]) {
			assert.isFalse(isRefName(name), name)
		}
	})

	it("refuses what git does: dots in a row, a trailing slash or dot, .lock, an empty part", () => {
		for (const name of [
			"a..b",
			"a/",
			"/a",
			"a//b",
			"a.",
			"a.lock",
			"a/b.lock",
			"a/.b",
			".a",
			"",
			"@",
		]) {
			assert.isFalse(isRefName(name), JSON.stringify(name))
		}
	})

	it("is not a very long one", () => {
		assert.isTrue(isRefName("a".repeat(200)))
		assert.isFalse(isRefName("a".repeat(201)))
	})
})

describe("where a session starts from", () => {
	const read = Schema.decodeUnknownOption(SessionBase)

	it("reads a branch and a pull request, and nothing else", () => {
		assert.deepStrictEqual(read({ kind: "branch", name: "main" })._tag, "Some")
		assert.deepStrictEqual(
			read({ kind: "pull", number: 7, branch: "fix/login", fork: false })._tag,
			"Some",
		)
		assert.deepStrictEqual(read({ kind: "branch", name: "--evil" })._tag, "None")
		assert.deepStrictEqual(read({ kind: "branch", name: "a b" })._tag, "None")
		assert.deepStrictEqual(read({ kind: "pull", number: 0, branch: "a", fork: false })._tag, "None")
		assert.deepStrictEqual(
			read({ kind: "pull", number: 1.5, branch: "a", fork: false })._tag,
			"None",
		)
		assert.deepStrictEqual(read({ kind: "pull", number: 7, branch: "-a", fork: true })._tag, "None")
		assert.deepStrictEqual(read({ kind: "shell", name: "main" })._tag, "None")
	})

	it("says itself in words, naming a fork as someone else's code", () => {
		assert.strictEqual(baseWords({ kind: "branch", name: "main" }), "main")
		assert.strictEqual(
			baseWords({ kind: "pull", number: 7, branch: "fix/login", fork: false }),
			"pull request #7 (fix/login)",
		)
		assert.strictEqual(
			baseWords({ kind: "pull", number: 7, branch: "fix/login", fork: true }),
			"pull request #7 (fix/login, from a fork)",
		)
	})
})

describe("whose code a session starts from", () => {
	it("is foreign only for a pull request from a fork, and anything not said to be one is own", () => {
		assert.strictEqual(trustOf(null), "own")
		assert.strictEqual(trustOf({ kind: "branch", name: "main" }), "own")
		assert.strictEqual(trustOf({ kind: "pull", number: 7, branch: "fix", fork: false }), "own")
		assert.strictEqual(trustOf({ kind: "pull", number: 7, branch: "fix", fork: true }), "foreign")
	})
})
