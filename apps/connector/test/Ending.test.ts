import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { readFromMachine } from "@kira/wire/Machine"
import type { FromMachine, ToMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { makeBridge } from "../src/Bridge.ts"
import type { MachineSession } from "../src/Bridge.ts"
import { fakeCore } from "./fakeCore.ts"

// A session stopped or ended from Kira, over a core held in memory.

/** A bridge over the fake core and a board that keeps what it was told, with one session running. */
const setUp = Effect.gen(function* () {
	const fake = fakeCore()
	const sessions: Array<MachineSession> = [
		{ id: "s1", title: "Fix login", harness: "shell", terminal: null, state: null },
	]
	const told: Array<string> = []
	const shown: Array<string> = []
	const change = (id: string, to: Partial<MachineSession>) => {
		const at = sessions.findIndex((each) => each.id === id)
		const session = sessions[at]
		if (session !== undefined) {
			sessions[at] = { ...session, ...to }
		}
	}
	const bridge = yield* makeBridge(
		fake.core,
		{
			sessions: Effect.sync(() => [...sessions]),
			placed: (id, terminal) => Effect.sync(() => change(id, { terminal })),
			told: (id, state) =>
				Effect.sync(() => {
					told.push(state)
					change(id, { state })
				}),
			housed: () => Effect.void,
			worked: () => Effect.void,
			shown: (_, text) => Effect.sync(() => void shown.push(text)),
		},
		{ cwd: "/work", commands: { shell: ["sh"] } },
	)
	yield* bridge.reconcile
	return { ...fake, bridge, sessions, told, shown, change }
})

/** Says one thing to the bridge down its line, and waits for its answer. */
const saying = (bridge: Effect.Success<typeof setUp>["bridge"], words: ToMachine) =>
	Effect.gen(function* () {
		const toMachine = yield* Queue.unbounded<string | Uint8Array>()
		const answers = yield* Queue.unbounded<FromMachine>()
		yield* Effect.forkScoped(
			bridge.over({
				incoming: Stream.fromQueue(toMachine),
				send: (message) => {
					const read = typeof message === "string" ? readFromMachine(message) : undefined
					return read === undefined ? Effect.void : Effect.asVoid(Queue.offer(answers, read))
				},
			}),
		)
		yield* Queue.offer(toMachine, JSON.stringify(words))
		return yield* Queue.take(answers)
	}).pipe(Effect.scoped)

describe("a session its owner ends from Kira", () => {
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

describe("an agent its owner stops from Kira", () => {
	it.effect("has its stop key pressed, and Kira is told what came of it", () =>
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
