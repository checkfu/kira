import { assert, describe, it } from "vitest"
import { BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../src/Asked.ts"
import type { AskedSaid } from "../src/Asked.ts"

// What a screen last asked of the board: every state, and what each helper makes of it.

const FAILED = { _tag: "Failed", text: "No." } as const
const SAID = { _tag: "Said", text: "Queued run 4." } as const

/** Each state: whether it holds the screen, the failure it shows, and what turning away leaves. */
const STATES: Record<
	AskedSaid["_tag"],
	readonly [state: AskedSaid, busy: boolean, failure: string | null, turnedAway: AskedSaid]
> = {
	Idle: [IDLE, false, null, IDLE],
	Busy: [BUSY, true, null, BUSY],
	Failed: [FAILED, false, "No.", IDLE],
	Said: [SAID, false, null, SAID],
}

describe("what a screen last asked of the board", () => {
	it("is one state at a time: on its way has no failure, and a failure is of an ask that is over", () => {
		for (const [state, busy, failure, turnedAway] of Object.values(STATES)) {
			assert.strictEqual(isBusy(state), busy, state._tag)
			assert.strictEqual(failureOf(state), failure, state._tag)
			// turning to something else takes down a failure and nothing else
			assert.deepStrictEqual(withoutFailure(state), turnedAway, state._tag)
		}
	})

	it("an ask that says nothing when it works ends idle, or failed with why", () => {
		assert.deepStrictEqual(ended(null), IDLE)
		assert.deepStrictEqual(ended("No."), FAILED)
	})
})
