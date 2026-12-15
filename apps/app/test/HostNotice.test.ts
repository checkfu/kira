import { AsyncResult } from "effect/reactivity"
import { assert, describe, it } from "vitest"
import { hostNotice, RUNS_UNREACHED, RUNS_WAIT } from "../src/AutomationsPage.ts"

// The word about the agent service is for flows that need it: one whose steps Kira runs itself is
// no worse for a host that is missing or down.

describe("the notice about the agent service", () => {
	const none = AsyncResult.success<ReadonlyArray<string>>([])
	const down = AsyncResult.fail("down")
	const up = AsyncResult.success<ReadonlyArray<string>>(["a model"])

	it("says a host is missing or unreached, where it is needed", () => {
		assert.strictEqual(hostNotice(none), RUNS_WAIT)
		assert.strictEqual(hostNotice(none, true), RUNS_WAIT)
		assert.strictEqual(hostNotice(down), RUNS_UNREACHED)
		assert.isNull(hostNotice(up))
	})

	it("says nothing of it for what runs in Kira itself", () => {
		assert.isNull(hostNotice(none, false))
		assert.isNull(hostNotice(down, false))
	})
})
