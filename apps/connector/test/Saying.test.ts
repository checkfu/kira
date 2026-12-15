import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { HELD_MOST, makeSaying } from "../src/Saying.ts"
import { saying, setUp } from "./fakeBridge.ts"

// What a session's owner says to its agent from Kira, over a core held in memory.

/** The same bridge, with what was typed into its terminals and a way to say something. */
const talking = Effect.gen(function* () {
	const made = yield* setUp
	const say = (text: string, session = "s1") =>
		Effect.map(saying(made.bridge, { _tag: "say", ask: 3, session, text }), (words) =>
			words._tag === "said" ? words.outcome : words._tag,
		)
	const typed = () => made.asked.filter((each) => each.startsWith("send"))
	const logged: Array<string> = []
	const direct = makeSaying(
		made.core,
		() => Effect.map(made.core.list, (terminals) => terminals[0]),
		(line) => Effect.sync(() => void logged.push(line)),
	)
	return { ...made, say, typed, direct, logged }
})

describe("what its owner says to an agent from Kira", () => {
	it.effect("is typed in at once when it rests, with no key hidden in the words", () =>
		Effect.gen(function* () {
			const { say, typed, says } = yield* talking
			assert.strictEqual(yield* say("fix it\r\nand\tthis\u001B[201~\u0003"), "sent")
			says("t1", { state: "idle" })
			assert.strictEqual(yield* say("and this"), "sent")
			says("t1", { state: "done" })
			assert.strictEqual(yield* say("more"), "sent")
			assert.deepStrictEqual(typed(), [
				"send t1: fix it\nand\tthis[201~",
				"send t1 if idle: and this",
				"send t1: more",
			])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("waits while it works, and goes in one at a time as it comes to rest", () =>
		Effect.gen(function* () {
			const { direct, typed, says } = yield* talking
			says("t1", { state: "working" })
			assert.strictEqual(yield* direct.say("s1", "one"), "queued")
			assert.strictEqual(yield* direct.say("s1", "two"), "queued")
			yield* direct.drain
			assert.deepStrictEqual(typed(), [])
			// nor into a question it stops to ask
			says("t1", { state: "blocked", kind: "permission" })
			yield* direct.drain
			assert.deepStrictEqual(typed(), [])
			says("t1", { state: "done" })
			yield* direct.drain
			yield* direct.drain
			assert.deepStrictEqual(typed(), ["send t1: one"])
			says("t1", { state: "done" })
			yield* direct.drain
			assert.deepStrictEqual(typed(), ["send t1: one", "send t1: two"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is never typed into a question, and is refused with why", () =>
		Effect.gen(function* () {
			const { say, state, typed, says, ends } = yield* talking
			says("t1", { state: "blocked", kind: "question" })
			assert.strictEqual(yield* say("yes"), "asks")
			assert.deepStrictEqual(typed(), [])
			// the core saw it ask after it was read as at rest
			says("t1", { state: "idle" })
			state.sendFails = "blocked"
			assert.strictEqual(yield* say("yes"), "asks")
			state.sendFails = "unavailable"
			assert.strictEqual(yield* say("yes"), "failed")
			assert.strictEqual(yield* say("yes", "s2"), "no_terminal")
			ends("t1", "exited")
			assert.strictEqual(yield* say("yes"), "no_terminal")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("goes back to waiting when its agent went to work first, and keeps its place", () =>
		Effect.gen(function* () {
			const { direct, state, typed, says } = yield* talking
			says("t1", { state: "idle" })
			state.sendFails = "status_mismatch"
			assert.strictEqual(yield* direct.say("s1", "one"), "queued")
			assert.strictEqual(yield* direct.say("s1", "two"), "queued")
			yield* direct.drain
			state.sendFails = null
			yield* direct.drain
			assert.deepStrictEqual(
				typed().map((each) => each.split(": ")[1]),
				["one", "one", "one"],
			)
			says("t1", { state: "idle" })
			yield* direct.drain
			assert.strictEqual(typed().at(-1), "send t1 if idle: two")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("is said to wait while the core holds it back for its person's own typing", () =>
		Effect.gen(function* () {
			const { direct, state } = yield* talking
			state.typing = Effect.never
			assert.strictEqual(yield* direct.say("s1", "one"), "queued")
			// what comes after it waits its turn
			assert.strictEqual(yield* direct.say("s1", "two"), "queued")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("has its pictures put beside its terminal, and their paths after the words", () =>
		Effect.gen(function* () {
			const { direct, asked, state, typed, says } = yield* talking
			const pictures = [
				{ kind: "png", data: "aGk=" },
				{ kind: "jpg", data: "eW8=" },
			] as const
			assert.strictEqual(yield* direct.say("s1", "like this", pictures), "sent")
			assert.deepStrictEqual(asked.slice(-3), [
				"put t1 picture-1.png aGk=",
				"put t1 picture-2.jpg eW8=",
				"send t1: like this\n/put/t1/picture-1.png\n/put/t1/picture-2.jpg",
			])
			// held with its words; one that only asks puts nothing
			assert.strictEqual(yield* direct.say("s1", "", pictures.slice(0, 1)), "queued")
			says("t1", { state: "done" })
			yield* direct.drain
			assert.strictEqual(typed().at(-1), "send t1: /put/t1/picture-1.png")
			says("t1", { state: "blocked" })
			const before = asked.length
			assert.strictEqual(yield* direct.say("s1", "x", pictures), "asks")
			assert.strictEqual(asked.length, before)
			// one that could not be put: the words do not go without it
			says("t1", { state: "done" })
			state.putFails = "unavailable"
			const refused = yield* Effect.flip(direct.say("s1", "x", pictures))
			assert.strictEqual(refused.kind, "unavailable")
			assert.strictEqual(typed().length, 2)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("is refused past the most that is held, let go of at the end, and never logged", () =>
		Effect.gen(function* () {
			const { direct, logged, says, ends, typed, state } = yield* talking
			state.sendFails = "unavailable"
			yield* direct.say("s1", "a secret plan")
			says("t1", { state: "working" })
			for (let more = 0; more < HELD_MOST; more += 1) {
				assert.strictEqual(yield* direct.say("s1", "a secret plan"), "queued")
			}
			assert.strictEqual(yield* direct.say("s1", "a secret plan"), "full")
			ends("t1", "exited")
			yield* direct.drain
			yield* direct.drain
			assert.strictEqual(typed().length, 1)
			assert.strictEqual(logged.length, 2)
			assert.notInclude(logged.join(), "secret")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
