import type { Board } from "@kira/board/Board"
import type { Connection } from "@kira/board/Connections"
import { serverNameOf } from "@kira/board/Connections"
import { person } from "@kira/board/Values"
import type { HeldCall } from "@kira/wire/BotApi"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it } from "vitest"
import { AnswerBotAsk } from "../src/BrowserPane.ts"
import { BotAsksOf } from "../src/bots/Asks.ts"
import { Call } from "../src/bots/Call.ts"
import { SendToBot } from "../src/bots/Chat.ts"
import { ConnectionsOf } from "../src/kira/Connections.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { Hearing, Synthesis, Utterance } from "./BrowserSpeech.ts"
import { BEA, world } from "./world.ts"

// A call with a bot: what its person says goes as a message, the answer is said aloud as it is
// written, and speaking over it stops it. An approval is read out, and takes two answers. A test plays the browser's ear and voice.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

let synthesis = new Synthesis()
/** What the chat was asked to tell the bot of an answer. */
let told: Array<string> = []

/** The conversation at one moment. */
const at = (heard: number, standing: "working" | "asking" | "over", said: string, coming = "") => ({
	heard,
	turn: { id: `turn_${heard}`, standing, said, coming },
})

const StageMessage = UiSchema.TaggedEnum({
	Next: {},
	Told: { tell: Schema.String },
	Ended: {},
})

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
				Told: ({ tell }) => {
					told.push(tell)
					return $.model
				},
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
						onEmit: only({
							Answered: ({ tell }) => StageMessage.Told({ tell }),
							Ended: () => StageMessage.Ended(),
						}),
					}),
			),
	})

const press = (name: string) => HtmlLocator.role("button", { name })
const status = HtmlLocator.role("status")
const next = press("Next")
const words = () => synthesis.queue.map(({ text }) => text)

/**
 * The bot's side: what it was sent, each taken, or refused with these words. `asks` is what the
 * agent service holds, as it stands when it is read; `seed` fills the board.
 */
const bot = (
	refuses: string | null = null,
	asks: Array<HeldCall> = [],
	seed: (board: Board) => void = () => {},
) => {
	const sent: Array<string> = []
	const answered: Array<string> = []
	const { board, layer: around } = world(seed)
	const layer = Layer.mergeAll(
		Layer.provideMerge(
			Layer.mergeAll(
				SendToBot.toLayer(
					Effect.succeed(({ text, how }) =>
						Effect.suspend(() => {
							sent.push(`${how}: ${text}`)
							return refuses === null ? Effect.void : Effect.fail(refuses)
						}),
					),
				),
				BotAsksOf.toLayer(Effect.succeed(() => Effect.sync(() => ({ asks: [...asks] })))),
				AnswerBotAsk.toLayer(
					Effect.succeed(({ ask, allow, spoken }) =>
						Effect.sync(() => {
							answered.push(`${ask} ${allow} ${spoken}`)
						}),
					),
				),
			),
			around,
		),
		TestClock.layer(),
	)
	return { answered, board, sent, layer }
}

/** A command of Max's that the board holds for its person's yes. */
const heldCommand =
	(id: string, title: string, command = "TableRemoveColumn") =>
	(board: Board) => {
		if (board.bots.get(MAX) === undefined) {
			board.bots.connect(MAX, "Max", person(BEA, 1))
		}
		board.approvals.ask(
			{
				id,
				bot: MAX,
				for: BEA,
				day: "1970-01-01",
				why: "It has made a lot today.",
				held: { command, input: JSON.stringify({ title }), key: id },
				shown: `Table: Leads\nTakes: ${title}`,
			},
			1,
		)
	}
const APP: Connection = {
	id: "connection_0123456789abcdef0123456789abcdef",
	owner: MAX,
	server: "https://mcp.example.com/v1",
	label: null,
	kind: "mcp",
	catalogId: null,
	signedInBy: BEA,
	bringsOutside: false,
	ownAccount: null,
	state: "working",
	why: null,
	found: [],
	foundDigest: null,
	tools: [],
	attached: [],
	createdBy: BEA,
	createdAt: 1,
	updatedAt: 1,
}
const READ_OUT = [
	"Max is waiting for your yes.",
	"Take the column Size in Leads",
	"Table: Leads",
	"Takes: the column Size",
	"Say allow or deny. I am listening.",
]
const SAID_ALLOW = "You said allow. Say yes to allow it, or no to hear it again. I am listening."
const ON_SCREEN = "Max is waiting for your answer. It is on your screen."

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
		told = []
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
		const { layer, sent } = bot(null, [{ id: "ask_1", tool: "bash", input: '{"command":"ls"}' }])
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
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [ON_SCREEN])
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

describe("an approval in a call", () => {
	beforeEach(() => {
		synthesis = new Synthesis()
		told = []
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
	const OVER = stage([at(1, "over", "Hello.")])

	it("is read out, said back and only then sent, with no microphone while the call speaks", async () => {
		const { board, layer, sent } = bot(null, [], heldCommand("appr", "the column Size"))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OVER, {})
			yield* TestHost.settle
			assert.deepStrictEqual(words(), READ_OUT)
			assert.isNull(Hearing.now)
			yield* finish
			yield* page.expect(status).toHaveText("Say allow or deny.")
			yield* say("Yes.")
			assert.deepStrictEqual(words(), [SAID_ALLOW])
			assert.isNull(Hearing.now)
			assert.strictEqual(board.approvals.get("appr")?.state, "asked", "one yes sends nothing")
			yield* finish
			assert.isNotNull(Hearing.now)
			assert.strictEqual(board.approvals.get("appr")?.state, "asked")
			yield* say("Yes.")
			assert.strictEqual(board.approvals.get("appr")?.answeredBy, BEA)
			assert.lengthOf(told, 1)
			assert.include(told[0] ?? "", "I approved your request (Take the column Size in Leads).")
			assert.deepStrictEqual(sent, [], "what was said to it is no message")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is denied by a no and a yes to it, and read out again after anything else", async () => {
		const { board, layer } = bot(null, [], heldCommand("appr", "the column Size"))
		await Effect.gen(function* () {
			yield* HtmlPlay.make(OVER, {})
			yield* TestHost.settle
			yield* finish
			yield* say("Allow it.")
			yield* finish
			yield* say("No, wait.")
			assert.deepStrictEqual(words(), READ_OUT)
			assert.strictEqual(board.approvals.get("appr")?.state, "asked")
			yield* finish
			yield* say("Deny.")
			yield* finish
			yield* say("Yes")
			assert.strictEqual(board.approvals.get("appr")?.state, "denied")
			assert.include(told[0] ?? "", "I said no to your request")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is left to the screen after two answers that are none, and the call goes on", async () => {
		const { board, layer, sent } = bot(null, [], heldCommand("appr", "the column Size"))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OVER, {})
			yield* TestHost.settle
			yield* finish
			yield* say("Yes, but what is it for?")
			assert.deepStrictEqual(words(), ["That was not an answer I know.", ...READ_OUT.slice(1)])
			yield* finish
			yield* say("Hmm")
			assert.deepStrictEqual(words(), [ON_SCREEN])
			yield* finish
			yield* page.expect(status).toHaveText("Listening. Speak when you like.")
			yield* say("What is it for?")
			assert.deepStrictEqual(sent, ["spoken: What is it for?"])
			assert.strictEqual(board.approvals.get("appr")?.state, "asked")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is never heard for an answer when it was not read to its end", async () => {
		const { board, layer } = bot(null, [], heldCommand("appr", "the column Size"))
		await Effect.gen(function* () {
			yield* HtmlPlay.make(OVER, {})
			yield* TestHost.settle
			const [first] = synthesis.queue
			synthesis.queue = []
			first?.dispatchEvent(Object.assign(new Event("error"), { error: "interrupted" }))
			yield* TestHost.settle
			assert.deepStrictEqual(words(), [ON_SCREEN])
			yield* say("Yes")
			assert.strictEqual(board.approvals.get("appr")?.state, "asked")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("waits on the screen where it is its person's own, long, or one of several", async () => {
		for (const seed of [
			heldCommand("appr", "Do less", "InstructionsSet"),
			heldCommand("appr", "very long ".repeat(60)),
			heldCommand("appr", "Pay {amount}"),
			(board: Board) => {
				heldCommand("appr", "One")(board)
				heldCommand("appr_2", "Two")(board)
			},
		]) {
			synthesis = new Synthesis()
			Reflect.set(globalThis, "speechSynthesis", synthesis)
			const { board, layer } = bot(null, [], seed)
			await Effect.gen(function* () {
				yield* HtmlPlay.make(OVER, {})
				yield* TestHost.settle
				assert.deepStrictEqual(words(), [ON_SCREEN])
				assert.strictEqual(board.approvals.get("appr")?.state, "asked")
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("of a connected app is asked as it was read out: changed, it begins again", async () => {
		const server = serverNameOf(APP)
		const call = (id: string, to: string): HeldCall => ({
			id,
			tool: "send_message",
			server,
			input: JSON.stringify({ to }),
			aloud: true,
		})
		const asks = [call("ask_1", "Ada")]
		const { answered, layer } = bot(null, asks)
		const readOut = (to: string) => [
			"Max is waiting for your yes.",
			"It wants to use mcp.example.com: send_message",
			"Goes to: mcp.example.com/v1",
			`to: ${to}`,
			"Say allow or deny. I am listening.",
		]
		await Effect.gen(function* () {
			yield* HtmlPlay.make(stage([at(1, "asking", "Let me tell them.")]), {})
			yield* TestHost.settle
			assert.deepStrictEqual(words(), readOut("Ada"))
			yield* finish
			yield* say("Allow")
			assert.deepStrictEqual(words(), [SAID_ALLOW])
			// answered elsewhere, and the bot asks for another: the first yes is not for that one
			asks.splice(0, 1, call("ask_2", "Everyone"))
			yield* TestClock.adjust("6 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(words(), readOut("Everyone"))
			yield* finish
			yield* say("Yes")
			assert.deepStrictEqual(answered, [])
			yield* finish
			yield* say("Yes")
			assert.deepStrictEqual(answered, ["ask_2 true true"])
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.provideMerge(
					ConnectionsOf.toLayer(Effect.succeed(() => Effect.succeed([APP]))),
					layer,
				),
			),
			Effect.runPromise,
		)
	})
})
