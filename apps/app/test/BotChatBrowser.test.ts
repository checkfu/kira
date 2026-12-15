import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { WatchBrowser } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// The browser a chat's bot drives: hidden, its link asked for, or shown. One at a time, and the
// page holds a link only while it shows it.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
/** The feed the page follows once the chat has its run: keyed by the chat. */
const FEED = `bot-chat-feed:${JSON.stringify(CHAT)}`
const LINK = "https://live.example/one"
/** The person signed in: the workspace's key prefix comes with them. */
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

/** The ask for a link, with what comes back left aside: a scene matches it by its arguments. */
const asked = Command.match({ onSuccess: () => "got", onFailure: () => "failed" })

const event = (seq: number, tool: string | null): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type: tool === null ? "agent.message" : "agent.tool_use",
	at: "2026-01-01T00:00:00Z",
	text: tool === null ? "Looking." : "open the page",
	tool,
	toolId: null,
	kind: tool === null ? null : "other",
	isError: false,
	tokens: 0,
	change: null,
})

const chatOf = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 7)), bots: board.hosted.of(BEA) }
}

const watch = HtmlLocator.role("button", { name: "Watch the browser" })
const hide = HtmlLocator.role("button", { name: "Hide the browser" })
const opening = HtmlLocator.role("button", { name: "Opening…" })
const frame = Locator.tag("iframe")

const page = () => {
	const { chat, bots } = chatOf()
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		s
			.loaded("chat", chat)
			.loaded("bots", bots)
			.loaded("shared", [])
			.loaded("approvals", [])
			.loaded("files", [])
			.loaded("me", ME),
	)
}

describe("the files a chat's bot made", () => {
	it("show under the chat, each a link that downloads it", () => {
		const { chat, bots } = chatOf()
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					s.loaded("chat", chat)
						.loaded("bots", bots)
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [{ id: "file_1", name: "report.csv", size: 2048 }])
						.loaded("me", ME)
						.expect(HtmlLocator.role("link", { name: "Download report.csv, 2 KB" }))
						.toHaveAttribute("href", `/api/bots/chats/${CHAT}/files/file_1`)
				}),
			),
		)
	})
})

describe("what a chat's bot wrote", () => {
	it("links an issue it names by the workspace's key, and leaves other keys as words", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					s.subscription(FEED, {
						_tag: "GotEvent",
						event: { ...event(1, null), type: "user.message", text: "File it." },
					})
						.subscription(FEED, {
							_tag: "GotEvent",
							event: { ...event(2, null), text: "Filed **KIR-10** for the door. ISO-8601 dates." },
						})
						.expect(HtmlLocator.role("link", { name: "KIR-10" }))
						.toHaveAttribute("href", "/issue/KIR-10")
						// not this workspace's prefix: words, as written
						.expect(HtmlLocator.role("link", { name: "ISO-8601" }))
						.toBeAbsent()
						.expect(Locator.text("ISO-8601 dates.", { exact: false }))
						.toExist()
				}),
			),
		)
	})
})

describe("the browser a chat's bot drives", () => {
	it("is offered only once the bot has used it", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					s.subscription(FEED, { _tag: "GotEvent", event: event(1, null) })
						.expect(watch)
						.toBeAbsent()
						.subscription(FEED, { _tag: "GotEvent", event: event(2, "browser") })
						.expect(watch)
						.toExist()
						.expect(frame)
						.toBeAbsent()
				}),
			),
		)
	})

	it("goes from hidden to asked for to shown, and back to hidden with its link gone", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					s.subscription(FEED, { _tag: "GotEvent", event: event(1, "browser") })
						.click(watch)
						.expectExact(WatchBrowser.make({ id: CHAT }).pipe(asked))
						// asked for: the button waits and says so, and nothing is shown yet
						.expect(opening)
						.toHaveAttribute("disabled", "")
						.expect(frame)
						.toBeAbsent()
						.resolve(WatchBrowser, { url: LINK, expiresAt: "2026-01-01T01:00:00Z" })
						// shown: the browser by its link, and the button hides it
						.expect(frame)
						.toHaveAttribute("src", LINK)
						.expect(watch)
						.toBeAbsent()
						.click(hide)
						.expectNone()
						// hidden again: no frame, and the offer to watch is back
						.expect(frame)
						.toBeAbsent()
						.expect(watch)
						.toExist()
						// watched again, it asks for a new link: the old one was not kept
						.click(watch)
						.expectExact(WatchBrowser.make({ id: CHAT }).pipe(asked))
						.resolve(WatchBrowser, { url: `${LINK}/two`, expiresAt: "2026-01-01T02:00:00Z" })
						.expect(frame)
						.toHaveAttribute("src", `${LINK}/two`)
				}),
			),
		)
	})

	it("says why when its link could not be had, and is hidden again, to be asked for anew", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					s.subscription(FEED, { _tag: "GotEvent", event: event(1, "browser") })
						.click(watch)
						.fail(WatchBrowser, "The browser isn't open any more.")
						.expect(Locator.text("The browser isn't open any more."))
						.toExist()
						.expect(frame)
						.toBeAbsent()
						.expect(watch)
						.toExist()
						// the next ask clears what the last one said
						.click(watch)
						.expect(Locator.text("The browser isn't open any more."))
						.toBeAbsent()
						.expect(opening)
						.toExist()
						.resolve(WatchBrowser, { url: LINK, expiresAt: "2026-01-01T01:00:00Z" })
						.expect(frame)
						.toHaveAttribute("src", LINK)
				}),
			),
		)
	})
})
