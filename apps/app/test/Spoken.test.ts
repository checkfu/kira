import { assert, describe, it } from "vitest"
import { spokenAnswer } from "../src/bots/Spoken.ts"
import { piecesOf } from "../src/ui/uicontext/components/Speaking.ts"

describe("an answer as it is read aloud", () => {
	it("is its words, a line for each heading, paragraph and item", () => {
		assert.strictEqual(
			spokenAnswer(
				"## The plan\n\nWe **ship** on _Friday_, from `main`.\n\n1. Build\n2. Check\n\n> Then rest",
			),
			"The plan\nWe ship on Friday, from main.\nBuild\nCheck\nThen rest",
		)
	})

	it("leaves out code blocks and tables, which only an eye can follow", () => {
		assert.strictEqual(
			spokenAnswer(
				"Run this:\n\n```sh\nbun run deploy\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nThen look.",
			),
			"Run this:\nThen look.",
		)
		assert.strictEqual(spokenAnswer("```ts\nconst a = 1\n```"), "")
	})

	it("reads a link by its words, and a bare address as a link", () => {
		assert.strictEqual(
			spokenAnswer("See [the notes](https://example.com/a?b=1) or https://example.com/x/y."),
			"See the notes or a link.",
		)
	})

	it("is said in pieces that end where a sentence does", () => {
		const sentence = "This is a sentence of some length that a person might well have written. "
		const pieces = piecesOf(sentence.repeat(6).trim())
		assert.strictEqual(pieces.join(" "), sentence.repeat(6).trim())
		assert.isTrue(pieces.every((piece) => piece.length <= 220 && piece.endsWith(".")))
		assert.deepStrictEqual(piecesOf("One.\n\nTwo."), ["One.", "Two."])
	})
})
