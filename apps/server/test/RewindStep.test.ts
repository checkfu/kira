import { assert, describe, it } from "@effect/vitest"
import { REWIND_KEY } from "../src/RewindRoute.ts"
import { CLOCK_TRIES, momentOf, requestOf, rewind } from "../tools/RewindStep.ts"
import type { RewindWorld } from "../tools/RewindStep.ts"

// KIR-539. The deployer's step leaves the request where only they can write, then asks the door.

/** A bucket that holds what is put, and a door that answers from a list. */
const world = (answers: ReadonlyArray<{ readonly status: number; readonly text: string }>) => {
	const bucket = new Map<string, string>()
	const said: Array<string> = []
	const order: Array<string> = []
	let asked = 0
	const stand: RewindWorld = {
		put: (key, text) => {
			bucket.set(key, text)
			order.push("put")
			return Promise.resolve()
		},
		ask: () => {
			order.push("ask")
			const answer = answers[Math.min(asked, answers.length - 1)] ?? { status: 0, text: "" }
			asked += 1
			return Promise.resolve(answer)
		},
		pause: () => {
			order.push("pause")
			return Promise.resolve()
		},
		say: (line) => void said.push(line),
	}
	return { stand, bucket, said, order, asks: () => asked }
}

describe("the deployer's rewind step", () => {
	it("names one of a bookmark or a moment, and nothing else", () => {
		assert.deepStrictEqual(requestOf({ bookmark: "mark-1" }), { ask: { bookmark: "mark-1" } })
		assert.deepStrictEqual(requestOf({ at: "1700000000000" }), { ask: { at: 1_700_000_000_000 } })
		assert.deepStrictEqual(requestOf({ at: "2026-01-02T03:04:05Z" }), {
			ask: { at: Date.parse("2026-01-02T03:04:05Z") },
		})
		for (const bad of [
			{},
			{ bookmark: "a", at: "1" },
			{ bookmark: "" },
			{ at: "soon" },
			{ bookmark: "x".repeat(501) },
		]) {
			assert.property(requestOf(bad), "problem", JSON.stringify(bad))
		}
		assert.isUndefined(momentOf("not a time"))
	})

	it("keeps the intended calendar day and requires a zone for clock times", () => {
		assert.deepStrictEqual(requestOf({ at: "2028-02-29" }), { ask: { at: Date.UTC(2028, 1, 29) } })
		assert.deepStrictEqual(requestOf({ at: "2028-02-29T00:15+01:00" }), {
			ask: { at: Date.UTC(2028, 1, 28, 23, 15) },
		})
		for (const at of [
			"-1",
			"8640000000000001",
			"02/03/2026",
			"2026-02-30T00:00:00Z",
			"2026-02-29",
			"2026-02-28T12:00",
		]) {
			assert.property(requestOf({ at }), "problem", at)
		}
	})

	it("leaves the request in the bucket before the door is asked, then asks until the clocks run", async () => {
		const one = world([
			{ status: 200, text: "Rewinding." },
			{ status: 502, text: "starting" },
			{ status: 404, text: "Nothing to rewind" },
		])
		assert.isTrue(await rewind({ bookmark: "mark-1" }, one.stand))
		assert.deepStrictEqual([...one.bucket], [[REWIND_KEY, JSON.stringify({ bookmark: "mark-1" })]])
		assert.deepStrictEqual(one.order, ["put", "ask", "pause", "ask", "pause", "ask"])
		assert.include(one.said.at(-1), "clocks are running")
	})

	it("says so, and does not go on, when the door will not rewind", async () => {
		const one = world([{ status: 400, text: "That is not a request to rewind" }])
		assert.isFalse(await rewind({ at: 5 }, one.stand))
		assert.strictEqual(one.asks(), 1)
		assert.include(one.said[0], "Not rewound (400)")
	})

	it("asks again when the workspace did not open, since one a newer version ran on rewinds as it is woken", async () => {
		const one = world([
			{ status: 500, text: "Internal Server Error" },
			{ status: 404, text: "Nothing to rewind" },
		])
		assert.isTrue(await rewind({ bookmark: "mark-1" }, one.stand))
		assert.include(one.said.at(-1), "clocks are running")
	})

	it("never treats a platform 404 as confirmation that the workspace restarted", async () => {
		const one = world([
			{ status: 500, text: "Script not found" },
			{ status: 404, text: "<!DOCTYPE html>" },
		])
		assert.isFalse(await rewind({ bookmark: "mark-1" }, one.stand))
		assert.strictEqual(one.asks(), 1 + CLOCK_TRIES)
		assert.isFalse(one.said.some((line) => line.includes("clocks are running")))
	})

	it("says it was not rewound when the workspace never opens", async () => {
		const one = world([{ status: 500, text: "Internal Server Error" }])
		assert.isFalse(await rewind({ bookmark: "mark-1" }, one.stand))
		assert.strictEqual(one.asks(), 1 + CLOCK_TRIES)
		assert.include(one.said.at(-1), "still does not open")
	})

	it("stops asking after a few tries when the workspace does not come back, and says what to do", async () => {
		const one = world([
			{ status: 200, text: "Rewinding." },
			{ status: 0, text: "no answer" },
		])
		assert.isTrue(await rewind({ bookmark: "mark-1" }, one.stand))
		assert.strictEqual(one.asks(), 1 + CLOCK_TRIES)
		assert.include(one.said.at(-1), "not confirmed")
	})
})
