import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import type { ExtraTerminal } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { SESSION_LABEL } from "../src/Starting.ts"
import { EXTRA_LABEL } from "../src/Extras.ts"
import { saying, setUp } from "./fakeBridge.ts"

// The terminals a session has besides its agent's, over a core held in memory.

const SHELL: ExtraTerminal = { id: "x1", tool: null, terminal: null, state: null, closing: false }
const AGENT: ExtraTerminal = { ...SHELL, id: "x2", tool: "codex" }

const setUpWithLive = Effect.map(setUp, (made) => ({
	...made,
	live: () => made.held().filter((each) => each.state === "live"),
}))

/** A session with these terminals asked for besides its agent's, after one reading. */
const having = (...terminals: ReadonlyArray<ExtraTerminal>) =>
	Effect.gen(function* () {
		const made = yield* setUpWithLive
		made.change("s1", { terminals })
		yield* made.bridge.reconcile
		return made
	})

describe("a session's other terminals", () => {
	it.effect("start once, where its agent works, a shell and another agent", () =>
		Effect.gen(function* () {
			const { bridge, extras, live, told } = yield* having(SHELL, AGENT)
			yield* bridge.reconcile
			assert.deepStrictEqual(
				live().map(({ argv, cwd, labels }) => [argv?.[0], cwd, labels?.[EXTRA_LABEL]]),
				[
					["sh", "/work", undefined],
					["myshell", "/work", "x1"],
					["codex", "/work", "x2"],
				],
			)
			// neither is taken for the session's agent
			assert.strictEqual(live().filter(({ labels }) => labels?.[SESSION_LABEL] === "s1").length, 1)
			assert.deepStrictEqual(extras, ["x1 t2 idle", "x2 t3 idle"])
			assert.deepStrictEqual(told, ["idle"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("tell how another agent stands, and nothing of a shell", () =>
		Effect.gen(function* () {
			const { bridge, extras, says, told } = yield* having(SHELL, AGENT)
			says("t2", { state: "working" })
			says("t3", { state: "working" })
			yield* bridge.reconcile
			says("t3", { state: "blocked", kind: "permission" })
			yield* bridge.reconcile
			assert.deepStrictEqual(extras.slice(2), ["x2 t3 working", "x2 t3 waiting"])
			assert.deepStrictEqual(told, ["idle"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("are shown on the page that asks, as its agent's is", () =>
		Effect.gen(function* () {
			const { bridge, asked } = yield* having(SHELL)
			yield* saying(bridge, {
				_tag: "open",
				view: 1,
				terminal: "t2",
				steer: true,
				cols: 80,
				rows: 24,
			})
			assert.include(asked, "attach t2 80x24 history 1000")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("close when asked to, tried again until it is so, and leave the agent be", () =>
		Effect.gen(function* () {
			const { bridge, change, extras, held, state } = yield* having(SHELL)
			change("s1", { terminals: [{ ...SHELL, terminal: "t2", state: "idle", closing: true }] })
			state.killFails = "busy"
			yield* bridge.reconcile
			assert.deepStrictEqual(extras, ["x1 t2 idle"])
			state.killFails = null
			yield* bridge.reconcile
			assert.deepStrictEqual(extras, ["x1 t2 idle", "x1 t2 ended"])
			assert.deepStrictEqual(
				held().map(({ address, state: is }) => [address, is]),
				[["t1", "live"]],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("end with their own program, or once kira no longer has them", () =>
		Effect.gen(function* () {
			const { bridge, change, ends, extras, held } = yield* having(SHELL, AGENT)
			ends("t2", "exited")
			yield* bridge.reconcile
			assert.strictEqual(extras.at(-1), "x1 t2 ended")
			change("s1", { terminals: [] })
			yield* bridge.reconcile
			assert.deepStrictEqual(
				held().map(({ address }) => address),
				["t1"],
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("end with the session's first agent", () =>
		Effect.gen(function* () {
			const { bridge, ends, extras, live } = yield* having(SHELL, AGENT)
			ends("t1", "exited")
			yield* bridge.reconcile
			assert.deepStrictEqual(live(), [])
			assert.deepStrictEqual(extras.slice(2), ["x1 t2 ended", "x2 t3 ended"])
			// nor does one start in a session that is over
			yield* bridge.reconcile
			assert.deepStrictEqual(live(), [])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("stay when kira does not name their session, or is too old to know of them", () =>
		Effect.gen(function* () {
			const { bridge, change, live, sessions } = yield* having(SHELL)
			change("s1", { terminals: undefined })
			yield* bridge.reconcile
			assert.strictEqual(live().length, 2)
			sessions.length = 0
			yield* bridge.reconcile
			assert.strictEqual(live().length, 2)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("say so when they could not start, and are not tried again", () =>
		Effect.gen(function* () {
			const { bridge, change, extras, live, state } = yield* setUpWithLive
			state.runFails = "No such program"
			change("s1", { terminals: [AGENT] })
			yield* bridge.reconcile
			state.runFails = null
			yield* bridge.reconcile
			assert.deepStrictEqual(extras, ["x2 null failed"])
			assert.strictEqual(live().length, 1)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
