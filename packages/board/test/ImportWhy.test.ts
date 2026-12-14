import { assert, describe, it } from "vitest"
import { failedWhy, ImportState, waitingOn } from "../src/Imports.ts"

// An import's one `why` column means two things by its state: why it waits while it is on its
// way, and why it failed once it has. A screen that read it bare showed a wait as a failure's
// reason, or a failure's reason as a wait.

describe("an import's why, by its state", () => {
	const WHY = "The source is not answering."
	const WAITS = new Set<string>(["uploaded", "running"])

	it("is a wait only while the import is on its way, and a failure's reason only once it failed", () => {
		for (const state of ImportState.literals) {
			const each = { state, why: WHY }
			assert.strictEqual(waitingOn(each), WAITS.has(state) ? WHY : null, state)
			assert.strictEqual(failedWhy(each), state === "failed" ? WHY : null, state)
			// never both
			assert.isFalse(waitingOn(each) !== null && failedWhy(each) !== null, state)
		}
	})

	it("is neither when nothing was said", () => {
		for (const state of ImportState.literals) {
			assert.isNull(waitingOn({ state, why: null }))
			assert.isNull(failedWhy({ state, why: null }))
		}
	})
})
