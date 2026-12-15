import { assert, describe, it } from "vitest"
import { HOST_WORDS_MOST, hostWordsOf } from "../src/CodeSessions.ts"

// The agent service says why it refused a start; what is kept of it is what a person can act on, and no more.

describe("the agent service's words for a refused start", () => {
	it("keeps the name of a secret, and leaves out a value, an id and an address", () => {
		const kept = hostWordsOf(
			"Credential vcrd_0123456789abcdef0123456789 for GH_TOKEN holds sk-live-aaaaaaaaaaaaaaaaaaaaaaaaaaaa; see https://api.example.com/v1/credentials/abc.",
		)
		assert.include(kept ?? "", "GH_TOKEN")
		assert.notInclude(kept ?? "", "vcrd_0123456789")
		assert.notInclude(kept ?? "", "sk-live")
		assert.notInclude(kept ?? "", "api.example.com")
		assert.include(kept ?? "", "…")
	})

	it("still reads as a sentence once an address or a long id is cut out of it", () => {
		assert.strictEqual(
			hostWordsOf(
				"Cannot reach https://registry.example.com/packages/very/long/path from here. Add the host.",
			),
			"Cannot reach … from here. Add the host.",
		)
	})

	it("is none when nothing readable is left, and is cut at a word when it is long", () => {
		assert.isNull(hostWordsOf("   "))
		assert.isNull(hostWordsOf("vcrd_0123456789abcdef0123456789"))
		const long = hostWordsOf(`${"word ".repeat(200)}end`) ?? ""
		assert.isAtMost(long.length, HOST_WORDS_MOST)
		assert.isTrue(long.endsWith("…"))
		assert.isFalse(long.endsWith(" …"))
	})
})
