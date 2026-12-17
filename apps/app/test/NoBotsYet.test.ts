import { assert, describe, it } from "vitest"
import { noBotsHint, blockedBy } from "../src/bots/NoBotsYet.ts"

// SEEN on a stage deployed with no model key: the agent service was there, and the empty list said
// "Bots need the agent service, which this workspace has not set up", beside the page's own
// "No models yet. Add a key".
describe("what the empty list of bots says", () => {
	it("tells a connected service with no model to add a key, not that no service is set up", () => {
		const standing = blockedBy({ canMake: false, unreachable: false, keysConnected: true })
		assert.strictEqual(standing._tag, "NoModels")
		assert.include(noBotsHint(standing), "no key")
		assert.notInclude(noBotsHint(standing), "has not set up")
	})

	it("still says no service is set up where there is none, and that it did not answer where it failed", () => {
		const none = blockedBy({ canMake: false, unreachable: false, keysConnected: false })
		assert.include(noBotsHint(none), "has not set up")
		const down = blockedBy({ canMake: false, unreachable: true, keysConnected: true })
		assert.strictEqual(down._tag, "Unreachable")
		assert.include(noBotsHint(down), "did not answer")
		assert.strictEqual(
			noBotsHint(blockedBy({ canMake: true, unreachable: false, keysConnected: true })),
			"Make one, then say something to it.",
		)
	})
})
