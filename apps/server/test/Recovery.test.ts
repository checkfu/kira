import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "@effect/vitest"
import { keepBookmark } from "../src/Recovery.ts"

// KIR-539. Where a workspace's database stood before an upgrade, noted in its bucket.

/** A bucket that keeps what is put in it, and an object that stands at `mark`. */
const store = (current: () => Promise<string>) => {
	const kept = new Map<string, string>()
	return {
		kept,
		current,
		put: (key: string, text: string) => Effect.sync(() => void kept.set(key, text)),
	}
}

describe("a bookmark before an upgrade", () => {
	it.effect("is noted only when there are steps to run on a workspace that holds something", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			let asked = 0
			const kept = store(() => {
				asked += 1
				return Promise.resolve("mark-1")
			})
			yield* keepBookmark({ from: 0, to: 150 }, kept)
			yield* keepBookmark({ from: 150, to: 150 }, kept)
			assert.deepStrictEqual([asked, [...kept.kept]], [0, []])
			yield* keepBookmark({ from: 149, to: 150 }, kept)
			assert.deepStrictEqual([...kept.kept], [["bookmarks/1000-before-step-149.txt", "mark-1"]])
		}),
	)

	it.effect("never stops an upgrade: not where there are none, nor when the platform is slow", () =>
		Effect.gen(function* () {
			const none = store(() => Promise.reject(new Error("not supported here")))
			yield* keepBookmark({ from: 1, to: 2 }, none)
			assert.deepStrictEqual([...none.kept], [])

			const slow = store(() => Promise.withResolvers<string>().promise)
			const upgrade = yield* Effect.forkChild(keepBookmark({ from: 1, to: 2 }, slow))
			yield* TestClock.adjust("6 seconds")
			yield* Fiber.join(upgrade)
			assert.deepStrictEqual([...slow.kept], [])
		}),
	)
})
