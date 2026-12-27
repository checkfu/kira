import { BotClient } from "../src/BotClient.ts"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it, vi } from "vitest"
import { BotChatFiles, ChatFeedOf, SendToBot } from "../src/bots/Chat.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { FocusDraft } from "../src/ui/uicontext/components/Composer.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { hearing } from "./Hearing.ts"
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
	props: Schema.Struct({ write: Schema.optional(Schema.Boolean) }),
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
								BotChatPage(h, { key: "page", props: { id: CHAT, write: h.props.write } }),
						}),
				}),
		}),
})

type Heard = ReturnType<ReturnType<typeof hearing>>

/** Bea's new chat with Max, its run on the host, on its way or refused there; its feed says nothing yet. */
const layerOf = (
	run: "stands" | "starting" | "refused",
	feed: Stream.Stream<Heard> = Stream.never,
) =>
	Layer.mergeAll(
		SendToBot.layer,
		BrowserLink.layer,
		AnswerBotAsk.layer,
		BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
		ChatFeedOf.toLayer(() => feed),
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
				board.hosted.startChat(
					{ id: CHAT, bot: MAX, text: "What is stuck?", main: true },
					person(BEA, 5),
				)
				if (run === "stands") {
					board.hosted.attach(CHAT, "run_1", 6)
				}
				if (run === "refused") {
					board.hosted.failChat(CHAT, "The host could not be reached.", 6)
				}
			}).layer,
		),
	)

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

// a combobox once it offers commands, which one whose run has begun does
const box = HtmlLocator.role("combobox", { name: "Message Max" })
const held = HtmlLocator.role("textbox", { name: "Message Max" })

describe("a bot's chat page, as it opens", () => {
	it("says by its box why it takes no words: the bot is starting, or did not start", async () => {
		const why = {
			starting: "Wait for Max to start.",
			refused: "Max didn't start. Try again above.",
		}
		for (const run of ["starting", "refused"] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ThePage, {})
				yield* page.expect(held).toBeDisabled()
				yield* page.expect(Locator.text(why[run])).toExist()
				// what its person began it with is there to read meanwhile
				yield* page.expect(Locator.text("What is stuck?")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide([layerOf(run), door, FetchHttpClient.layer]),
				Effect.runPromise,
			)
		}
	})

	it("focuses even on touch when the person explicitly asks to write", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, { write: true })
			yield* page.expectMount(box, FocusDraft({ focus: true }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf("stands"), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
	})

	it("has the caret in its box once the box takes words, and not while the bot starts", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expectMount(box, FocusDraft({ focus: true, fine: true }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf("stands"), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.expect(held).toBeDisabled()
			yield* page.expectMount(held, FocusDraft({ focus: false }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layerOf("starting"), door, FetchHttpClient.layer]),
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
			Effect.provide([layerOf("stands"), door, FetchHttpClient.layer]),
			Effect.runPromise,
		)
		vi.unstubAllGlobals()
	})

	// SEEN in a browser: the note over a new chat goes as its first turn comes, and the box under it
	// was made again then, without the words being typed in it
	it("keeps the words being typed as the first turn comes", async () => {
		const first = Deferred.makeUnsafe<Heard>()
		const hears = hearing()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			const note = Locator.text("This is your conversation with it.", { exact: false })
			yield* page.expect(note).toExist()
			yield* page.type(box, "and what is d")
			yield* Deferred.succeed(
				first,
				hears({
					_tag: "Event",
					event: {
						seq: 1,
						id: "e1",
						type: "user.message",
						at: "2026-01-01T00:00:01.000Z",
						text: "What is stuck?",
						tool: null,
						toolId: null,
						kind: null,
						isError: false,
						tokens: 0,
						change: null,
					},
				}),
			)
			yield* page.expect(note).toBeAbsent()
			yield* page.expect(box).toHaveValue("and what is d")
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layerOf("stands", Stream.fromEffect(Deferred.await(first))),
				door,
				FetchHttpClient.layer,
			]),
			Effect.runPromise,
		)
	})
})
