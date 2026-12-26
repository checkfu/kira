import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { HtmlScene } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A machine is not heard while its bot is paused, so the feed of a conversation there never tells
// that the turn it was on was stopped.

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

/** A bot at work in its conversation on Bea's machine, paused in the middle or not. */
const chatOf = (paused: boolean, archived = false) => {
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
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi", main: !archived }, person(BEA, 6))
	board.botMachines.keyed(CHAT, MINI, "k1")
	board.botMachines.placed(CHAT, MINI, 7)
	board.hosted.stood(CHAT, "working", 8)
	if (paused) {
		void board.bots.set(MAX, "paused", true, person(BEA, 9))
	}
	if (archived) {
		board.editChat(CHAT, "archived", false, true, person(BEA, 9), "a1")
	}
	return {
		chat: board.hosted.ownChat(CHAT, person(BEA, 10)),
		bots: board.hosted.of(BEA),
		machines: board.machines.of(BEA),
	}
}

const page = (paused: boolean, online = true, archived = false) => {
	const { chat, bots, machines } = chatOf(paused, archived)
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
			.loaded("files", [])
			.loaded(
				"machines",
				machines.map((each) => ({ ...each, online })),
			)
			.loaded("me", ME)
			.loaded("feed", hears(said(1, "user.message", "Hi"), said(2, "agent.message", "Looking"))),
	)
}

const stopped = Locator.text("Stopped after 1s")
const notKnown = Locator.text("Its computer is away, so how this ended isn't known yet.")
const working = Locator.text("working")

describe("a conversation on a person's machine", () => {
	it("is at work while its turn goes on, and not once its bot is paused", () => {
		Effect.runSync(Effect.scoped(Effect.map(page(false), (s) => void s.expect(working).toExist())))
		Effect.runSync(
			Effect.scoped(Effect.map(page(true), (s) => void s.expect(working).toBeAbsent())),
		)
	})

	it("says that the machine is offline, while it is", () => {
		const away = Locator.text("Studio is offline. Max can't answer until it is back.")
		Effect.runSync(
			Effect.scoped(Effect.map(page(false, false), (s) => void s.expect(away).toExist())),
		)
		Effect.runSync(Effect.scoped(Effect.map(page(false), (s) => void s.expect(away).toBeAbsent())))
	})

	it("does not say a turn was stopped in an archived one, while the machine that knows is offline", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					page(false, false, true),
					(s) => void s.expect(notKnown).toExist().expect(stopped).toBeAbsent(),
				),
			),
		)
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					page(false, true, true),
					(s) => void s.expect(stopped).toExist().expect(notKnown).toBeAbsent(),
				),
			),
		)
	})
})
