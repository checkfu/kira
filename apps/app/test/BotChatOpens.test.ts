import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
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
	readonly openAt: boolean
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
					openAt: "openAt" in props,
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
	it("is drawn whole on its first frame, the newest turn last", () => {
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
			event(turn * 3 - 1, "agent.message", turn * 2 + 1, `Answer ${turn}`),
			event(turn * 3, "session.status_idle", turn * 2 + 1, "end_turn"),
		])
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 9)))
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
					// on that same frame the scroller is given no place to open at (no unread line, no message
					// named) and is a whole conversation, not one read from its middle: it opens on the
					// newest, and follows
					const scroller = viewportOf(s.view)
					assert.isDefined(scroller)
					assert.deepStrictEqual(scroller, { openAt: false, unread: false, unfinished: false })
				}),
			),
		)
	})
})
