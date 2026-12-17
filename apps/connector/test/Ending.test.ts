import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { saying, setUp } from "./fakeBridge.ts"

// A session stopped or ended from kira, over a core held in memory.

describe("a session its owner ends from kira", () => {
	it.effect("has its terminal ended and removed, and is told as ended once", () =>
		Effect.gen(function* () {
			const { bridge, asked, held, told, shown, shows, change } = yield* setUp
			assert.deepStrictEqual(told, ["idle"])
			shows.set("t1", "the last of it")
			asked.length = 0
			change("s1", { ending: true })
			yield* bridge.reconcile
			assert.deepStrictEqual(told, ["idle", "ended"])
			// read as it was left before it is forgotten
			assert.strictEqual(shown.at(-1), "the last of it")
			assert.deepStrictEqual(asked, ["kill t1", "read t1", "rm t1"])
			assert.deepStrictEqual(held(), [])
			// ended, it is left alone
			yield* bridge.reconcile
			assert.strictEqual(asked.length, 3)
			assert.deepStrictEqual(told, ["idle", "ended"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect(
		"is tried again when it could not be ended, and is not said to be over until it is",
		() =>
			Effect.gen(function* () {
				const { bridge, state, told, change, held } = yield* setUp
				change("s1", { ending: true })
				state.killFails = "the machine is busy"
				yield* bridge.reconcile
				assert.deepStrictEqual(told, ["idle"])
				state.killFails = null
				yield* bridge.reconcile
				assert.deepStrictEqual(told, ["idle", "ended"])
				assert.deepStrictEqual(held(), [])
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("leaves every other terminal alone", () =>
		Effect.gen(function* () {
			const { core, bridge, change, held } = yield* setUp
			yield* core.run({ argv: ["vim"], cwd: "/home" })
			change("s1", { ending: true })
			yield* bridge.reconcile
			assert.deepStrictEqual(
				held().map((terminal) => terminal.argv),
				[["vim"]],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})

describe("an agent its owner stops from kira", () => {
	it.effect("has its stop key pressed, and kira is told what came of it", () =>
		Effect.gen(function* () {
			const { bridge, asked, state } = yield* setUp
			const stop = { _tag: "stop", ask: 7, session: "s1" } as const
			assert.deepStrictEqual(yield* saying(bridge, stop), {
				_tag: "stopped",
				ask: 7,
				outcome: "stopped",
			})
			assert.include(asked, "interrupt t1")
			state.stops = "still_working"
			assert.deepStrictEqual(yield* saying(bridge, stop), {
				_tag: "stopped",
				ask: 7,
				outcome: "still_working",
			})
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("presses nothing in a terminal that is not a session's", () =>
		Effect.gen(function* () {
			const { bridge, core, asked } = yield* setUp
			yield* core.run({ argv: ["vim"], cwd: "/home" })
			assert.deepStrictEqual(yield* saying(bridge, { _tag: "stop", ask: 8, session: "t2" }), {
				_tag: "stopped",
				ask: 8,
				outcome: "no_terminal",
			})
			assert.isFalse(asked.some((each) => each.startsWith("interrupt")))
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
