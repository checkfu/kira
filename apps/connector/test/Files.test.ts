import { readFromMachine, TAKES_FILES } from "@kira/wire/Machine"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { setUp } from "./fakeBridge.ts"

// The files a person gives a session before it begins: here before its agent is, which is told where
// each one is in its first words.

const WAITING = { title: "Read it", harness: "shell", terminal: null, state: null } as const
const SPEC = { id: "start/s2/1", name: "spec.pdf" }
const LOG = { id: "start/s2/2", name: "a log.txt" }

describe("the files given with a session's first words", () => {
	it.effect("are fetched before its agent starts, which is told where each is", () =>
		Effect.gen(function* () {
			const { bridge, sessions, kira, runs } = yield* setUp
			kira.files.set(SPEC.id, "the spec").set(LOG.id, "the log")
			sessions.push({ ...WAITING, id: "s2", prompt: "Read these", files: [SPEC, LOG] })
			yield* bridge.reconcile
			assert.deepStrictEqual(runs.at(-1)?.argv, [
				"sh",
				"--",
				"Read these\n\nAttached:\n- /pictures/s2/given-1/spec.pdf\n- /pictures/s2/given-2/a log.txt",
			])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("are named as missing when kira no longer has one, or it can't be written", () =>
		Effect.gen(function* () {
			const { bridge, sessions, kira, kept, runs } = yield* setUp
			kira.files.set(LOG.id, "the log")
			sessions.push({ ...WAITING, id: "s2", prompt: "Read these", files: [SPEC, LOG] })
			yield* bridge.reconcile
			assert.strictEqual(
				runs.at(-1)?.argv.at(-1),
				"Read these\n\nAttached:\n- spec.pdf (it could not be brought to this machine)\n- /pictures/s2/given-2/a log.txt",
			)
			kept.full.now = true
			sessions.push({ ...WAITING, id: "s3", prompt: "And this", files: [LOG] })
			yield* bridge.reconcile
			assert.strictEqual(
				runs.at(-1)?.argv.at(-1),
				"And this\n\nAttached:\n- a log.txt (it could not be brought to this machine)",
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("hold their session back while kira doesn't answer, and no other", () =>
		Effect.gen(function* () {
			const { bridge, sessions, kira, runs } = yield* setUp
			kira.files.set(SPEC.id, "the spec")
			kira.answers = false
			sessions.push(
				{ ...WAITING, id: "s2", prompt: "Read this", files: [SPEC] },
				{ ...WAITING, id: "s3", prompt: "Something else" },
			)
			yield* bridge.reconcile
			assert.deepStrictEqual(
				sessions.map(({ id, terminal }) => [id, terminal !== null]),
				[
					["s1", true],
					["s2", false],
					["s3", true],
				],
			)
			kira.answers = true
			yield* bridge.reconcile
			assert.strictEqual(
				runs.at(-1)?.argv.at(-1),
				"Read this\n\nAttached:\n- /pictures/s2/given-1/spec.pdf",
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("are what the connector says it can take, first on its line", () =>
		Effect.gen(function* () {
			const { bridge } = yield* setUp
			const said = yield* Queue.unbounded<string>()
			yield* Effect.forkScoped(
				bridge.over({
					incoming: Stream.never,
					send: (message) =>
						typeof message === "string" ? Effect.asVoid(Queue.offer(said, message)) : Effect.void,
				}),
			)
			const hello = readFromMachine(yield* Queue.take(said))
			assert.isTrue(hello?._tag === "hello" && hello.can.includes(TAKES_FILES))
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
