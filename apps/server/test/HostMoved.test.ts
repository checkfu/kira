import { assert, describe, it } from "vitest"
import { askedAgainAt, makeHostMoved, NEVER_MOVED } from "../src/HostMoved.ts"

// A clock that asks the host on a timer asks at once when the host said something moved since.

describe("when a clock that asks the host is next due", () => {
	it("is at its timer where the host has said nothing, and where it said so before it asked", () => {
		const held = makeHostMoved()
		assert.strictEqual(askedAgainAt(held.moved, 1000, 30_000), 31_000)
		assert.strictEqual(askedAgainAt(NEVER_MOVED, 1000, 30_000), 31_000)
		held.said(900)
		assert.strictEqual(askedAgainAt(held.moved, 1000, 30_000), 31_000)
		assert.strictEqual(askedAgainAt(held.moved, 900, 30_000), 30_900)
	})

	it("is at the moment the host said it, once that is after it asked; and not twice for one call", () => {
		const held = makeHostMoved()
		held.said(5000)
		assert.strictEqual(askedAgainAt(held.moved, 1000, 30_000), 5000)
		// it asked at that moment or later: that call is answered
		assert.strictEqual(askedAgainAt(held.moved, 5000, 30_000), 35_000)
		assert.strictEqual(askedAgainAt(held.moved, 6000, 30_000), 36_000)
		// a call that arrives out of order never moves the moment back
		held.said(4000)
		assert.strictEqual(held.moved.at(), 5000)
	})
})
