import { Clock, Effect, Queue, Stream } from "effect"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "vitest"
import { paced } from "../src/LiveIssues.ts"

// When the screens read again after a change. Pinned as times on a test clock: a change is offered
// at each of `at` (milliseconds), and the answer is when each read was asked for.
const readsFor = (at: ReadonlyArray<number>) =>
	Effect.gen(function* () {
		const changes = yield* Queue.unbounded<number>()
		const reads: Array<number> = []
		yield* paced(Stream.fromQueue(changes)).pipe(
			Stream.runForEach(() =>
				Effect.map(Clock.currentTimeMillis, (now) => {
					reads.push(now)
				}),
			),
			Effect.forkScoped,
		)
		let now = 0
		for (const next of at) {
			yield* TestClock.adjust(next - now)
			now = next
			yield* Queue.offer(changes, next)
		}
		yield* TestClock.adjust(60_000)
		return reads
	}).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise)

describe("when the screens read again", () => {
	it("shows someone else's change within a second or so, however fast a person's own changes came", async () => {
		// five rows typed a second apart, then another person's change right after the last
		for (const other of [5300, 5600, 9000]) {
			const reads = await readsFor([1000, 2000, 3000, 4000, 5000, other])
			const after = reads.find((read) => read >= other)
			assert.isDefined(after)
			assert.isAtMost((after ?? 0) - other, 1500, `a change at ${other}`)
		}
		// and each of the person's own was read soon after it
		const own = await readsFor([1000, 2000, 3000, 4000, 5000])
		assert.deepStrictEqual(own, [1400, 2400, 3400, 4400, 5400])
	})

	it("reads further and further apart while changes keep coming, and never more than ten seconds apart", async () => {
		// an import: a change every 100ms for 40 seconds
		const reads = await readsFor(Array.from({ length: 400 }, (_, index) => index * 100))
		const during = reads.filter((read) => read <= 40_000)
		assert.isAtMost(during.length, 8)
		const gaps = reads.slice(1).map((read, index) => read - (reads[index] ?? 0))
		assert.isAtMost(Math.max(...gaps), 10_000)
		assert.isAbove(gaps[2] ?? 0, gaps[0] ?? 0)
	})

	it("is right a second or so after a burst, and stays so for whoever works on", async () => {
		// SEEN: after a bot's burst, an issue filed every ten seconds showed four to eight seconds late,
		// each of them: it fell in the wait the one before had begun
		const burst = Array.from({ length: 200 }, (_, index) => index * 100)
		const after = [23_000, 31_000, 40_000, 49_500, 58_000, 61_000]
		const reads = await readsFor([...burst, ...after])
		for (const change of [burst.at(-1) ?? 0, ...after]) {
			const read = reads.find((at) => at >= change)
			assert.isAtMost((read ?? Infinity) - change, 1500, `a change at ${change}`)
		}
		// one read for each, and none for a change that was read already
		assert.lengthOf(
			reads.filter((read) => read >= 23_000),
			after.length,
		)
	})

	it("comes back to a second once the changes stop for as long as the wait had grown", async () => {
		const reads = await readsFor([
			...Array.from({ length: 200 }, (_, index) => index * 100),
			// quiet for well over ten seconds, then one change
			60_000,
		])
		const after = reads.find((read) => read >= 60_000)
		assert.isAtMost((after ?? Infinity) - 60_000, 1000)
	})
})
