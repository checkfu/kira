import { BotClient } from "../src/BotClient.ts"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it, vi } from "vitest"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { FocusDraft } from "../src/ui/uicontext/components/Composer.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a browser: a first message sent from a bot's page moves to the new chat's page, which
// opened with focus on the page's body: what the person typed next went nowhere. The chat's page
// opens with the caret in its box once the box takes words; while the bot starts, it is held. The
// box takes the caret as the kit's Composer does (`autoFocus`, its `FocusDraft` mount): the test
// host runs no mount's body, so what is checked is what the mount is asked to do.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const ThePage = Html.component({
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
							view: () => BotChatPage(h, { key: "page", props: { id: CHAT } }),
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
		BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
		ChatFeedOf.toLayer(() => Stream.never),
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

const box = HtmlLocator.role("textbox", { name: "Message Max" })

describe("a bot's chat page, as it opens", () => {
	it("has the caret in its box once the box takes words, and not while the bot starts", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expectMount(box, FocusDraft({ focus: true, fine: true }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf(true), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(box).toBeDisabled()
			yield* page.expectMount(box, FocusDraft({ focus: false }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf(false), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
	})

	// SEEN: words typed after Send on the bot's page were dropped as it moved here; the bot's page
	// keeps them where this box reads its draft (BotHome.test.ts), and here they are, with the caret
	it("holds the words written while it started, with the caret", async () => {
		// this tab's session storage, holding what the bot's page kept
		const kept = new Map([
			[`composer-draft:${BEA}:bot-chat:${CHAT}`, JSON.stringify({ text: "cat e2" })],
		])
		vi.stubGlobal("sessionStorage", {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => kept.set(key, value),
			removeItem: (key: string) => kept.delete(key),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(box).toHaveValue("cat e2")
			yield* page.expectMount(box, FocusDraft({ focus: true, fine: true }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf(true), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
		vi.unstubAllGlobals()
	})
})
