import { assert, describe, it } from "vitest"
import { issueBranchName } from "../src/routes.ts"

// A git branch for an issue: its key, then its title, lower case, words joined by hyphens.

const branch = (number: number, title: string) => issueBranchName("KIR", { number, title })

describe("an issue's git branch name", () => {
	it("is the key then the title's words, without punctuation", () => {
		assert.strictEqual(branch(12, "Fix the login page!"), "kir-12-fix-the-login-page")
		assert.strictEqual(
			branch(3, "Don't crash: on (empty) input?"),
			"kir-3-don-t-crash-on-empty-input",
		)
	})

	it("never has doubled, leading or trailing hyphens", () => {
		assert.strictEqual(branch(4, "  --Too   many -- spaces--  "), "kir-4-too-many-spaces")
	})

	it("drops letters outside a-z and emoji, keeping accented letters' base", () => {
		assert.strictEqual(branch(5, "Café naïve 🚀 修复登录 login"), "kir-5-cafe-naive-login")
		assert.strictEqual(branch(6, "修复登录🚀"), "kir-6")
	})

	it("is just the key for an empty title", () => {
		assert.strictEqual(branch(7, ""), "kir-7")
	})

	it("is cut to about 60 characters, never ending in a hyphen", () => {
		const long = branch(8, "word ".repeat(40))
		assert.isAtMost(long.length, 60)
		assert.isTrue(long.startsWith("kir-8-word-word"))
		assert.isFalse(long.endsWith("-"))
		assert.match(long, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
	})
})
