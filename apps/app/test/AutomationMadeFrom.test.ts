import { assert, describe, it } from "vitest"
import { madeFromWords } from "../src/AutomationPageWording.ts"

// KIR-1092: what a run was had from is read from its value, each case, never from its trigger key
describe("the run one was made from", () => {
	it("says a retry, a run again, and nothing for a run of its own", () => {
		assert.strictEqual(madeFromWords({ _tag: "Retry", of: "a1.3" }), "Retry of #3 · ")
		assert.strictEqual(madeFromWords({ _tag: "Again", of: "a1.12" }), "#12 again · ")
		assert.strictEqual(madeFromWords(null), "")
	})
})
