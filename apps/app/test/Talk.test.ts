import { assert, describe, it } from "vitest"
import { saidOver, sentencesOf } from "../src/bots/Talk.ts"

describe("an answer said as it is written", () => {
	it("holds its last sentence back until another begins, and says it once it is whole", () => {
		assert.deepStrictEqual(sentencesOf("It is Friday. The bu", false), ["It is Friday."])
		assert.deepStrictEqual(sentencesOf("It is Friday.", false), [])
		assert.deepStrictEqual(sentencesOf("It is Friday.", true), ["It is Friday."])
		assert.deepStrictEqual(sentencesOf("First.\n\nThen", false), ["First."])
		assert.deepStrictEqual(sentencesOf("", true), [])
	})

	it("says nothing that a mark still open may change", () => {
		assert.deepStrictEqual(sentencesOf("Done. It is **very good. Rea", false), ["Done."])
		assert.deepStrictEqual(sentencesOf("Done. It is **very good.** Really.", true), [
			"Done.",
			"It is very good.",
			"Really.",
		])
		assert.deepStrictEqual(sentencesOf("Run this:\n\n```sh\nrm one. rm two. rm", false), [])
	})
})

describe("what is said over a bot that speaks", () => {
	const saying = "The first one is about the bakery. It opens on Friday."

	it("is not the bot's own voice, in part or misheard by a word", () => {
		assert.strictEqual(saidOver("the first one is about", saying), "")
		assert.strictEqual(saidOver("the first won is about the bakery", saying), "")
		assert.strictEqual(saidOver("", saying), "")
	})

	it("is the person's words, from where they begin", () => {
		assert.strictEqual(saidOver("stop", saying), "stop")
		assert.strictEqual(saidOver("the first one is wait stop there", saying), "wait stop there")
		assert.strictEqual(
			saidOver("no, what about the first one", saying),
			"no, what about the first one",
		)
	})
})
