import { NodeServices } from "@effect/platform-node"
import { afterAll, assert, describe, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import { execFileSync } from "node:child_process"
import { connectCore, CoreError } from "../src/Core.ts"
import type { Core } from "../src/Core.ts"
import { holding, SignedOut } from "../src/Holding.ts"
import { installed, ownCore } from "./ownCore.ts"

// What ends one try and what ends them all.

const stopCore = installed ? ownCore() : () => {}
afterAll(stopCore)

const again = Schedule.spaced("10 millis")
const silent = () => Effect.void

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
							? Effect.fail({ _tag: "KiraError" as const, message: "Kira is away" })
							: Effect.fail(new SignedOut({ message: "signed out" }))
					},
					again,
					say: (line) => Effect.sync(() => void said.push(line)),
				}).pipe(Effect.flip)
				// a sign-in that is over is the program's own failure, so it ends with one
				assert.strictEqual(end._tag, "SignedOut")
				assert.deepStrictEqual(said, ["The line to Kira closed (1006).", "Kira is away"])
				// one look before the first try, and one for each
				assert.deepStrictEqual([cores, tries], [4, 3])
			}),
	)

	it.live("tries again when Kira refused a call while the line was up", () =>
		Effect.gen(function* () {
			let tries = 0
			const end = yield* holding({
				core: Effect.succeed({ lost: Effect.never }),
				start: () => {
					tries += 1
					return tries === 1
						? Effect.succeed({
								ended: Effect.fail({ _tag: "KiraError" as const, message: "Kira answered 401" }),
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

describe.skipIf(!installed)("holding the line over herdr-core itself", () => {
	it.live("gets another core when its own is stopped, though the line to Kira is well", () =>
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
