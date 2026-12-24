import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// KIR-672: a bot's answer can be asked for again, and a message written again after a change:
// the service keeps every message, so each goes as a new one, beneath the old.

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

const chatOf = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	board.hosted.stood(CHAT, "idle", 8)
	return board
}

/** The words the page gives its composer to take in, if any: read from the view it drew. */
const givenToBox = (view: unknown): { id: string; text: string } | null => {
	const seen = new Set<unknown>()
	const walk = (node: unknown): { id: string; text: string } | null => {
		if (node === null || typeof node !== "object" || seen.has(node)) {
			return null
		}
		seen.add(node)
		if ("_tag" in node && node._tag === "Child" && "props" in node) {
			const props: unknown = node.props
			if (props !== null && typeof props === "object" && "given" in props) {
				const given: unknown = props.given
				if (given !== null && typeof given === "object" && "id" in given && "text" in given) {
					return { id: String(given.id), text: String(given.text) }
				}
			}
		}
		for (const value of Object.values(node)) {
			const found = walk(value)
			if (found !== null) {
				return found
			}
		}
		return null
	}
	return walk(view)
}

const button = (name: string) => HtmlLocator.role("button", { name })
const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })

describe("a finished answer", () => {
	const scene = (s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof BotChatPage>>>) => {
		const board = chatOf()
		const hears = hearing()
		return s
			.loaded("pins", [])
			.loaded("thinking", false)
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
			.loaded("feed", hears(got(event(4, "user.message", 10, { text: "What is due?" }))))
			.loaded("feed", hears(got(event(5, "agent.message", 12, { text: "Nothing is due." }))))
			.loaded("feed", hears(got(event(6, "session.status_idle", 12, { text: "end_turn" }))))
			.loaded("files", [])
	}

	it("can be asked for again, on the last one only: the same words go as a new message", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					scene(s)
						.expect(button("Ask again"))
						.toExist()
						.click(button("Ask again"))
						.expectExact(SendToBot.make({ id: CHAT, text: "What is due?", files: [] }).pipe(sent))
						.resolve(SendToBot, undefined)
				}),
			),
		)
	})

	it("has its person's message put back in the box to change, on the last turn", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					scene(s)
					assert.isNull(givenToBox(s.view))
					s.click(button("Edit and send again"))
					assert.strictEqual(givenToBox(s.view)?.text, "What is due?")
					// pressed again, the words go in again, under a name of their own
					const first = givenToBox(s.view)?.id
					s.click(button("Edit and send again"))
					assert.notStrictEqual(givenToBox(s.view)?.id, first)
				}),
			),
		)
	})

	// KIR-672: an answer can be quoted in the next message, each line after a mark
	it("can be quoted: its words go in the box, each line marked, ready for a reply", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					scene(s)
					// each answer has its own: the last turn's
					s.click(
						Locator.inside(
							HtmlLocator.label("Turn: What is due?"),
							HtmlLocator.role("button", { name: "Quote in a reply" }),
						),
					)
					assert.strictEqual(givenToBox(s.view)?.text, "> Nothing is due.\n\n")
				}),
			),
		)
	})
})
