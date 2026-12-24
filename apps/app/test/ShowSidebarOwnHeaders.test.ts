import { BotClient } from "../src/BotClient.ts"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { BotChatFiles, SendToBot } from "../src/bots/Chat.ts"
import { AnswerBotAsk, BrowserLink } from "../src/BrowserPane.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { CodeMachinesPage } from "../src/CodeMachinesPage.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { AppShell } from "../src/ui/uicontext/components/AppShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: with the sidebar hidden by ⌘B, a page that draws its own header (a Code session, Machines,
// a bot's chat) had no button to bring it back: only ⌘B did. Each leads its header with the one a
// page's bar has (`ShowSidebarButton`), as `PageBar` places it, before the title. The button is
// there whether the sidebar shows or not: it hides it as it shows it, from the same place.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const Pages = Schema.Literals(["session", "no-session", "machines", "chat"])

/** Each page as the app frames it, with the sidebar shown: the button there to hide it. */
const Framed = Html.component({
	name: "Framed",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ page: Pages }),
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
						// a chat's page says what happened in a toast, as the app's frame has them
						ToastProvider(h, {
							props: {},
							view: () =>
								AppShell(h, {
									key: "shell",
									props: {
										ownKeys: undefined,
										label: "Lists",
										title: "App",
										sidebarToggle: false,
										showSidebarAt: "page",
									},
									onEmit: {},
									slots: {
										rail: h.div.children(
											h.a.attrs({ href: "/", "aria-label": "Home" }).children("H"),
										),
										sidebar: h.nav.attrs({ "aria-label": "The list" }).children("list"),
										main:
											h.props.page === "machines"
												? CodeMachinesPage(h, { key: "page", props: {} })
												: h.props.page === "chat"
													? BotChatPage(h, { key: "page", props: { id: CHAT } })
													: CodeSessionPage(h, {
															key: "page",
															props: { id: h.props.page === "session" ? "code_one" : "code_none" },
														}),
									},
								}),
						}),
				}),
		}),
})

/**
 * A board with a session of Bea's on the host, and her chat with her bot; with what a chat's page
 * asks for that the app wires beside the board (`services.ts`), on the same client.
 */
const board = () =>
	Layer.mergeAll(
		SendToBot.layer,
		BrowserLink.layer,
		AnswerBotAsk.layer,
		BotChatFiles.layer.pipe(Layer.provide(BotClient.layer)),
	).pipe(
		Layer.provide(SecureRandom.layerWebCrypto),
		Layer.provideMerge(
			world(
				(board) => {
					board.code.host(
						{
							id: "code_one",
							title: "Fix the login bug",
							prompt: "Fix the login bug",
							model: "sonnet",
						},
						person(BEA, Date.now()),
						"s1",
					)
					board.hosted.make(
						{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
						person(BEA, 3),
						null,
					)
					board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
					board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
				},
				["sonnet"],
			).layer,
		),
	)

/** The door's address, which the server gives and the board does not: none, as in local dev. */
const door = GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: null })))

/** The page's own header row: the first header in the frame's main region, the page's. */
const header = Locator.make("the page's header", (root) => {
	const main = Locator.elements(root).find((node) => node.attrs?.["data-shell-region"] === "main")
	return main === undefined
		? []
		: Locator.elements(main)
				.filter((node) => node.tag === "header")
				.slice(0, 1)
})
const show = Locator.attr("data-shell-sidebar", "").pipe(Locator.inside(header))

describe("a page that draws its own header", () => {
	for (const [page, title] of [
		["session", "Fix the login bug"],
		["no-session", "Session"],
		["machines", "Machines"],
		["chat", "Max"],
	] as const) {
		it(`leads its header with the button that shows and hides the sidebar: ${page}`, async () => {
			await Effect.gen(function* () {
				const play = yield* HtmlPlay.make(Framed, { page })
				yield* play.expect(show).toExist()
				yield* play
					.expect(Locator.text(title, { exact: false }).pipe(Locator.inside(header)))
					.toExist()
				// first in the row, before anything else the header holds: a `div` or `span` that only lays
				// out a line (as the session's title line does on a phone) is not a thing the header holds
				const row = play.root.get(header)
				const button = play.root.get(show)
				const first = Locator.elements(row).find(
					(node) =>
						node !== row && node.tag !== undefined && node.tag !== "span" && node.tag !== "div",
				)
				expect(first).toBe(button)
				// the sidebar shows: the button hides it, and says so once it is pressed
				expect(button.attrs?.["aria-expanded"]).toBe("true")
				yield* play.press("b", { code: "KeyB", meta: true })
				expect(play.root.get(show).attrs?.["aria-expanded"]).toBe("false")
			}).pipe(
				Effect.scoped,
				Effect.provide([board(), door, FetchHttpClient.layer]),
				Effect.runPromise,
			)
		})
	}
})
