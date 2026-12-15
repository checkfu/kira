import { assert, describe, it } from "vitest"
import { draftAsk } from "../src/PlainWordsDraft.ts"

// What a bot is asked when it drafts an automation from a person's plain words.

describe("a draft asked in plain words", () => {
	it("names the automation, the person's words, the version to save over, and that a person turns it on", () => {
		const ask = draftAsk({
			id: "a1",
			title: "Morning summary",
			was: 2,
			words: "  Post at 9.  ",
			named: null,
		})
		assert.include(ask, `"Morning summary" (id a1)`)
		assert.include(ask, "\nPost at 9.\n")
		assert.include(ask, "was = 2")
		assert.include(ask, "Don't turn it on")
	})
})
