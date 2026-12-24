import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A call the host holds for its person's yes (a connected app's tool set to ask every time) rests the
// turn on it. In a bot's chat the person gives the yes, in the card under the conversation: the page
// does not say that nobody can, and does not call the turn stopped.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const event = (seq: number, type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-01-01T00:00:0${seq}.000Z`,
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})

const got = (each: CodeEvent) => ({ _tag: "Event", event: each }) as const

describe("a held call in a bot's chat", () => {
	it("rests on its person's yes, and does not say nobody can give it", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Look it up" }, person(BEA, 5))
		board.hosted.attach(CHAT, "run_1", 6)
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
						.loaded("feed", hears(got(event(1, "user.message", { text: "Look it up" }))))
						.loaded(
							"feed",
							hears(got(event(2, "agent.tool_use", { text: "{}", tool: "search", toolId: "t1" }))),
						)
						.loaded(
							"feed",
							hears(got(event(3, "session.status_idle", { text: "requires_action" }))),
						)
						.loaded("files", [])
						.expect(Locator.text("nobody here can give", { exact: false }))
						.toBeAbsent()
						.expect(Locator.text("stopped to ask for approval", { exact: false }))
						.toExist()
				}),
			),
		)
	})
})
