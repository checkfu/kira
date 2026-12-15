import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import type { Session } from "@kira/board/Sessions"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Changes } from "../src/bots/Changes.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { PlainWordsDraft } from "../src/PlainWordsDraft.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// A bot is drawn by its face wherever it is named: over its answers in a chat, on its days of
// changes, and beside the choice of the bot that drafts an automation.

const MAX = `agent_${"d".repeat(32)}`
const REX = `agent_${"e".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

/** Bea's board, with her bot Max made and a chat with it begun. */
const boardOf = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "drop-blue", instructions: "" },
		person(BEA, 3),
		null,
	)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	return board
}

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

const got = (e: CodeEvent) => ({ _tag: "Event", event: e }) as const

const SESSION: Session = {
	bot: MAX,
	client: "Max",
	day: "2026-01-01",
	for: BEA,
	changes: 2,
	standing: 2,
	first: 1,
	last: 2,
	reviewed: false,
	readOutside: null,
}

const face = (state: string) => Locator.attr("data-state", state)

/** The submit row whose face, bot picker and Draft it button stand in that order, side by side. */
const faceThenPickerThenDraft = Locator.make("face, picker, Draft it in one row", (root) =>
	Locator.all(root, Locator.tag("div")).filter((div) => {
		if (div.attrs?.["data-submit-row"] === undefined) {
			return false
		}
		const parts = (div.children ?? [])
			.map((child) => child.tag)
			.filter((tag) => tag === "svg" || tag === "select" || tag === "button")
		return parts.join(" ") === "svg select button"
	}),
)

describe("a bot's face", () => {
	it("is over its answer in a chat: thinking, then working, then at rest once the turn ends", () => {
		const board = boardOf()
		const turn = HtmlLocator.role("article", { name: "Turn: What is stuck?" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", { text: "What is stuck?" }))))
						.expect(Locator.inside(turn, face("thinking")))
						.toExist()
						.loaded("feed", hears(got(event(2, "agent.message", { text: "Nothing is stuck." }))))
						.expect(Locator.inside(turn, face("working")))
						.toExist()
						.loaded("feed", hears(got(event(3, "session.status_idle", { text: "end_turn" }))))
						.loaded("files", [])
						.expect(Locator.inside(turn, face("idle")))
						.toExist()
						.expect(Locator.inside(turn, face("working")))
						.toBeAbsent()
				}),
			),
		)
	})

	it("heads the conversation with the step it is on, from the feed, and rests when the turn ends", () => {
		const board = boardOf()
		const header = Locator.tag("header")
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", { text: "What is stuck?" }))))
						.loaded(
							"feed",
							hears(
								got(event(2, "agent.tool_use", { tool: "browser", toolId: "t1", kind: "other" })),
							),
						)
						.expect(Locator.inside(header, face("working")))
						.toExist()
						.expect(Locator.inside(header, Locator.attr("title", "Using the browser")))
						.toExist()
						.expect(Locator.inside(header, Locator.text("Using the browser")))
						.toExist()
						.loaded("feed", hears(got(event(3, "session.status_idle", { text: "end_turn" }))))
						.loaded("files", [])
						.expect(Locator.inside(header, Locator.attr("title", "Using the browser")))
						.toBeAbsent()
				}),
			),
		)
	})

	// on Bots › Sessions it leads each of its days: BotSessionsList.test.ts, where the list draws its rows
	it("heads the page of one of its days", () => {
		const board = boardOf()
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(Changes, { shows: { _tag: "Session", bot: MAX, day: "2026-01-01" } }),
					(s) => {
						s.loaded("me", ME)
							.loaded("people", [])
							.loaded("bots", [])
							.loaded("projects", [])
							.loaded("hosted", board.hosted.of(BEA))
							.loaded("shared", [])
							.loaded("sessions", [SESSION])
							.loaded("changes", [])
							.expectMount(DialogFrame({}))
							.expect(face("idle"))
							.toHaveCount(1)
					},
				),
			),
		)
	})

	it("stands first in the drafting row, then the choice of bot, then Draft it", () => {
		const board = boardOf()
		board.hosted.make(
			{ id: REX, name: "Rex", emoji: "blob-orange", instructions: "" },
			person(BEA, 8),
			null,
		)
		board.hosted.made(REX, { agent: "host-agent-2", vault: "host-vault-2", keyDigest: "d2" }, 9)
		const bots = board.hosted.of(BEA).map((bot) => ({ ...bot, mayWrite: true }))
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(PlainWordsDraft, { id: "a1", title: "Morning summary", was: 1 }),
					(s) => {
						s.loaded("me", ME)
							.loaded("bots", bots)
							.expect(HtmlLocator.role("combobox", { name: "Bot that drafts it" }))
							.toExist()
							.expect(faceThenPickerThenDraft)
							.toHaveCount(1)
					},
				),
			),
		)
	})

	it("is beside the choice of the bot that drafts an automation, thinking while it is asked", () => {
		const board = boardOf()
		const bots = board.hosted.of(BEA).map((bot) => ({ ...bot, mayWrite: true }))
		Effect.runSync(
			Effect.scoped(
				Effect.map(
					HtmlScene.make(PlainWordsDraft, { id: "a1", title: "Morning summary", was: 1 }),
					(s) => {
						s.loaded("me", ME)
							.loaded("bots", bots)
							.expect(face("idle"))
							.toHaveCount(1)
							.expect(face("thinking"))
							.toBeAbsent()
					},
				),
			),
		)
	})
})
