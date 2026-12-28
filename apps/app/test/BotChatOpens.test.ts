import { HtmlCommand } from "effect/ui/html"
import { findIn } from "../src/bots/Find.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// KIR-833: a conversation opens on everything the page has heard, drawn at once: the first frame
// holds every turn, and the newest is the last of them. (What the feed does to make that so is in
// CodeFeed.test: it tells an opening once it has been read.)

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()

const event = (seq: number, type: string, second: number, text = ""): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: at(second),
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
})

/** What the page gives its scroller: the props of the viewport child it drew, found in the view. */
interface Scroller {
	readonly openAt: string | null
	readonly unread: boolean
	readonly unfinished: boolean
}
const viewportOf = (view: unknown): Scroller | undefined => {
	const seen = new Set<unknown>()
	const walk = (node: unknown): Scroller | undefined => {
		if (node === null || typeof node !== "object" || seen.has(node)) {
			return undefined
		}
		seen.add(node)
		if ("_tag" in node && node._tag === "Child" && "props" in node) {
			const props: unknown = node.props
			if (
				props !== null &&
				typeof props === "object" &&
				"label" in props &&
				props.label === "Chat with Max"
			) {
				return {
					openAt: "openAt" in props && typeof props.openAt === "string" ? props.openAt : null,
					unread: "unread" in props,
					unfinished: "unfinished" in props,
				}
			}
		}
		for (const value of Object.values(node)) {
			const found = walk(value)
			if (found !== undefined) {
				return found
			}
		}
		return undefined
	}
	return walk(view)
}

describe("a conversation of many turns", () => {
	it.each([
		[undefined, null, undefined],
		["48", "reply-e46", "e46"],
		["48", null, "missing"],
		["48", "reply-e46", undefined],
		["47", null, undefined],
		["45", null, undefined],
		[undefined, "reply-e43", "e43"],
	] as const)("opens the requested turn or completed reply %s", (reply, openAt, turn) => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Turn 1" }, person(BEA, 5))
		board.hosted.attach(CHAT, "run_1", 6)
		board.hosted.stood(CHAT, "idle", 8)
		const turns = 32
		const all = Array.from({ length: turns }, (_, at) => at + 1).flatMap((turn) => [
			event(turn * 3 - 2, "user.message", turn * 2, `Question ${turn}`),
			...(turn === 15
				? []
				: [event(turn * 3 - 1, "agent.message", turn * 2 + 1, `Answer ${turn}`)]),
			event(turn * 3, "session.status_idle", turn * 2 + 1, "end_turn"),
		])
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT, reply, turn }), (s) => {
					const hears = hearing()
					s.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
						.loaded("pins", [{ chat: CHAT, turn: "e46", title: "Turn 1" }])
						.loaded("thinking", false)
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						// everything the page has heard, in the one telling the feed gives an opening
						.loaded("feed", hears(...all.map((each) => ({ _tag: "Event", event: each }) as const)))
						.expect(Locator.text("Question 1"))
						.toExist()
						.expect(Locator.text("Answer 16"))
						.toExist()
						.expect(Locator.text(`Answer ${turns}`))
						.toExist()
						.loaded("files", [])
					const scroller = viewportOf(s.view)
					assert.isDefined(scroller)
					assert.deepStrictEqual(scroller, { openAt, unread: false, unfinished: false })
					if (turn === "missing") {
						s.expect(Locator.text("This reply is unavailable.")).toExist()
					}
					s.expect(HtmlLocator.role("button", { name: "Unpin reply" })).toExist()
					if (turn === "e43") {
						s.expect(Locator.text("Question 15"))
							.toExist()
							.expect(Locator.text("This reply is unavailable."))
							.toBeAbsent()
					}
					if (reply === undefined && turn === undefined) {
						const button = (name: string) => HtmlLocator.role("button", { name })
						const field = HtmlLocator.role("textbox", { name: "Find in conversation" })
						s.click(button("Find in conversation"))
							.resolve(HtmlCommand.Focus, { found: true })
							.type(field, "answer 16")
						s.expect(Locator.text("1 of 1 in loaded messages")).toExist()
						assert.strictEqual(viewportOf(s.view)?.openAt, "reply-e46")
						s.type(field, "Question ")
						s.click(button("Previous")).resolve(HtmlCommand.ScrollIntoView, { found: true })
						assert.strictEqual(viewportOf(s.view)?.openAt, "reply-e94")
						s.click(button("Next")).resolve(HtmlCommand.ScrollIntoView, { found: true })
						assert.strictEqual(viewportOf(s.view)?.openAt, "reply-e1")
						s.click(button("Close find")).resolve(HtmlCommand.Focus, { found: true })
						assert.isNull(viewportOf(s.view)?.openAt)
					}
				}),
			),
		)
	})
})

it("finds literal repeats across visible formatting and a stream without searching hidden words", () => {
	const events = [
		event(1, "user.message", 1, "hello"),
		event(2, "agent.message", 2, "[look **here**.](https://private.invalid) Look here."),
		event(3, "agent.thinking", 3, "private"),
		event(4, "user.tool_result", 4, "private"),
		event(5, "session.status_idle", 5, "end_turn"),
		event(6, "user.message", 6, "next"),
	]
	const preview = { id: "stream", text: "Look here." }
	const turns = turnsOf(events, preview, undefined, "a bot's chat")
	const find = (query: string) =>
		findIn(
			turns,
			{ events, preview, lost: false, gone: false },
			{ query, turn: "e1", occurrence: 1 },
		)
	assert.isEmpty(find("private").hits)
	assert.isEmpty(find("look here?").hits)
	const result = find("LOOK HERE.")
	assert.deepStrictEqual(
		result.hits.map((hit) => hit.turn),
		["e1", "e1", "e6"],
	)
	assert.strictEqual(result.index, 1)
})
