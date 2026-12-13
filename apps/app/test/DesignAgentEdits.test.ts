import { assert, describe, it } from "vitest"
import { Ask, begun, ended } from "../src/design/AgentEdits.ts"

// What was last asked of the board from the list of bots' changes: every state, and each move.

describe("an ask from the bots' changes", () => {
	it("starts from nothing out, and from a refusal, clearing it", () => {
		assert.deepStrictEqual(begun(Ask.Idle()), Ask.Busy())
		assert.deepStrictEqual(begun(Ask.Failed({ error: "It was already undone." })), Ask.Busy())
	})

	it("is dropped while one is out", () => {
		assert.strictEqual(begun(Ask.Busy()), null)
	})

	it("ends with nothing out, or refused and why", () => {
		assert.deepStrictEqual(ended(null), Ask.Idle())
		assert.deepStrictEqual(
			ended("It was already undone."),
			Ask.Failed({ error: "It was already undone." }),
		)
	})
})
