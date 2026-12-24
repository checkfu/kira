import { makeBoard } from "@kira/board/Board"
import { appliedOf } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// The agent service keeps a conversation's agent as it was made: what its bot changed of skills or model
// since reaches only a conversation begun after. The conversation says so once, and offers the Reset.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

/** Bea's conversation with Max, begun with one skill; Max is then told `now`. */
const made = (now: ReadonlyArray<string>, model = "kimi") => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.heard(MAX, 5, appliedOf(["art_1@1"], "kimi", ""))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(BEA, 6))
	board.hosted.attach(CHAT, "sesn_1", 7)
	board.hosted.heard(MAX, 8, appliedOf(now, model, ""))
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 9)), bots: board.hosted.of(BEA) }
}

const play = (
	now: ReadonlyArray<string>,
	model: string,
	work: (s: Effect.Success<ReturnType<typeof page>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(page(now, model), work)))
const page = (now: ReadonlyArray<string>, model: string) => {
	const { chat, bots } = made(now, model)
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		s
			.loaded("pins", [])
			.loaded("thinking", false)
			.loaded("chat", chat)
			.loaded("costs", [])
			.loaded("bots", bots)
			.loaded("shared", [])
			.loaded("approvals", [])
			.loaded("me", ME)
			.keepPending("feed")
			.keepPending("files"),
	)
}

const LINE = (what: string) =>
	`Changed since this conversation began: ${what}. Start afresh to use it.`

describe("a conversation begun before its bot's skills or model changed", () => {
	it("says what changed, once, with the way to start afresh", () => {
		play(["art_1@1", "art_2@1"], "kimi", (s) => {
			s.expect(Locator.text(LINE("skills"))).toExist()
			s.expect(HtmlLocator.role("button", { name: "Start afresh" })).toExist()
		})
		play(["art_1@1"], "claude", (s) => {
			s.expect(Locator.text(LINE("model"))).toExist()
		})
		play([], "claude", (s) => {
			s.expect(Locator.text(LINE("skills and model"))).toExist()
		})
	})

	it("says nothing when the bot is as it was", () => {
		play(["art_1@1"], "kimi", (s) => {
			s.expect(Locator.text("Changed since this conversation began", { exact: false })).toBeAbsent()
		})
	})
})
