import { NodeServices } from "@effect/platform-node"
import { afterAll, assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as TestClock from "effect/testing/TestClock"
import { execFileSync } from "node:child_process"
import { connectCore, CoreError } from "../src/Core.ts"
import type { Core } from "../src/Core.ts"
import { holding, REDIAL, refusedFirst, SignedOut } from "../src/Holding.ts"
import { installed, ownCore } from "./ownCore.ts"

// What ends one try and what ends them all.

const stopCore = installed ? ownCore() : () => {}
afterAll(stopCore)

const again = Schedule.spaced("10 millis")
const silent = () => Effect.void

describe("what kira's first answer to a try says of it", () => {
	const said = (status: number | undefined) => ({
		_tag: "KiraError" as const,
		message: "kira answered 403: Sign in to kira once to claim this workspace, then connect again.",
		...(status === undefined ? {} : { status }),
	})

	it("ends all tries for a sign-in that is over, and only for that", () => {
		assert.instanceOf(refusedFirst(said(401), "Signed out"), SignedOut)
		assert.strictEqual(refusedFirst(said(401), "Signed out")?.message, "Signed out")
	})

	it("says why a try was refused for a reason that may pass, and tries again, like a workspace not yet claimed", () => {
		const refused = refusedFirst(said(403), "Signed out")
		assert.notStrictEqual(refused?._tag, "SignedOut")
		assert.include(refused?.message ?? "", "claim this workspace")
	})

	it("lets the try go on for an answer that was not heard or says nothing of it", () => {
		assert.isUndefined(refusedFirst(said(undefined), "Signed out"))
		assert.isUndefined(refusedFirst(said(500), "Signed out"))
	})
})

describe("holding the line", () => {
	it.live(
		"tries again after a line that closed and a failure that may pass, each from the start",
		() =>
			Effect.gen(function* () {
				const said: Array<string> = []
				let cores = 0
				let tries = 0
				const end = yield* holding({
					core: Effect.sync(() => {
						cores += 1
						return { lost: Effect.never }
					}),
					start: () => {
						tries += 1
						if (tries === 1) {
							return Effect.succeed({ ended: Effect.succeed({ code: 1006, reason: "" }) })
						}
						return tries === 2
							? Effect.fail({ _tag: "KiraError" as const, message: "kira is away" })
							: Effect.fail(new SignedOut({ message: "signed out" }))
					},
					again,
					say: (line) => Effect.sync(() => void said.push(line)),
				}).pipe(Effect.flip)
				// a sign-in that is over is the program's own failure, so it ends with one
				assert.strictEqual(end._tag, "SignedOut")
				assert.deepStrictEqual(said, ["The line to kira closed (1006).", "kira is away"])
				// one look before the first try, and one for each
				assert.deepStrictEqual([cores, tries], [4, 3])
			}),
	)

	it.live("tries again when kira refused a call while the line was up", () =>
		Effect.gen(function* () {
			let tries = 0
			const end = yield* holding({
				core: Effect.succeed({ lost: Effect.never }),
				start: () => {
					tries += 1
					return tries === 1
						? Effect.succeed({
								ended: Effect.fail({ _tag: "KiraError" as const, message: "kira answered 401" }),
							})
						: Effect.fail(new SignedOut({ message: "signed out" }))
				},
				again,
				say: silent,
			}).pipe(Effect.flip)
			assert.deepStrictEqual([end._tag, tries], ["SignedOut", 2])
		}),
	)

	it.live("ends at once where herdr-core is not on this machine", () =>
		Effect.gen(function* () {
			const end = yield* holding({
				core: Effect.fail(new CoreError({ kind: "lost", message: "is it installed?" })),
				start: () => Effect.die("dialed with no core"),
				again,
				say: silent,
			}).pipe(Effect.flip)
			assert.strictEqual(end.message, "is it installed?")
		}),
	)
})

describe("when a line is dialed again", () => {
	/** When each try was made, in seconds, where a line holds for `up` before it goes. */
	const triesOver = (up: Duration.Input, time: Duration.Input) =>
		Effect.gen(function* () {
			const tries: Array<number> = []
			const held = yield* Effect.forkChild(
				holding({
					core: Effect.succeed({ lost: Effect.never }),
					start: () =>
						Effect.map(Clock.currentTimeMillis, (at) => {
							tries.push(at / 1000)
							return { ended: Effect.as(Effect.sleep(up), { code: 1006, reason: "" }) }
						}),
					again: REDIAL,
					say: silent,
				}),
			)
			yield* TestClock.adjust(time)
			yield* Fiber.interrupt(held)
			return tries.slice(1).map((at, index) => at - (tries[index] ?? 0))
		})

	it.effect("waits longer after each try that fails, up to a minute, and never by the beat", () =>
		Effect.gen(function* () {
			const waits = yield* triesOver(0, "20 minutes")
			for (const [index, wait] of waits.entries()) {
				const base = Math.min(2 ** index, 60)
				assert.isAtLeast(wait, base * 0.79)
				assert.isAtMost(wait, base * 1.21)
			}
			assert.isAbove(waits.length, 20)
			assert.isAbove(new Set(waits.slice(8)).size, 1)
		}),
	)

	it.effect("starts from the shortest wait again after a line that held", () =>
		Effect.gen(function* () {
			const waits = yield* triesOver("10 minutes", "2 hours")
			assert.isAbove(waits.length, 8)
			assert.isTrue(waits.every((wait) => wait < 603))
		}),
	)
})

describe.skipIf(!installed)("holding the line over herdr-core itself", () => {
	it.live("gets another core when its own is stopped, though the line to kira is well", () =>
		Effect.gen(function* () {
			const started = yield* Queue.unbounded<Core>()
			const closed = yield* Deferred.make<never>()
			const held = yield* Effect.forkScoped(
				holding({
					core: connectCore(),
					start: (core) => Effect.as(Queue.offer(started, core), { ended: Deferred.await(closed) }),
					again,
					say: silent,
				}),
			)
			const first = yield* Queue.take(started)
			yield* first.list
			execFileSync("herdr-core", ["server", "stop"], { stdio: "ignore" })
			const second = yield* Queue.take(started).pipe(Effect.timeout("20 seconds"))
			assert.isArray(yield* second.list)
			assert.strictEqual((yield* Effect.flip(first.list)).kind, "lost")
			yield* Fiber.interrupt(held)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
