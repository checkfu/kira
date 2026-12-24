import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlScene } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { conversationText, ExportConversation, exportName } from "../src/bots/Export.ts"
import { Menu } from "../src/ui/uicontext/components/Menu.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A conversation with a bot, saved as a markdown file from its person's own page.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const event = (
	seq: number,
	type: string,
	text: string,
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: "2026-01-01T09:30:00Z",
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})

const asked = event(1, "user.message", "Sort the report")
const said = [
	asked,
	event(2, "agent.tool_use", "cat keys.txt", { tool: "bash", toolId: "c1", kind: "execute" }),
	event(3, "agent.tool_result", "sk-not-for-a-file", { toolId: "c1" }),
	event(4, "agent.message", "Sorted **by region**."),
	event(5, "session.status_idle", "end_turn"),
	event(6, "user.message", "Thanks"),
]

describe("a conversation as a file", () => {
	it("holds what each said in order, and counts the steps without what they ran or printed", () => {
		assert.strictEqual(
			conversationText("Conversation with Max", "Max", turnsOf(said, null)),
			[
				"# Conversation with Max",
				"## You (2026-01-01 09:30 UTC)",
				"Sort the report",
				"## Max",
				"Sorted **by region**.",
				"_It took 1 step, not included here._",
				"## You (2026-01-01 09:30 UTC)",
				"Thanks",
				"## Max",
				"_It was still at work when this file was made._",
			].join("\n\n") + "\n",
		)
	})

	it("is named by its title, with nothing in it a folder would be read from", () => {
		assert.strictEqual(exportName("Plan 1/2: the week"), "Plan 1-2- the week.md")
		assert.strictEqual(exportName("  "), "Conversation.md")
	})

	it("is saved from the menu once the page has the conversation, and not while its feed is broken", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Sort the report" }, person(BEA, 5))
		board.hosted.attach(CHAT, "run_1", 6)
		const save = { _tag: "RequestedPick", value: "export" } as const
		const saved = ExportConversation.make({
			name: "Conversation with Max.md",
			text: conversationText("Conversation with Max", "Max", turnsOf([asked], null)),
		}).pipe(Command.asNoop)
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", { ...board.hosted.ownChat(CHAT, person(BEA, 7)), main: true })
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("feed", hears({ _tag: "Event", event: asked }))
						.childEmit(Menu, "chat-more", save)
						.expectExact(saved)
						.resolve(ExportConversation, undefined)
						.loaded("feed", hears({ _tag: "Broken" }))
						.childEmit(Menu, "chat-more", save)
				}),
			),
		)
	})
})
