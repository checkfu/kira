import { assert, describe, it } from "vitest"
import { waitParts, waitSeconds, waitWords } from "../src/AutomationWait.ts"

// A wait is said as a number and a unit and kept as seconds.

describe("how long a wait waits", () => {
	it("reads seconds as the largest unit that fits, or the one its person chose", () => {
		assert.deepStrictEqual(waitParts("60", undefined), { amount: "1", unit: "minutes" })
		assert.deepStrictEqual(waitParts("7200", undefined), { amount: "2", unit: "hours" })
		assert.deepStrictEqual(waitParts("172800", undefined), { amount: "2", unit: "days" })
		assert.deepStrictEqual(waitParts("90", undefined), { amount: "90", unit: "seconds" })
		assert.deepStrictEqual(waitParts("3600", "minutes"), { amount: "60", unit: "minutes" })
		// a unit chosen that does not divide it gives way to one that does
		assert.deepStrictEqual(waitParts("90", "hours"), { amount: "90", unit: "seconds" })
		assert.deepStrictEqual(waitParts("soon", undefined), { amount: "soon", unit: "seconds" })
	})

	it("is said in words, one of a unit as one", () => {
		assert.strictEqual(waitWords("60"), "1 minute")
		assert.strictEqual(waitWords("300"), "5 minutes")
		assert.strictEqual(waitWords("90"), "90 seconds")
		assert.strictEqual(waitWords("3600", "minutes"), "60 minutes")
	})

	it("writes a number of a unit as seconds, and leaves what isn't a number as typed", () => {
		assert.strictEqual(waitSeconds("2", "hours"), "7200")
		assert.strictEqual(waitSeconds("1.5", "hours"), "5400")
		assert.strictEqual(waitSeconds("3", "days"), "259200")
		assert.strictEqual(waitSeconds("", "minutes"), "")
		assert.strictEqual(waitSeconds("soon", "minutes"), "soon")
	})
})
