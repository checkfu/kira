import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { BotChatFiles, ChatFeed, SendToBot } from "../src/bots/Chat.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A bot's chat shown inside a group's page is its feed and its cards alone: what is written to the group
// goes through the group, one bot at a time, so the chat has no box of its own there.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const ThePage = (embedded: boolean) =>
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
								view: () => BotChatPage(h, { key: "page", props: { id: CHAT, embedded } }),
							}),
					}),
			}),
	})

/** Bea's new chat with Max, with its run on the host when `running`; its feed says nothing yet. */
const layerOf = (running: boolean) =>
	Layer.mergeAll(
		SendToBot.layer,
		BrowserLink.layer,
		AnswerBotAsk.layer,
		BotChatFiles.layer,
		Layer.succeed(ChatFeed, { follow: () => Stream.never }),
	).pipe(
		Layer.provide(SecureRandom.layerWebCrypto),
		Layer.provideMerge(
			world((board) => {
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
				if (running) {
					board.hosted.attach(CHAT, "run_1", 6)
				}
			}).layer,
		),
	)

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

describe("a bot's chat inside a group's page", () => {
	it("shows its feed and cards and has no header and no box to write in; on its own page it has both", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage(true), {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Message Max" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Archive" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf(true), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage(false), {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Message Max" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Archive" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf(true), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
	})
})
