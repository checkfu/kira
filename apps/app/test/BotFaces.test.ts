import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { botDoing, doingWords, faceState, stepOf } from "../src/bots/Doing.ts"
import type { BotDoing } from "../src/bots/Doing.ts"
import { BotFace, FACES, faceIn, faceMark, faceOf, faceWords } from "../src/bots/Face.ts"
import { StageMessage } from "./world.ts"

// A bot's face is the kit's persona: a shape in a color. It is kept in the bot's stored mark, and a
// bot whose mark is not a face (one made when a mark was an emoji) gets one fixed by its id.

/** The face of a bot made when a mark was an emoji. */
const old = (id: string) => faceOf({ id, emoji: "🦊" })

describe("a bot's face", () => {
	it("is kept in its mark, which the board takes: sixteen characters at most", () => {
		for (const face of FACES) {
			const mark = faceMark(face)
			assert.isAtMost(mark.length, 16)
			assert.deepStrictEqual(faceIn(mark), face)
		}
	})

	// SEEN 2026-12-19 (KIR-1368): an amber triangle face read as a warning sign beside the marks that
	// do say something failed
	it("is never a triangle in a warning color, picked, hashed from an id, or kept from before", () => {
		const warning = new Set(["red", "orange", "amber"])
		const looksLikeAWarning = (face: { shape: string; color: string }) =>
			face.shape === "triangle" && warning.has(face.color)
		const hashed = Array.from({ length: 2000 }, (_, at) => old(`agent_${at.toString(36)}`))
		assert.isTrue(hashed.some((face) => face.shape === "triangle"))
		assert.deepStrictEqual(hashed.filter(looksLikeAWarning), [])
		assert.deepStrictEqual(FACES.filter(looksLikeAWarning), [])
		assert.isFalse(looksLikeAWarning(faceOf({ id: "agent_x", emoji: "triangle-red" })))
	})

	it("offers eight to choose from, no two alike in shape or in color", () => {
		assert.lengthOf(FACES, 8)
		assert.lengthOf(new Set(FACES.map((face) => face.shape)), 8)
		assert.lengthOf(new Set(FACES.map((face) => face.color)), 8)
	})

	it("is the one its mark names", () => {
		assert.deepStrictEqual(faceOf({ id: "bot_1", emoji: "drop-blue" }), {
			shape: "drop",
			color: "blue",
		})
	})

	it("is fixed by its id when its mark is not a face, the same each time and not one for all", () => {
		assert.deepStrictEqual(old("bot_1"), old("bot_1"))
		const seen = new Set(
			["bot_a", "bot_b", "bot_c", "bot_d", "bot_e", "bot_f"].map((id) => faceMark(old(id))),
		)
		assert.isAbove(seen.size, 1)
		assert.isUndefined(faceIn("🦊"))
		assert.isUndefined(faceIn("drop-plaid"))
	})

	it("is said in words for a picker", () => {
		assert.strictEqual(faceWords({ shape: "blob", color: "orange" }), "Orange blob")
	})
})

const MADE = { state: "ready", paused: false } as const
const chat = (standing: "working" | "waiting" | "idle", updatedAt = 1000) => ({
	run: "run_1",
	failure: null,
	standing,
	updatedAt,
})
const MINUTE = 60_000

describe("what a bot's face shows", () => {
	it("is one state at a time: failed, needs you, working, paused, or resting", () => {
		const shown = (
			bot: Parameters<typeof botDoing>[0],
			...chats: Parameters<typeof botDoing>[1]
		): ReadonlyArray<string | null> => {
			const doing = botDoing(bot, chats)
			return [faceState(doing), doingWords(doing, 1000 + 3 * MINUTE)]
		}
		assert.deepStrictEqual(shown(MADE), ["idle", null])
		assert.deepStrictEqual(shown(MADE, chat("idle")), ["idle", null])
		assert.deepStrictEqual(shown(MADE, chat("working")), ["working", "Working for 3m"])
		assert.deepStrictEqual(shown(MADE, chat("working"), chat("waiting")), ["waiting", "Needs you"])
		assert.deepStrictEqual(shown({ ...MADE, paused: true }, chat("idle")), ["paused", "Paused"])
		assert.deepStrictEqual(shown({ ...MADE, state: "failed" }, chat("working")), [
			"blocked",
			"Needs a look",
		])
	})

	it("says the step it is on in the chat's words, and for how long once that is a minute", () => {
		const turn = {
			state: "running",
			items: [
				{
					_tag: "Tools",
					id: "t1",
					calls: [
						{ id: "c1", kind: "other", target: "", status: "running", label: "Called browser" },
					],
				},
			],
		} as const
		const step = stepOf(turn, new Map([["c1", "browser"]]))
		assert.strictEqual(step, "Using the browser")
		const doing = { _tag: "Working", step, since: 1000 } as const
		assert.strictEqual(doingWords(doing, 1000), "Using the browser")
		assert.strictEqual(doingWords(doing, 1000 + 3 * MINUTE), "Using the browser for 3m")
		assert.isNull(stepOf({ ...turn, state: "done" }, new Map()))
	})

	it("is marked still where motion is reduced, dimmed when paused", () => {
		const drawn = (doing: BotDoing) =>
			Html.component({ name: "AFace", model: Schema.Struct({}), message: StageMessage }).make({
				init: () => ({}),
				update: ($) => $.model,
				view: (h) => BotFace(h, { bot: { id: "b", emoji: "drop-blue" }, doing, now: 1000 }),
			})
		Effect.runSync(
			Effect.scoped(
				Effect.gen(function* () {
					const still = Locator.attr("data-still-mark", "")
					const working = yield* HtmlScene.make(
						drawn({ _tag: "Working", step: null, since: null }),
						{},
					)
					working.expect(still).toExist().expect(Locator.attr("title", "Working")).toExist()
					const paused = yield* HtmlScene.make(drawn({ _tag: "Paused" }), {})
					paused.expect(still).toBeAbsent().expect(Locator.attr("data-state", "paused")).toExist()
				}),
			),
		)
	})
})
