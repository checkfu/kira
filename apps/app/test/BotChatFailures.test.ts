import { makeBoard } from "@kira/board/Board"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChatPage, CHAT_FEED_BROKEN } from "../src/bots/ChatPage.ts"
import { RetryBotChat } from "../src/Kira.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"

// What a chat's page says when the host would not start it: why, in the host's words, and a way
// to try again. What a stranger sees on a bad day, so it is said plainly and never left spinning.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const WHY = "The host could not be reached."
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const asked = Command.match({ onSuccess: () => "settled", onFailure: () => "failed" })
const again = HtmlLocator.role("button", { name: "Try again" })

/** A chat whose bot is made, with its start refused by the host or not. */
const chatOf = (failed: boolean) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	if (failed) {
		board.hosted.failChat(CHAT, WHY, 6)
	}
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 7)), bots: board.hosted.of(BEA) }
}

const page = (failed: boolean) => {
	const { chat, bots } = chatOf(failed)
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		// with no run yet there are no files to read
		s.loaded("chat", chat).loaded("bots", bots).loaded("shared", []).loaded("me", ME),
	)
}

describe("a chat the host would not start", () => {
	it("says it is starting while it waits, with nothing to try again", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.expect(Locator.text("Starting Max…")).toExist().expect(again).toBeAbsent()
				}),
			),
		)
	})

	it("says why, in place of a spinner, and asks again when its person says to", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(true), (s) => {
					s.expect(Locator.text(WHY))
						.toExist()
						.expect(Locator.text("Starting Max…"))
						.toBeAbsent()
						.click(again)
						.expectExact(RetryBotChat.make({ id: CHAT }).pipe(asked))
						// a second refusal is said too
						.fail(RetryBotChat, new Refused({ tag: "Unavailable", message: "Still down." }))
						.expect(Locator.text("Still down."))
						.toExist()
				}),
			),
		)
	})
})

// A chat's feed is the same feed a coding session's is, asked for the same way.
describe("a chat's feed", () => {
	const FEED = `bot-chat-feed:${JSON.stringify(CHAT)}`
	const broke = { _tag: "LostFeed", reason: CHAT_FEED_BROKEN } as const

	it("is not asked for while its chat has no run: not one starting, nor one that never got one", () => {
		for (const failed of [false, true]) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(page(failed), (s) => {
						assert.throws(() => s.subscription(FEED, broke), /inactive/u)
					}),
				),
			)
		}
	})

	it("says once that it broke while Kira keeps trying, and stops saying so when it is back", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
		board.hosted.attach(CHAT, "cf_chat", 6)
		const chat = board.hosted.ownChat(CHAT, person(BEA, 7))
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					s.loaded("chat", chat)
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("files", [])
						.loaded("me", ME)
						.subscription(FEED, broke)
						.expect(Locator.text(CHAT_FEED_BROKEN))
						.toExist()
						.subscription(FEED, { _tag: "MendedFeed" })
						.expect(Locator.text(CHAT_FEED_BROKEN))
						.toBeAbsent()
				}),
			),
		)
	})
})
