import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { makeDelivering, makeTyped } from "../src/Delivering.ts"
import { saying, setUp } from "./fakeBridge.ts"

// One message kira has for an agent now: typed or refused, and never held on the machine.

const delivering = Effect.gen(function* () {
	const made = yield* setUp
	const once = makeTyped()
	const find = () => Effect.map(made.core.list, (terminals) => terminals[0])
	const make = () => makeDelivering(made.core, find, made.kept.keep, once)
	const typed = () => made.asked.filter((each) => each.startsWith("send"))
	return { ...made, make, deliver: make(), typed }
})

describe("a message delivered to an agent on this machine", () => {
	it.effect("goes into its work when it steers, and is sent when it rests", () =>
		Effect.gen(function* () {
			const { bridge, says, typed } = yield* delivering
			const steer = (text: string) =>
				saying(bridge, { _tag: "say", ask: 3, session: "s1", text, mode: "steer" })
			says("t1", { state: "working" })
			assert.deepStrictEqual(yield* steer("the other file"), {
				_tag: "said",
				ask: 3,
				outcome: "steered",
			})
			says("t1", { state: "idle" })
			assert.deepStrictEqual(yield* steer("and this"), { _tag: "said", ask: 3, outcome: "sent" })
			assert.deepStrictEqual(typed(), ["send t1: the other file", "send t1: and this"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("that waits for rest is turned away while it works, and not held", () =>
		Effect.gen(function* () {
			const { deliver, state, says, typed, kept } = yield* delivering
			const rest = {
				text: "next",
				mode: "rest",
				pictures: [{ kind: "png", data: "aGk=" }],
			} as const
			says("t1", { state: "working" })
			assert.strictEqual(yield* deliver("s1", rest), "busy")
			assert.strictEqual(kept.of.size, 0)
			says("t1", { state: "idle" })
			// it went to work after it was looked at
			state.sendFails = "status_mismatch"
			assert.strictEqual(yield* deliver("s1", rest), "busy")
			state.sendFails = null
			assert.strictEqual(yield* deliver("s1", rest), "sent")
			assert.isTrue(typed().every((each) => each.startsWith("send t1 if idle: next")))
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is never the answer to what it asks", () =>
		Effect.gen(function* () {
			const { deliver, state, says, typed } = yield* delivering
			says("t1", { state: "blocked", kind: "permission" })
			for (const mode of ["steer", "rest"] as const) {
				assert.strictEqual(yield* deliver("s1", { text: "yes", mode }), "asks")
			}
			assert.deepStrictEqual(typed(), [])
			// it asked after it was looked at: the core refuses it
			says("t1", { state: "working" })
			state.sendFails = "blocked"
			assert.strictEqual(yield* deliver("s1", { text: "yes", mode: "steer" }), "asks")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is typed once under its name, also over a new line to kira", () =>
		Effect.gen(function* () {
			const { deliver, make, says, typed } = yield* delivering
			const one = { id: "msg_1", text: "one", mode: "rest" } as const
			says("t1", { state: "working" })
			// turned away, so nothing was typed: the same name may try again
			assert.strictEqual(yield* deliver("s1", one), "busy")
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", one), "sent")
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", one), "sent")
			assert.strictEqual(yield* make()("s1", one), "sent")
			assert.strictEqual(typed().length, 1)
			assert.strictEqual(yield* deliver("s1", { ...one, id: "msg_2" }), "sent")
			assert.strictEqual(typed().length, 2)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("goes by itself only to the agent it was written for", () =>
		Effect.gen(function* () {
			const { bridge, deliver, says, replaced, restarts, typed, core, details } = yield* delivering
			const waited = { text: "next", mode: "rest", byItself: true } as const
			says("t1", { state: "idle" })
			yield* bridge.reconcile
			assert.strictEqual(yield* deliver("s1", waited), "sent")
			assert.deepStrictEqual(restarts, [])
			// the machine started again: the same terminal, and the agent in it taken up again
			replaced("t1")
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", waited), "no_terminal")
			yield* bridge.reconcile
			yield* bridge.reconcile
			assert.deepStrictEqual(restarts, ["s1"])
			// its person sends it, or writes another now that this one is known
			assert.strictEqual(yield* deliver("s1", { text: "next", mode: "rest" }), "sent")
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", waited), "sent")
			assert.strictEqual(typed().length, 3)
			// only a shell came back: nothing is typed there, by anyone, also once it is known
			replaced("t1")
			assert.strictEqual(yield* deliver("s1", { text: "rm it", mode: "steer" }), "no_terminal")
			yield* bridge.reconcile
			assert.strictEqual(yield* deliver("s1", { text: "rm it", mode: "steer" }), "no_terminal")
			assert.strictEqual(details.at(-1)?.kind, "unknown")
			assert.strictEqual(typed().length, 3)
			// one from before its program was written down: nobody can say
			yield* core.label("t1", { "kira.program": "" })
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", waited), "no_terminal")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("that was cut off while it went in is not typed again by itself", () =>
		Effect.gen(function* () {
			const { deliver, state, says, typed } = yield* delivering
			const one = { id: "msg_1", text: "one", mode: "steer" } as const
			const gate = yield* Deferred.make<void>()
			state.typing = Deferred.await(gate)
			const first = yield* Effect.forkChild(deliver("s1", one))
			yield* Effect.yieldNow
			// asked again while it goes in: nobody knows yet
			assert.strictEqual(yield* deliver("s1", one), "failed")
			yield* Fiber.interrupt(first)
			state.typing = Effect.void
			says("t1", { state: "idle" })
			assert.strictEqual(yield* deliver("s1", one), "failed")
			assert.strictEqual(typed().length, 1)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
