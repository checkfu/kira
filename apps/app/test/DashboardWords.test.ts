import { assert, describe, it } from "vitest"
import { wordFor } from "../src/dashboard/Figure.ts"

// A chart split by who made a change names each kind of actor. A change through an AI app a person
// connected has the same kind as a bot's: calling it a bot's showed a Bots line where there were none.

describe("a chart's words for a kind of actor", () => {
	it("names an agent for an AI app and a bot alike, never as a bot alone", () => {
		assert.deepStrictEqual(["person", "agent", "system"].map(wordFor), [
			"People",
			"AI apps and bots",
			"kira",
		])
	})
})
