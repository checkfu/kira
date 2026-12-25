import { makeBoard } from "@kira/board/Board"
import { CARRY_ON } from "@kira/board/CarryOn"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { COMMANDS_LATER } from "../src/TurnNotes.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// What a bot's chat says of the bot while it works and once it rests: "ready for you" only once
// the answer it speaks of is on the page.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`

const event = (
	seq: number,
	type: string,
	second: number,
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: at(second),
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})

const got = (e: CodeEvent) => ({ _tag: "Event", event: e }) as const

/** A chat that has its run, with its board to move it on as the server would. */
const chatOf = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	return board
}

describe('a chat\'s "ready for you"', () => {
	const ready = Locator.text("ready for you")
	const working = Locator.text("working")
	const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })

	it("is not said while the board says the bot works and the feed hasn't heard the message yet", () => {
		const board = chatOf()
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					// a chat just begun: the board says its bot is at work, and its feed has said nothing yet
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.expect(ready)
						.toBeAbsent()
						.expect(working)
						.toExist()
						// its first turn, whole: the answer is on the page, and then it is ready
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
						.loaded("feed", hears(got(event(2, "agent.message", 3, { text: "Nothing is stuck." }))))
						.loaded("feed", hears(got(event(3, "session.status_idle", 3, { text: "end_turn" }))))
						.loaded("files", [])
						.expect(Locator.text("Nothing is stuck."))
						.toExist()
						.expect(ready)
						.toExist()
				}),
			),
		)
	})

	it("waits, after its person sends, for the answer to that message to be on the page", () => {
		const board = chatOf()
		board.hosted.stood(CHAT, "idle", 8)
		const composer = CHAT
		const asks = {
			_tag: "Sent",
			text: "And now?",
			mode: null,
			queued: false,
			files: [],
			request: "r1",
		} as const
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
						.loaded("feed", hears(got(event(2, "agent.message", 3, { text: "Nothing is stuck." }))))
						.loaded("feed", hears(got(event(3, "session.status_idle", 3, { text: "end_turn" }))))
						.loaded("files", [])
						.expect(ready)
						.toExist()
						.childEmit(Composer, composer, asks)
						.expectExact(SendToBot.make({ id: CHAT, text: "And now?", files: [] }).pipe(sent))
						.resolve(SendToBot, undefined)
					// the server has the bot at work at once; its feed tells of the new turn a little later
					board.hosted.stood(CHAT, "working", 10)
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 11)))
						.loaded("costs", [])
						.expect(ready)
						.toBeAbsent()
						.expect(working)
						.toExist()
						.loaded("feed", hears(got(event(4, "user.message", 20, { text: "And now?" }))))
						.loaded("feed", hears(got(event(5, "agent.message", 22, { text: "Still nothing." }))))
						.loaded("feed", hears(got(event(6, "session.status_idle", 22, { text: "end_turn" }))))
						.loaded("files", [])
						.expect(Locator.text("Still nothing."))
						.toExist()
						.expect(ready)
						.toExist()
				}),
			),
		)
	})
})

describe("Stop and send", () => {
	const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })

	it("stops the run before it sends, once words are written while the bot works", () => {
		const board = chatOf()
		board.hosted.stood(CHAT, "working", 8)
		const stopping = {
			_tag: "Sent",
			text: "Never mind, do this instead",
			mode: null,
			queued: true,
			interrupts: true,
			files: [],
			request: "r1",
		} as const
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
						.loaded(
							"feed",
							hears(got(event(2, "agent.tool_use", 3, { tool: "bash", toolId: "t1" }))),
						)
						.loaded("files", [])
						.childEmit(Composer, CHAT, stopping)
						.expectExact(
							SendToBot.make({
								id: CHAT,
								text: "Never mind, do this instead",
								files: [],
								interrupt: true,
							}).pipe(sent),
						)
						.resolve(SendToBot, undefined)
				}),
			),
		)
	})
})

describe("a turn kira carried on at the service's cap", () => {
	it("is a quiet line, not a person's bubble", () => {
		const board = chatOf()
		board.hosted.stood(CHAT, "working", 8)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
						.expect(Locator.text(COMMANDS_LATER))
						.toExist()
						.loaded(
							"feed",
							hears(
								got(
									event(2, "session.error", 2, {
										text: "The harness reached its tool call limit.",
										kind: "tool_limit",
									}),
								),
							),
						)
						.loaded(
							"feed",
							hears(got(event(3, "session.status_idle", 3, { text: "retries_exhausted" }))),
						)
						.loaded("files", [])
						.expect(Locator.text(COMMANDS_LATER))
						.toBeAbsent()
						.expect(Locator.text("Reached the service's limit of 64 steps."))
						.toExist()
						// between two turns it is at work, as the list of bots says
						.expect(Locator.text("ready for you"))
						.toBeAbsent()
						.loaded("feed", hears(got(event(4, "user.message", 4, { text: CARRY_ON }))))
						.loaded("files", [])
						.expect(
							Locator.text("Reached the service's limit of 64 steps, so it went on in a new turn."),
						)
						.toExist()
						.expect(Locator.text("Carried on by itself"))
						.toExist()
						.expect(Locator.text(CARRY_ON))
						.toBeAbsent()
				}),
			),
		)
	})
})

describe("what kira tells a bot by itself", () => {
	it("is a line that opens to the words it sent, and is no bubble of the person's", () => {
		const board = chatOf()
		board.hosted.stood(CHAT, "working", 8)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded(
							"feed",
							hears(
								got(
									event(1, "user.message", 1, {
										text: "kira here, not Bea: Check bot has stopped.",
										kira: { kind: "handed-back", line: "Check bot finished: seven" },
									}),
								),
							),
						)
						.loaded("files", [])
						.expect(HtmlLocator.role("article", { name: "Turn: Check bot finished: seven" }))
						.toExist()
						.expect(Locator.tag("summary"))
						.toHaveText("Check bot finished: seven")
						.expect(Locator.inside(Locator.tag("details"), Locator.tag("p")))
						.toHaveText("kira here, not Bea: Check bot has stopped.")
				}),
			),
		)
	})
})

describe("a message sent while the bot works", () => {
	const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })

	it("is sent as steering or as waiting, as the composer says", () => {
		const board = chatOf()
		board.hosted.stood(CHAT, "working", 8)
		for (const how of ["steer", "queue"] as const) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
						const hears = hearing()
						s.loaded("pins", [])
						s.loaded("thinking", false)
							.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
							.loaded("costs", [])
							.loaded("bots", board.hosted.of(BEA))
							.loaded("shared", [])
							.loaded("approvals", [])
							.loaded("files", [])
							.loaded("me", ME)
							.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
							.loaded(
								"feed",
								hears(got(event(2, "agent.tool_use", 3, { tool: "bash", toolId: "t1" }))),
							)
							.loaded("files", [])
							.childEmit(Composer, CHAT, {
								_tag: "Sent",
								text: "Do it this way",
								mode: null,
								queued: true,
								how,
								files: [],
								request: "r1",
							})
							.expectExact(
								SendToBot.make({ id: CHAT, text: "Do it this way", files: [], how }).pipe(sent),
							)
							.resolve(SendToBot, undefined)
					}),
				),
			)
		}
	})
})

describe("a file its person sent in a chat", () => {
	it("is a card under their words, which opens the file, and its path is not shown", () => {
		const board = chatOf()
		const path = "/mnt/session/uploads/a/check-note.txt"
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded(
							"feed",
							hears(
								got(
									event(1, "user.message", 1, {
										text: "Read this",
										files: [{ name: "check-note.txt", size: 2048, path }],
									}),
								),
							),
						)
						.expect(Locator.text("Read this"))
						.toExist()
						.expect(HtmlLocator.role("link", { name: "Open check-note.txt" }))
						.toHaveAttribute(
							"href",
							`/api/bots/chats/${CHAT}/attached?path=${encodeURIComponent(path)}`,
						)
						.expect(Locator.text(path, { exact: false }))
						.toBeAbsent()
				}),
			),
		)
	})
})

// KIR-835: a picture sent with a message shows itself, small, and opens whole; the placeholder
// text is never shown to a person.
describe("a picture its person sent in a chat", () => {
	const shown = (more: Partial<CodeEvent>) => {
		const board = chatOf()
		return Effect.scoped(
			Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
				const hears = hearing()
				return s
					.loaded("pins", [])
					.loaded("thinking", false)
					.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
					.loaded("costs", [])
					.loaded("bots", board.hosted.of(BEA))
					.loaded("shared", [])
					.loaded("approvals", [])
					.loaded("files", [])
					.loaded("me", ME)
					.loaded("feed", hears(got(event(1, "user.message", 1, more))))
			}),
		)
	}
	const path = "/mnt/session/uploads/a/shot.png"
	const href = `/api/bots/chats/${CHAT}/attached?path=${encodeURIComponent(path)}`

	it("is drawn as the picture, which opens whole, with no placeholder in its place", () => {
		Effect.runSync(
			Effect.map(
				shown({ text: "What is wrong here?", files: [{ name: "shot.png", size: 9000, path }] }),
				(s) =>
					s
						.expect(Locator.text("What is wrong here?"))
						.toExist()
						.expect(HtmlLocator.role("img", { name: "shot.png" }))
						.toHaveAttribute("src", href)
						.expect(HtmlLocator.role("link", { name: "Open shot.png" }))
						.toHaveAttribute("href", href)
						.expect(Locator.text("(a picture)", { exact: false }))
						.toBeAbsent(),
			),
		)
	})

	it("alone, with no words, has no empty bubble over it", () => {
		Effect.runSync(
			Effect.map(shown({ text: "", files: [{ name: "shot.png", size: 9000, path }] }), (s) =>
				s
					.expect(HtmlLocator.role("img", { name: "shot.png" }))
					.toExist()
					.expect(Locator.text("(a picture)", { exact: false }))
					.toBeAbsent(),
			),
		)
	})

	it("sent before pictures were kept, says it was not kept, and never shows the placeholder", () => {
		Effect.runSync(
			Effect.map(shown({ text: "Look", pictures: 1 }), (s) =>
				s
					.expect(
						Locator.text(
							"A picture was sent with this message. It was not kept, so it can't be shown.",
						),
					)
					.toExist()
					.expect(Locator.text("(a picture)", { exact: false }))
					.toBeAbsent(),
			),
		)
	})

	it("is shown after a reload as before: the feed brings it again as the same file", () => {
		for (const _ of [1, 2]) {
			Effect.runSync(
				Effect.map(shown({ text: "Again", files: [{ name: "shot.png", size: 9000, path }] }), (s) =>
					s.expect(HtmlLocator.role("img", { name: "shot.png" })).toExist(),
				),
			)
		}
	})
})
