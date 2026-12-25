import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A conversation on a person's own machine is over once its bot is moved: the machine is not heard
// any more, so its feed never tells that the turn it was on ended.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const MINI = `machine_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const said = (seq: number, type: string, text: string) => {
	const event: CodeEvent = {
		seq,
		id: `e${seq}`,
		type,
		at: `2026-01-01T00:00:0${seq}.000Z`,
		text,
		tool: null,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
		change: null,
	}
	return { _tag: "Event", event } as const
}

/** A bot at work in its conversation on Bea's machine, moved to the agent service in the middle or not. */
const chatOf = (moved: boolean) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(BEA, 2))
	board.machines.saidRunsBots(MINI, true)
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.edit(
		MAX,
		{ engine: { machine: MINI, tool: "claude", name: "Claude" } },
		person(BEA, 5),
	)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi", main: true }, person(BEA, 6))
	board.botMachines.keyed(CHAT, MINI, "k1")
	board.botMachines.placed(CHAT, MINI, 7)
	board.hosted.stood(CHAT, "working", 8)
	if (moved) {
		board.hosted.edit(MAX, { engine: null }, person(BEA, 9))
	}
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 10)), bots: board.hosted.of(BEA) }
}

const page = (moved: boolean) => {
	const { chat, bots } = chatOf(moved)
	const hears = hearing()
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
			.loaded("feed", hears(said(1, "user.message", "Hi"), said(2, "agent.message", "Looking"))),
	)
}

const ENDED = "This conversation ended on Studio, and takes nothing more."
const box = HtmlLocator.role("textbox", { name: "Message Max" })

describe("a conversation on a person's machine", () => {
	it("is at work, with a box to write in, while its bot runs there", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.expect(box)
						.toExist()
						.expect(Locator.text("working"))
						.toExist()
						.expect(Locator.text(ENDED, { exact: false }))
						.toBeAbsent()
				}),
			),
		)
	})

	it("says that it ended once its bot is moved, and is not drawn as at work for ever", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(true), (s) => {
					s.expect(Locator.text(ENDED, { exact: false }))
						.toExist()
						.expect(HtmlLocator.role("link", { name: "Open Max" }))
						.toExist()
						.expect(Locator.text("ended", { exact: true }))
						.toExist()
						.expect(Locator.text("working"))
						.toBeAbsent()
						.expect(box)
						.toBeAbsent()
				}),
			),
		)
	})
})
