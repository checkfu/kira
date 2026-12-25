import { makeBoard } from "@kira/board/Board"
import type { BudgetStanding } from "@kira/board/BotBudgets"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatPage, pausedWords } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// KIR-1014: a turn that stopped at its spending limit says how the limit stands and where to raise it.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }
const REACHED: BudgetStanding = {
	_tag: "Reached",
	limit: 1_000_000,
	spent: 1_000_000,
	why: "reached",
}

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

const stopped = (own: boolean, standing = REACHED, stop = "budget_reached") => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	board.hosted.stood(CHAT, "idle", 8)
	const hears = hearing()
	const bots = board.hosted.of(BEA)
	return Effect.scoped(
		Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
			s
				.loaded("pins", [])
				.loaded("thinking", false)
				.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
				.loaded("costs", [])
				.loaded("bots", own ? bots : [])
				.loaded("shared", own ? [] : bots)
				.loaded("approvals", [])
				.loaded("files", [])
				.loaded("me", ME)
				.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
				.loaded("feed", hears(got(event(2, "session.status_idle", 4, { text: stop }))))
				.loaded("spend", { month: null, standing, tasks: [] })
				.loaded("files", []),
		),
	)
}

describe("a turn that stopped at its spending limit", () => {
	it("says how the limit stands and links the bot's page, for the bot's own person", () => {
		Effect.runSync(
			Effect.map(stopped(true), (s) =>
				s
					.expect(Locator.text("It stopped at its spending limit.", { exact: false }))
					.toExist()
					// KIR-1019: "spent this month" read as the month's whole, which the bot's page says apart
					.expect(
						Locator.text(
							"$1.00 of its monthly limit of $1.00 is spent, counted since the limit was set.",
							{
								exact: false,
							},
						),
					)
					.toExist()
					.expect(Locator.text("spent this month", { exact: false }))
					.toBeAbsent()
					.expect(HtmlLocator.role("link", { name: "Raise the limit" }))
					.toHaveAttribute("href", `/bots/yours/${MAX}/settings#costs`),
			),
		)
	})

	it("says a higher limit does not let this conversation go on, after a request with no price", () => {
		const unpriced = { ...REACHED, spent: 10, why: "unpriced" } as const
		Effect.runSync(
			Effect.map(stopped(true, unpriced, "budget_unavailable"), (s) =>
				s
					.expect(
						Locator.text(
							"With a monthly limit higher than $1.00, only its other conversations go on.",
							{ exact: false },
						),
					)
					.toExist(),
			),
		)
	})

	it("says who can, with no link, to a teammate it is shared with", () => {
		Effect.runSync(
			Effect.map(stopped(false), (s) =>
				s
					.expect(Locator.text("Only its person can raise the limit.", { exact: false }))
					.toExist()
					.expect(HtmlLocator.role("link", { name: "Raise the limit" }))
					.toBeAbsent(),
			),
		)
	})
})

describe("a paused bot's chat", () => {
	// KIR-1019: it said only that the bot is paused, not where it goes on
	it("says where it goes on: in its settings for its person, by its person for a teammate", () => {
		assert.deepStrictEqual(
			[pausedWords("Max", true), pausedWords("Max", false)],
			[
				"Max is paused. Resume it in its settings.",
				"Max is paused. Only its person can resume it.",
			],
		)
	})
})
