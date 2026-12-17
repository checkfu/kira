import { assert, describe, it } from "vitest"
import { saidWithPath } from "../src/SaidWithPath.ts"

// SEEN on a fresh stage: an approved coding session answered with a path nobody can press.
describe("what an answered approval says", () => {
	it("splits the path of what it made off its words", () => {
		assert.deepStrictEqual(
			saidWithPath(
				`Started "Hello and list files" on kira's host: /code/code_for_approval_01ma2n60`,
			),
			{
				words: `Started "Hello and list files" on kira's host:`,
				path: "/code/code_for_approval_01ma2n60",
			},
		)
		assert.deepStrictEqual(saidWithPath("Filed it: /issue/KIR-12"), {
			words: "Filed it:",
			path: "/issue/KIR-12",
		})
	})

	it("leaves what ends in no path as it was said", () => {
		assert.deepStrictEqual(saidWithPath("Denied."), { words: "Denied.", path: null })
		assert.deepStrictEqual(saidWithPath("See /elsewhere/x for more words after."), {
			words: "See /elsewhere/x for more words after.",
			path: null,
		})
	})
})
