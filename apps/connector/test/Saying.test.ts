import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import type { SaidPicture } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import { saying, setUp } from "./fakeBridge.ts"

// What a session's owner says to its agent from kira, over a core held in memory.

/** The same bridge, with what was typed into its terminals and a way to say something. */
const talking = Effect.gen(function* () {
	const made = yield* setUp
	const say = (text: string, session = "s1", pictures: ReadonlyArray<SaidPicture> = []) =>
		Effect.map(saying(made.bridge, { _tag: "say", ask: 3, session, text, pictures }), (words) =>
			words._tag === "said" ? words.outcome : words._tag,
		)
	const typed = () => made.asked.filter((each) => each.startsWith("send"))
	return { ...made, say, typed }
})

describe("what its owner says to an agent from kira", () => {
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

	it.effect(
		"that came with no word of how it goes is turned away while it works, and not held",
		() =>
			Effect.gen(function* () {
				const { say, typed, says } = yield* talking
				says("t1", { state: "working" })
				assert.strictEqual(yield* say("later"), "busy")
				says("t1", { state: "done" })
				assert.deepStrictEqual(typed(), [])
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.effect("has its pictures kept for its session, and their paths after the words", () =>
		Effect.gen(function* () {
			const { say, kept, typed, says } = yield* talking
			const pictures = [
				{ kind: "png", data: "aGk=" },
				{ kind: "jpg", data: "eW8=" },
			] as const
			assert.strictEqual(yield* say("like this", "s1", pictures), "sent")
			assert.strictEqual(
				typed().at(-1),
				"send t1: like this\n/pictures/s1/1.png\n/pictures/s1/2.jpg",
			)
			// one that only asks keeps nothing
			says("t1", { state: "blocked" })
			assert.strictEqual(yield* say("x", "s1", pictures), "asks")
			assert.strictEqual(kept.of.get("s1"), 2)
			// one that could not be kept: the words do not go without it
			says("t1", { state: "done" })
			kept.full.now = true
			assert.strictEqual(yield* say("x", "s1", pictures), "failed")
			assert.strictEqual(typed().length, 1)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
