import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it } from "vitest"
import { Call } from "../src/bots/Call.ts"
import { SendToBot } from "../src/bots/Chat.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { Hearing, Synthesis, Utterance } from "./BrowserSpeech.ts"
import { world } from "./world.ts"

// A call with a bot: what its person says goes as a message, the answer is said aloud as it is
// written, and speaking over it stops it. A test plays the browser's ear and voice.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

let synthesis = new Synthesis()

/** The conversation at one moment. */
const at = (heard: number, standing: "working" | "asking" | "over", said: string, coming = "") => ({
	heard,
	turn: { id: `turn_${heard}`, standing, said, coming },
})

const StageMessage = UiSchema.TaggedEnum({ Next: {}, Ended: {} })

/** A call, and a button that has its conversation go on to the next of these moments. */
const stage = (moments: ReadonlyArray<ReturnType<typeof at>>) =>
	Html.component({
		name: "CallStage",
		model: Schema.Struct({ moment: Schema.Int, ended: Schema.Boolean }),
		message: StageMessage,
	}).make({
		init: () => ({ moment: 0, ended: false }),
		update: ($, message) =>
			StageMessage.match(message, {
				Next: () => $.evolve({ moment: $.model.moment + 1 }),
				Ended: () => $.evolve({ ended: true }),
			}),
		view: (h, { moment, ended }) =>
			h.div.children(
				h.button.on("click", StageMessage.Next()).children("Next"),
				!ended &&
					Call(h, {
						key: "call",
						props: {
							chat: CHAT,
							bot: MAX,
							name: "Max",
							...(moments[moment] ?? { heard: 0, turn: null }),
						},
						onEmit: only({ Ended: () => StageMessage.Ended() }),
					}),
			),
	})

const press = (name: string) => HtmlLocator.role("button", { name })
const status = HtmlLocator.role("status")
const next = press("Next")
const words = () => synthesis.queue.map(({ text }) => text)

/** The bot's side: what it was sent, each taken, or refused with these words. */
const bot = (refuses: string | null = null) => {
	const sent: Array<string> = []
	const layer = Layer.mergeAll(
		Layer.provideMerge(
			SendToBot.toLayer(
				Effect.succeed(({ text, how }) =>
					Effect.suspend(() => {
						sent.push(`${how}: ${text}`)
						return refuses === null ? Effect.void : Effect.fail(refuses)
					}),
				),
			),
			world().layer,
		),
		TestClock.layer(),
	)
	return { sent, layer }
}

/** Its person says this, and is quiet after it. */
const say = (text: string) =>
	Effect.gen(function* () {
		Hearing.now?.say(text, true)
		yield* TestHost.settle
		yield* TestClock.adjust("1 second")
		yield* TestHost.settle
	})

const finish = Effect.gen(function* () {
	synthesis.finish()
	yield* TestHost.settle
})

describe("a call with a bot", () => {
	beforeEach(() => {
		synthesis = new Synthesis()
		Reflect.set(globalThis, "speechSynthesis", synthesis)
		Reflect.set(globalThis, "SpeechSynthesisUtterance", Utterance)
		Reflect.set(globalThis, "SpeechRecognition", Hearing)
	})
	afterEach(() => {
		Reflect.deleteProperty(globalThis, "speechSynthesis")
		Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance")
		Reflect.deleteProperty(globalThis, "SpeechRecognition")
		Hearing.now = null
	})

	it("goes on from turn to turn with no press, each answer said as it is written", async () => {
		const { layer, sent } = bot()
		const Stage = stage([
			at(1, "over", "An answer from before."),
			at(2, "working", "", "It is Friday. The bu"),
			at(2, "over", "It is Friday. The build is green."),
			at(3, "over", "Nothing else."),
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(status).toHaveText("Listening. Speak when you like.")
			assert.deepStrictEqual(words(), [], "what was there before is not read out")
			yield* say("What day is it?")
			assert.deepStrictEqual(sent, ["spoken: What day is it?"])
			yield* page.expect(status).toHaveText("Max is working. You can go on speaking.")
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["It is Friday."])
			yield* page.click(next)
			yield* finish
			assert.deepStrictEqual(words(), ["The build is green."])
			yield* finish
			yield* page.expect(status).toHaveText("Listening. Speak when you like.")
			yield* say("Anything else?")
			assert.strictEqual(sent.length, 2)
			assert.deepStrictEqual(words(), [])
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["Nothing else."])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stops the bot when it is spoken over, and says no more of that answer", async () => {
		const { layer, sent } = bot()
		const Stage = stage([
			at(1, "working", ""),
			at(1, "working", "", "It is Friday. The bu"),
			at(1, "over", "It is Friday. The build is green."),
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["It is Friday."])
			Hearing.now?.say("wait stop", false)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [])
			yield* say("Wait, stop.")
			assert.deepStrictEqual(sent, ["spoken: Wait, stop."])
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("never takes the bot's own voice for its person's", async () => {
		const { layer, sent } = bot()
		const Stage = stage([at(1, "working", ""), at(1, "over", "Yes. Send it to everyone.")])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(next)
			yield* TestHost.settle
			const ear = Hearing.now
			yield* say("yes send it")
			assert.deepStrictEqual(words(), ["Yes.", "Send it to everyone."])
			yield* finish
			assert.notStrictEqual(Hearing.now, ear, "it is heard afresh, without the end of its voice")
			yield* TestClock.adjust("2 seconds")
			assert.deepStrictEqual(sent, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets go of the microphone while the bot waits for an answer, and says where to give it", async () => {
		const { layer, sent } = bot()
		const Stage = stage([
			at(1, "working", ""),
			at(1, "asking", "Let me send it."),
			at(1, "over", "Let me send it.\n\nIt is sent."),
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["Let me send it."])
			yield* finish
			assert.deepStrictEqual(words(), ["Max is waiting for your answer. It is on your screen."])
			assert.isNull(Hearing.now)
			yield* finish
			assert.isNull(Hearing.now)
			assert.deepStrictEqual(words(), [])
			// answered on the screen, it goes on
			yield* page.click(next)
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["It is sent."])
			assert.isNotNull(Hearing.now)
			assert.deepStrictEqual(sent, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says aloud that a message did not go, and listens again", async () => {
		const { layer } = bot("Couldn't reach the server.")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage([at(1, "over", "Hello.")]), {})
			yield* say("And now?")
			assert.deepStrictEqual(words(), ["That was not sent. Couldn't reach the server."])
			yield* finish
			yield* page.expect(status).toHaveText("Listening. Speak when you like.")
			yield* page.expect(Locator.text("That was not sent. Couldn't reach the server.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("hears again after a silence, says why where it can't, and ends with a press", async () => {
		const { layer } = bot()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage([at(1, "over", "Hello.")]), {})
			const first = Hearing.now
			first?.onend?.()
			yield* TestHost.settle
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.isNotNull(Hearing.now)
			assert.notStrictEqual(Hearing.now, first)
			Hearing.now?.onerror?.({ error: "audio-capture" })
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("alert")).toHaveText("No microphone was found.")
			assert.isNull(Hearing.now)
			yield* page.click(press("Try again"))
			yield* TestHost.settle
			assert.isNotNull(Hearing.now)
			yield* page.click(press("End call"))
			yield* TestHost.settle
			assert.isNull(Hearing.now)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
