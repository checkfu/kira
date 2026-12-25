import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it } from "vitest"
import { Listen } from "../src/bots/Listen.ts"
import { VoiceSettings } from "../src/bots/Voice.ts"
import { Synthesis, Utterance } from "./BrowserSpeech.ts"
import { BEA, world } from "./world.ts"

// Listen under an answer, and the voice a person hears a bot in. The browser does the speaking; here
// a stand-in for its speech synthesis keeps what it is told, and ends when the test says so.

let synthesis = new Synthesis()

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const max = () =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
	})

const TurnsMessage = UiSchema.TaggedEnum({ Finished: {}, Left: {} })

/** An answer still being written, finished with one button and left with the other; and one before it. */
const Turns = Html.component({
	name: "Turns",
	model: Schema.Struct({ finished: Schema.Boolean, left: Schema.Boolean }),
	message: TurnsMessage,
}).make({
	init: () => ({ finished: false, left: false }),
	update: ($, message) =>
		TurnsMessage.match(message, {
			Finished: () => $.evolve({ finished: true }),
			Left: () => $.evolve({ left: true }),
		}),
	view: (h, { finished, left }) =>
		h.div.children(
			h.button.on("click", TurnsMessage.Finished()).children("Finish"),
			h.button.on("click", TurnsMessage.Left()).children("Leave"),
			!left && [
				h.section
					.attrs({ "aria-label": "First" })
					.children(
						Listen(h, { key: "first", props: { chat: CHAT, answer: "The **first** one." } }),
					),
				h.section.attrs({ "aria-label": "Second" }).children(
					Listen(h, {
						key: "second",
						props: { chat: CHAT, answer: finished ? "The second one." : null },
					}),
				),
			],
		),
})

const press = (name: string) => HtmlLocator.role("button", { name })
const inside = (section: string, name: string) =>
	Locator.inside(HtmlLocator.role("region", { name: section }), press(name))
const words = () => synthesis.queue.map(({ text }) => text)

describe("listening to an answer", () => {
	beforeEach(() => {
		synthesis = new Synthesis()
		Reflect.set(globalThis, "speechSynthesis", synthesis)
		Reflect.set(globalThis, "SpeechSynthesisUtterance", Utterance)
	})
	afterEach(() => {
		Reflect.deleteProperty(globalThis, "speechSynthesis")
		Reflect.deleteProperty(globalThis, "SpeechSynthesisUtterance")
	})

	it("plays, pauses, goes on, and stops", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Turns, {})
			yield* page.click(inside("First", "Listen"))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["The first one."])
			yield* page.click(press("Pause"))
			assert.isTrue(synthesis.paused)
			yield* page.click(press("Go on listening"))
			assert.isFalse(synthesis.paused)
			assert.deepStrictEqual(words(), ["The first one."], "it goes on, and does not begin again")
			yield* page.click(press("Stop listening"))
			assert.deepStrictEqual(words(), [])
			yield* page.expect(press("Stop listening")).toBeAbsent()
			yield* page.expect(inside("First", "Listen")).toExist()

			yield* page.click(inside("First", "Listen"))
			yield* TestHost.settle
			synthesis.finish()
			yield* TestHost.settle
			yield* page.expect(press("Stop listening")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})

	it("reads one answer at a time, and none once the page is left", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Turns, {})
			yield* page.click(press("Finish"))
			yield* page.click(inside("First", "Listen"))
			yield* page.click(inside("Second", "Listen"))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["The second one."])
			yield* page.expect(inside("First", "Listen")).toExist()
			yield* page.expect(inside("Second", "Pause")).toExist()
			yield* page.click(press("Leave"))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [])
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})

	it("speaks in the voice and speed chosen for the bot, and by itself where that was asked", async () => {
		const { layer, board } = max()
		board.hosted.setVoice({ bot: MAX, voice: "urn:tom", speed: 1.5, aloud: true }, person(BEA, 6))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Turns, {})
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [], "what was finished before is not read")
			yield* page.click(press("Finish"))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["The second one."])
			assert.strictEqual(synthesis.queue[0]?.voice?.voiceURI, "urn:tom")
			assert.strictEqual(synthesis.queue[0]?.rate, 1.5)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("uses the device's own voice where the chosen one is not on it, and says so once", async () => {
		const { layer, board } = max()
		board.hosted.setVoice(
			{ bot: MAX, voice: "urn:elsewhere", speed: 1, aloud: false },
			person(BEA, 6),
		)
		const said = Locator.text("The voice you chose isn't on this device. It uses its own.")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Turns, {})
			yield* page.click(press("Finish"))
			yield* page.click(inside("First", "Listen"))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), ["The first one."])
			assert.isNull(synthesis.queue[0]?.voice)
			yield* page.expect(said).toHaveCount(1)
			yield* page.click(inside("Second", "Listen"))
			yield* TestHost.settle
			yield* page.expect(said).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is chosen on the bot's page, and is there on the next visit", async () => {
		const { layer, board } = max()
		const voice = HtmlLocator.role("combobox", { name: "Voice" })
		const speed = HtmlLocator.role("combobox", { name: "Speed" })
		const aloud = HtmlLocator.role("switch", { name: "Read answers aloud when they finish" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(VoiceSettings, { bot: MAX, name: "Max" })
			yield* TestHost.settle
			yield* page.change(voice, "urn:kate")
			yield* page.change(speed, "1.25")
			yield* page.click(aloud)
			assert.deepStrictEqual(board.hosted.voices(BEA), [
				{ bot: MAX, voice: "urn:kate", speed: 1.25, aloud: true },
			])
			yield* page.click(press("Try it"))
			yield* TestHost.settle
			assert.strictEqual(synthesis.queue[0]?.voice?.voiceURI, "urn:kate")

			const again = yield* HtmlPlay.make(VoiceSettings, { bot: MAX, name: "Max" })
			yield* TestHost.settle
			yield* again.expect(voice).toHaveValue("urn:kate")
			yield* again.expect(speed).toHaveValue("1.25")
			yield* again.expect(aloud).toHaveAttribute("aria-checked", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says which voices are made online, and that such a one's maker is sent the words", async () => {
		const voice = HtmlLocator.role("combobox", { name: "Voice" })
		const sent = Locator.text("sent to its maker")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(VoiceSettings, { bot: MAX, name: "Max" })
			yield* TestHost.settle
			yield* page.expect(voice).toHaveText(/Kate \(en-GB\)/u)
			yield* page.expect(voice).toHaveText(/Tom \(en-US, online\)/u)
			yield* page.expect(sent).toBeAbsent()
			yield* page.change(voice, "urn:tom")
			yield* page.expect(sent).toExist()
			yield* page.change(voice, "urn:kate")
			yield* page.expect(sent).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})

	it("says so too where none is chosen and the device's own is such a voice", async () => {
		synthesis.voices = synthesis.voices.map((each) => ({
			...each,
			default: each.voiceURI === "urn:tom",
		}))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(VoiceSettings, { bot: MAX, name: "Max" })
			yield* TestHost.settle
			yield* page.expect(Locator.text("sent to its maker")).toExist()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})
})

describe("a browser that can't speak", () => {
	it("has no Listen and no voice to choose", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Turns, {})
			yield* page.expect(press("Listen")).toBeAbsent()
			const settings = yield* HtmlPlay.make(VoiceSettings, { bot: MAX, name: "Max" })
			yield* settings.expect(HtmlLocator.role("combobox", { name: "Voice" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})
})
