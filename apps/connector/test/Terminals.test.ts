import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { CHECKS_PROGRAM, readFromMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { makeBridge } from "../src/Bridge.ts"
import { SESSION_LABEL } from "../src/Starting.ts"
import { saying, setUp } from "./fakeBridge.ts"

// How the bridge uses the terminals of herdr-core, over a core held in memory.

const open = { _tag: "open", view: 1, terminal: "t1", steer: true, cols: 93, rows: 31 } as const
const waiting = { title: "Another", harness: "shell", terminal: null, state: null } as const
const sizes = (held: ReadonlyArray<{ readonly cols?: number; readonly rows?: number }>) =>
	held.map(({ cols, rows }) => [cols, rows])

describe("a page that opens a terminal", () => {
	it.effect("is given what went by above the screen, whether it steers or watches", () =>
		Effect.gen(function* () {
			const { bridge, asked } = yield* setUp
			yield* saying(bridge, open)
			yield* saying(bridge, { ...open, steer: false })
			assert.deepStrictEqual(
				asked.filter((each) => each.startsWith("attach")),
				["attach t1 93x31 history 1000", "attach t1 93x31 history 1000 observe"],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})

describe("the size a terminal starts at", () => {
	it.effect("is a page's, and the last one that steered once there was one", () =>
		Effect.gen(function* () {
			const { bridge, sessions, held } = yield* setUp
			assert.deepStrictEqual(sizes(held()), [[120, 36]])
			yield* saying(bridge, open)
			// one that only watches says nothing of how large the owner's pages are
			yield* saying(bridge, { ...open, steer: false, cols: 40, rows: 12 })
			sessions.push({ ...waiting, id: "s2" })
			yield* bridge.reconcile
			assert.deepStrictEqual(sizes(held()).at(-1), [93, 31])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("follows a page that is made larger", () =>
		Effect.gen(function* () {
			const { bridge, core, sessions, held } = yield* setUp
			// a terminal that goes on showing, so its view stays open
			const attach: typeof core.attach = (...asked) =>
				Effect.map(core.attach(...asked), (attached) => ({ ...attached, output: Stream.never }))
			const toMachine = yield* Queue.unbounded<string | Uint8Array>()
			const answers = yield* Queue.unbounded<string>()
			const showing = yield* makeBridge(
				{ ...core, attach },
				{
					sessions: Effect.sync(() => [...sessions]),
					placed: () => Effect.void,
					told: () => Effect.void,
					housed: () => Effect.void,
					extra: () => Effect.void,
					carried: () => Effect.succeed(true),
					ran: () => Effect.void,
					setup: () => Effect.void,
					worked: () => Effect.void,
					shown: () => Effect.void,
				},
				{ cwd: "/work", commands: { shell: ["sh"] } },
			)
			yield* bridge.reconcile
			yield* Effect.forkScoped(
				showing.over({
					incoming: Stream.fromQueue(toMachine),
					send: (message) =>
						typeof message === "string"
							? Effect.asVoid(Queue.offer(answers, message))
							: Effect.void,
				}),
			)
			// the first thing on its line, before kira says anything: without it kira hands it no words
			assert.deepStrictEqual(readFromMachine(yield* Queue.take(answers)), {
				_tag: "hello",
				can: [CHECKS_PROGRAM],
			})
			yield* Queue.offer(toMachine, JSON.stringify(open))
			assert.strictEqual(readFromMachine(yield* Queue.take(answers))?._tag, "sized")
			yield* Queue.offer(
				toMachine,
				JSON.stringify({ _tag: "resize", view: 1, cols: 150, rows: 50 }),
			)
			yield* Effect.yieldNow
			sessions.push({ ...waiting, id: "s2" })
			yield* showing.reconcile
			assert.deepStrictEqual(sizes(held()).at(-1), [150, 50])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})

describe("what is kept of a terminal", () => {
	it.effect("says so when only the screen could be read while its agent worked", () =>
		Effect.gen(function* () {
			const { bridge, state, shows, shown } = yield* setUp
			state.reads = { complete: false, why: "working" }
			shows.set("t1", "half way")
			yield* bridge.reconcile
			assert.strictEqual(
				shown.at(-1),
				"[Only the screen: the lines above it cannot be read while its agent works.]\nhalf way",
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})

describe("a terminal whose program has ended", () => {
	it.effect("is removed once kira has what it showed at the last", () =>
		Effect.gen(function* () {
			const { bridge, ends, shows, shown, told, held } = yield* setUp
			shows.set("t1", "goodbye")
			ends("t1", "exited")
			yield* bridge.reconcile
			assert.strictEqual(shown.at(-1), "goodbye")
			assert.strictEqual(told.at(-1), "ended")
			assert.deepStrictEqual(held(), [])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("stays until kira could be reached, and for good when kira will not take it", () =>
		Effect.gen(function* () {
			const { bridge, ends, shows, shown, held, kira } = yield* setUp
			shows.set("t1", "goodbye")
			ends("t1", "exited")
			kira.refuses = 503
			yield* bridge.reconcile
			assert.strictEqual(held().length, 1)
			kira.refuses = 400
			yield* bridge.reconcile
			kira.refuses = null
			yield* bridge.reconcile
			assert.strictEqual(held().length, 1)
			assert.notInclude(shown, "goodbye")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is removed though it ended while the connector was not running", () =>
		Effect.gen(function* () {
			const { bridge, ends, change, held } = yield* setUp
			change("s1", { state: "ended" })
			ends("t1", "exited")
			yield* bridge.reconcile
			assert.deepStrictEqual(held(), [])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is left alone when the core may bring it back, and is read once", () =>
		Effect.gen(function* () {
			const { bridge, ends, held, asked } = yield* setUp
			ends("t1", "holder_lost")
			asked.length = 0
			yield* bridge.reconcile
			yield* bridge.reconcile
			assert.strictEqual(held().length, 1)
			assert.deepStrictEqual(asked, ["read t1"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is neither read nor removed when it is not a session of this kira", () =>
		Effect.gen(function* () {
			const { bridge, core, change, held, ends, asked } = yield* setUp
			yield* core.run({ argv: ["sh"], cwd: "/", labels: { [SESSION_LABEL]: "elsewhere" } })
			// the board says a session was in t3, which here is a terminal of the person's own
			yield* core.run({ argv: ["vim"], cwd: "/home" })
			ends("t1", "exited")
			ends("t2", "exited")
			ends("t3", "exited")
			change("s1", { terminal: "t3" })
			asked.length = 0
			yield* bridge.reconcile
			assert.deepStrictEqual(asked, ["read t1", "rm t1"])
			assert.deepStrictEqual(
				held().map((terminal) => terminal.address),
				["t2", "t3"],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
