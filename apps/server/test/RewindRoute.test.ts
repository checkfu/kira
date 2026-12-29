import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { makeRewindRoute, REWIND_KEY } from "../src/RewindRoute.ts"
import type { RewindBucket, Rewinding } from "../src/RewindRoute.ts"

// KIR-539. Taking the database back is asked for through the bucket, once, and can be undone.

const NOW = 100 * 24 * 60 * 60 * 1000
const NOTE = `bookmarks/${NOW}-before-rewind.txt`

/** A bucket holding what it is given, a database that says what was asked of it, and the route. */
const made = (
	left: string | null,
	over: {
		readonly bucket?: Partial<RewindBucket<string, never>>
		readonly database?: Partial<Rewinding>
	} = {},
) => {
	const held = new Map(left === null ? [] : [[REWIND_KEY, left]])
	const did: Array<string> = []
	const route = makeRewindRoute<string, never>(
		{
			get: (key) =>
				Effect.sync(() => {
					const text = held.get(key)
					return text === undefined ? null : { text: () => Effect.succeed(text) }
				}),
			put: (key, text) => Effect.sync(() => void held.set(key, text)),
			delete: (key) => Effect.sync(() => void held.delete(key)),
			...over.bucket,
		},
		{
			current: () => Promise.resolve("stands"),
			at: (time) => Promise.resolve(`mark-of-${time}`),
			next: (bookmark) => {
				did.push(`to ${bookmark}`)
				return Promise.resolve("undoes")
			},
			restart: Effect.sync(() => void did.push("restart")),
			...over.database,
		},
		Effect.sync(() => void did.push("wake")),
	)
	const status = Effect.gen(function* () {
		yield* TestClock.setTime(NOW)
		return (yield* route).status
	})
	return { held, did, status, route }
}

describe("rewinding the workspace", () => {
	it.effect("records a rehearsal checkpoint without changing the database or restarting", () =>
		Effect.gen(function* () {
			const one = made(JSON.stringify("checkpoint"))
			assert.strictEqual(yield* one.status, 200)
			assert.deepStrictEqual([...one.held], [[`bookmarks/${NOW}-checkpoint.txt`, "stands"]])
			assert.deepStrictEqual(one.did, [])
			assert.strictEqual(yield* one.status, 404)
		}),
	)

	it.effect("does what is left in the bucket, once, and notes how to undo it", () =>
		Effect.gen(function* () {
			const one = made(JSON.stringify({ bookmark: "mark-1" }))
			assert.strictEqual(yield* one.status, 200)
			assert.deepStrictEqual(one.did, ["to mark-1", "restart"])
			assert.deepStrictEqual([...one.held], [[NOTE, "undoes"]])
			// asked again, it only starts the clocks
			assert.strictEqual(yield* one.status, 404)
			assert.deepStrictEqual(one.did, ["to mark-1", "restart", "wake"])

			const then = made(JSON.stringify({ at: NOW - 60_000 }))
			assert.strictEqual(yield* then.status, 200)
			assert.deepStrictEqual(then.did, [`to mark-of-${NOW - 60_000}`, "restart"])
		}),
	)

	it.effect("does nothing when nothing is left, or what is left is no request", () =>
		Effect.gen(function* () {
			for (const [left, status] of [
				[null, 404],
				["{}", 400],
				["not json", 400],
				[JSON.stringify({ bookmark: "" }), 400],
				[JSON.stringify({ at: NOW + 1 }), 400],
				[JSON.stringify({ at: NOW - 31 * 24 * 60 * 60 * 1000 }), 400],
			] as const) {
				const one = made(left)
				assert.strictEqual(yield* one.status, status, String(left))
				assert.deepStrictEqual(
					one.did.filter((each) => each !== "wake"),
					[],
				)
			}
		}),
	)

	it.effect(
		"is done once when two calls come at the same moment, the second told it is under way",
		() =>
			Effect.gen(function* () {
				// the bucket answers after a turn, as a real one does: the second call gets in before the first has deleted
				const one = made(JSON.stringify({ bookmark: "mark-1" }), {
					bucket: {
						get: (key) =>
							Effect.yieldNow.pipe(
								Effect.as(
									key === REWIND_KEY
										? { text: () => Effect.succeed(JSON.stringify({ bookmark: "mark-1" })) }
										: null,
								),
							),
					},
				})
				yield* TestClock.setTime(NOW)
				const answers = yield* Effect.all([one.route, one.route], { concurrency: "unbounded" })
				assert.deepStrictEqual(
					answers.map((each) => each.status).toSorted((a, b) => a - b),
					[200, 409],
				)
				assert.deepStrictEqual(one.did, ["to mark-1", "restart"])
			}),
	)

	it.effect(
		"notes where the database stood before the way back is set, and sets it before it restarts",
		() =>
			Effect.gen(function* () {
				const order: Array<string> = []
				const one = made(JSON.stringify({ bookmark: "mark-1" }), {
					bucket: {
						put: (key, text) => Effect.sync(() => void order.push(`note ${text}`)),
					},
					database: {
						current: () => {
							order.push("read")
							return Promise.resolve("stands")
						},
						next: (bookmark) => {
							order.push(`set ${bookmark}`)
							return Promise.resolve("undoes")
						},
						restart: Effect.sync(() => void order.push("restart")),
					},
				})
				assert.strictEqual(yield* one.status, 200)
				assert.deepStrictEqual(order, [
					"read",
					"note stands",
					"set mark-1",
					"note undoes",
					"restart",
				])
			}),
	)

	it.effect(
		"still restarts at the bookmark when the bookmark that undoes it can't be noted, and says where it is",
		() =>
			Effect.gen(function* () {
				let puts = 0
				const one = made(JSON.stringify({ bookmark: "mark-1" }), {
					bucket: {
						put: () => (++puts === 1 ? Effect.void : Effect.fail("the bucket is gone")),
					},
				})
				assert.strictEqual(yield* one.status, 200)
				assert.deepStrictEqual(one.did, ["to mark-1", "restart"])
			}),
	)

	it.effect(
		"does not go back when the request can't be deleted, or the way back can't be noted",
		() =>
			Effect.gen(function* () {
				const ask = JSON.stringify({ bookmark: "mark-1" })
				for (const over of [
					{ bucket: { delete: () => Effect.fail("no") } },
					{ bucket: { put: () => Effect.fail("no") } },
					{ database: { current: () => Promise.reject(new Error("not supported here")) } },
					{ database: { next: () => Promise.reject(new Error("no such bookmark")) } },
				]) {
					const one = made(ask, over)
					assert.strictEqual(yield* one.status, 502)
					assert.notInclude(one.did, "restart")
				}
			}),
	)
})
