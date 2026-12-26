import { assert, describe, it } from "vitest"
import { footerState } from "../src/CodeRun.ts"

// A turn's footer: a turn that waits on its person's yes did not stop (its card is under the
// conversation); one whose yes never came did. Seen on live: "Stopped after 7s" over an Allow card.
describe("a turn's footer", () => {
	it("says a turn that waits on a yes went on for so long, not that it stopped", () => {
		assert.strictEqual(footerState({ state: "asked" }), "done")
	})
	it("says a turn whose yes never came stopped", () => {
		assert.strictEqual(footerState({ state: "unanswered" }), "stopped")
	})
	it("says the rest as they are", () => {
		for (const state of ["running", "done", "stopped", "failed"] as const) {
			assert.strictEqual(footerState({ state }), state)
		}
	})
})
