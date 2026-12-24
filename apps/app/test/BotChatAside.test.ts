import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { BotClient } from "../src/BotClient.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { ASIDE_NOTE, asideIn } from "../src/bots/Aside.ts"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { hearing } from "./Hearing.ts"
import { BEA, StageMessage, world } from "./world.ts"

// "/aside" asks the bot on the side: the conversation is sent nothing, and the answer is beside it.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const pageOf = (id: string) =>
	Html.component({
		name: "ThePage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () =>
									h.div.children(
										LiveIssues(h, { key: "live" }),
										BotChatPage(h, { key: "page", props: { id } }),
									),
							}),
					}),
			}),
	})

const event = (seq: number, type: string, text: string) =>
	({
		_tag: "Event",
		event: {
			seq,
			id: `e${seq}`,
			type,
			at: `2026-01-01T00:00:0${seq}.000Z`,
			text,
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			change: null,
		},
	}) as const

/** Bea's conversation with Max, at rest. A side question is answered as soon as it has begun. */
const stage = () => {
	const made = world(
		(board) => {
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			board.hosted.startChat(
				{ id: CHAT, bot: MAX, text: "What is stuck?", main: true },
				person(BEA, 5),
			)
			board.hosted.attach(CHAT, "run_1", 6)
			board.hosted.stood(CHAT, "idle", 8)
		},
		["claude-sonnet-5-6"],
	)
	const asides = () => made.board.hosted.chats(MAX, BEA).filter(({ asideOf }) => asideOf !== null)
	const layer = Layer.mergeAll(
		SendToBot.layer,
		BrowserLink.layer,
		AnswerBotAsk.layer,
		BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
		ChatFeedOf.toLayer(({ id }) =>
			id === CHAT
				? Stream.never
				: Stream.make(
						hearing()(
							event(1, "user.message", "What day is it?"),
							event(2, "agent.message", "It is Thursday."),
							event(3, "session.status_idle", "end_turn"),
						),
					),
		),
		GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null }))),
	).pipe(
		Layer.provide(SecureRandom.layerWebCrypto),
		Layer.provideMerge(made.layer),
		Layer.provideMerge(FetchHttpClient.layer),
	)
	return { board: made.board, layer, asides, pulse: made.pulse }
}

const box = HtmlLocator.role("combobox", { name: "Message Max" })
const press = (name: string) => HtmlLocator.role("button", { name })

describe("a side question", () => {
	it("starts a conversation of its own beside this one, which is sent nothing", async () => {
		const { board, layer, asides, pulse } = stage()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(CHAT), {})
			yield* page.type(box, "/aside What day is it?")
			yield* page.click(press("Send"))
			yield* page.expect(Locator.text(ASIDE_NOTE)).toExist()
			yield* page.expect(Locator.text("Max is reading your question…")).toExist()
			yield* page.expect(box).toHaveValue("")
			// its session begins, and its answer goes into the message box when its person asks
			for (const { id } of asides()) {
				board.hosted.attach(id, "run_2", 10, 4)
			}
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("It is Thursday.")).toExist()
			yield* page.click(press("Send to the conversation"))
			yield* page.expect(box).toHaveValue("> It is Thursday.\n\n")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		expect(asides().map(({ title, asideOf }) => [title, asideOf])).toEqual([
			["What day is it?", CHAT],
		])
	})

	it("says what it is when it is opened as a page, where nothing more is asked on the side", async () => {
		const { board, layer } = stage()
		const id = `chat_${"2".repeat(32)}`
		board.hosted.startChat({ id, bot: MAX, text: "What day is it?", asideOf: CHAT }, person(BEA, 9))
		board.hosted.attach(id, "run_2", 10, 4)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(pageOf(id), {})
			yield* page.expect(Locator.text(ASIDE_NOTE)).toExist()
			yield* page.expect(Locator.text("It is Thursday.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is the words after the command", () => {
		expect(asideIn("/aside  What day is it? ")).toBe("What day is it?")
		expect(asideIn("/aside")).toBe("")
	})
})
