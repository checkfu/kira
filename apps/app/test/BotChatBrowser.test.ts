import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotChatPage, BROWSER_NOTE, lacksWords } from "../src/bots/ChatPage.ts"
import { FilesButton } from "../src/CodeFiles.ts"
import { Menu } from "../src/ui/uicontext/components/Menu.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// The browser a chat's bot drives: offered once it has used it, shown on request. What the frame and
// the bot's request for its person to take it over draw and do is the shared pane's (BrowserPane.test.ts):
// a scene draws a page without its child components, so here is the page's own part of it.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
/** The person signed in: the workspace's key prefix comes with them. */
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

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

/** What came back of the call `event(seq, …)` made: it went through, or failed with these words. */
const back = (seq: number, failed: string | null = null): CodeEvent => ({
	...event(seq + 100, null),
	type: "agent.tool_result",
	text: failed ?? "Opened.",
	toolId: `e${seq}`,
	isError: failed !== null,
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

const page = () => {
	const { chat, bots } = chatOf()
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		s
			.loaded("pins", [])
			.loaded("thinking", false)
			.loaded("chat", chat)
			.loaded("costs", [])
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
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", chat)
						.loaded("costs", [])
						.loaded("bots", bots)
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [{ id: "file_1", name: "report.csv", size: 2048 }])
						.keepPending("feed")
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
					const hears = hearing()
					s.loaded(
						"feed",
						hears({
							_tag: "Event",
							event: { ...event(1, null), type: "user.message", text: "File it." },
						}),
					)
						.loaded(
							"feed",
							hears({
								_tag: "Event",
								event: {
									...event(2, null),
									text: "Filed **KIR-10** for the door. ISO-8601 dates.",
								},
							}),
						)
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
	it("is offered only once the bot has used it, or asked its person to take it over", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.loaded("feed", hears({ _tag: "Event", event: event(1, null) }))
						.expect(watch)
						.toBeAbsent()
						.loaded("feed", hears({ _tag: "Event", event: event(2, "browser") }))
						.expect(watch)
						.toBeAbsent()
						.loaded("feed", hears({ _tag: "Event", event: back(2) }))
						.expect(watch)
						.toExist()
						.expect(watch)
						.toHaveAttribute("aria-pressed", "false")
				}),
			),
		)
	})

	// SEEN: on an agent service with no browser, the page offered to watch one that never opened
	it("is not offered where the agent service has none, and the page says what it lacks", () => {
		const none = "This deployment has no browser. Tell the user."
		const pages = "This deployment has no Workers AI binding, so web_fetch is not available."
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.loaded("feed", hears({ _tag: "Event", event: event(1, "browser") }))
						.loaded("feed", hears({ _tag: "Event", event: back(1, none) }))
						.loaded("feed", hears({ _tag: "Event", event: event(2, "web_fetch") }))
						.loaded("feed", hears({ _tag: "Event", event: back(2, pages) }))
						.expect(watch)
						.toBeAbsent()
						.expect(Locator.text(BROWSER_NOTE, { exact: false }))
						.toBeAbsent()
						.expect(Locator.text(lacksWords({ browser: true, pages: true }) ?? ""))
						.toExist()
				}),
			),
		)
	})

	it("is shown while watched, and hidden again, the frame asking for its own link each time", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.loaded("feed", hears({ _tag: "Event", event: event(1, "browser") }))
						.loaded("feed", hears({ _tag: "Event", event: back(1) }))
						.click(watch)
						.expect(hide)
						.toHaveAttribute("aria-pressed", "true")
						.expect(watch)
						.toBeAbsent()
						.click(hide)
						.expect(watch)
						.toExist()
						.expect(hide)
						.toBeAbsent()
				}),
			),
		)
	})

	it("is shown at once when the bot asks its person to take it over: the card is there to answer", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.loaded("feed", hears({ _tag: "Event", event: event(1, "browser") }))
						.loaded(
							"feed",
							hears({
								_tag: "Event",
								event: {
									...event(2, "request_browser_handoff"),
									text: JSON.stringify({ instructions: "Sign in to the dashboard" }),
									gate: "asked",
								},
							}),
						)
						.loaded(
							"feed",
							hears({
								_tag: "Event",
								event: { ...event(3, null), type: "session.status_idle", text: "requires_action" },
							}),
						)
						// the page holds one place for the browser and the request over the conversation
						.expect(watch)
						.toExist()
				}),
			),
		)
	})
})

describe("the files and commands beside a chat", () => {
	const commands = { _tag: "RequestedPick", value: "commands" } as const
	const panel = (name: string) => HtmlLocator.role("complementary", { name })

	it("open one at a time, and close again", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.loaded("feed", hears({ _tag: "Event", event: event(1, null) }))
						.childEmit(FilesButton, "files-button", { _tag: "Pressed" })
						.expect(panel("Files"))
						.toExist()
						.childEmit(Menu, "chat-more", commands)
						.expect(panel("Files"))
						.toBeAbsent()
						.expect(panel("Commands"))
						.toExist()
						.click(HtmlLocator.role("button", { name: "Close commands" }))
						.expect(panel("Commands"))
						.toBeAbsent()
				}),
			),
		)
	})

	it("do not say what it ran before the chat's feed has told of anything", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(), (s) => {
					const hears = hearing()
					s.keepPending("feed")
						.childEmit(Menu, "chat-more", commands)
						.expect(Locator.text("Reading what it ran…"))
						.toExist()
						.loaded("feed", hears({ _tag: "Event", event: event(1, null) }))
						.expect(Locator.text("Reading what it ran…"))
						.toBeAbsent()
				}),
			),
		)
	})
})
