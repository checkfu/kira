import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// KIR-834: a reply the model did not give says so in plain words, with the service's own behind a
// line, and a Try again button that sends the same message once more, once.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }
const RAW = "Anthropic returned 404: Connection error.: The model request has already been sent."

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

const board = () => {
	const made = makeBoard(memory())
	made.people.join(BEA, "Bea", person(BEA, 1))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	made.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	made.hosted.attach(CHAT, "run_1", 6)
	made.hosted.stood(CHAT, "idle", 8)
	return made
}

const button = (name: string) => HtmlLocator.role("button", { name })
const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })

/** The chat whose last reply failed with `kind`, as the service says it. */
const failed = (
	s: Effect.Success<ReturnType<typeof HtmlScene.make<typeof BotChatPage>>>,
	kind: string,
) => {
	const made = board()
	const hears = hearing()
	return s
		.loaded("pins", [])
		.loaded("thinking", false)
		.loaded("chat", made.hosted.ownChat(CHAT, person(BEA, 9)))
		.loaded("costs", [])
		.loaded("bots", made.hosted.of(BEA))
		.loaded("shared", [])
		.loaded("approvals", [])
		.loaded("files", [])
		.loaded("me", ME)
		.loaded("feed", hears(got(event(1, "user.message", 1, { text: "What is stuck?" }))))
		.loaded("feed", hears(got(event(2, "session.error", 4, { text: RAW, kind }))))
		.loaded("feed", hears(got(event(3, "session.status_idle", 4, { text: "retries_exhausted" }))))
		.loaded("files", [])
}

describe("a reply the model did not give", () => {
	it("says so in plain words, keeps the service's own behind a line, and offers Try again", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					failed(s, "model_request_failed_error")
						.expect(Locator.text("The model service didn't answer. Try again."))
						.toExist()
						.expect(Locator.tag("summary"))
						.toHaveText("What happened")
						.expect(Locator.text("It had not run a step yet."))
						.toExist()
						.expect(Locator.text(RAW))
						.toExist()
						.expect(button("Try again"))
						.toExist()
						// it is not drawn twice: the footer's button is for an answer that was given
						.expect(button("Ask again"))
						.toBeAbsent()
						.expect(Locator.text("Something went wrong."))
						.toBeAbsent()
				}),
			),
		)
	})

	it("sends the same message again when Try again is pressed", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					failed(s, "model_request_failed_error")
						.click(button("Try again"))
						.expectExact(SendToBot.make({ id: CHAT, text: "What is stuck?", files: [] }).pipe(sent))
						.resolve(SendToBot, undefined)
				}),
			),
		)
	})

	it("is not offered a second time while the message is on its way", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					failed(s, "model_request_failed_error")
						.click(button("Try again"))
						.expectExact(SendToBot.make({ id: CHAT, text: "What is stuck?", files: [] }).pipe(sent))
						// until the feed tells of the message, it is not offered a second time
						.expect(button("Try again"))
						.toBeAbsent()
						.resolve(SendToBot, undefined)
				}),
			),
		)
	})

	it("says what the service said, as it did, for a failure that is not the model's", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					failed(s, "unknown_error")
						.expect(Locator.text("Something went wrong."))
						.toExist()
						.expect(button("Try again"))
						.toBeAbsent()
				}),
			),
		)
	})
})
