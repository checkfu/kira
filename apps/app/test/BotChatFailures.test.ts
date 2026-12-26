import { makeBoard } from "@kira/board/Board"
import { refusal, Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { SendToBot } from "../src/bots/Chat.ts"
import { BotChatPage, CHAT_FEED_BROKEN, chatGone, notSentToast } from "../src/bots/ChatPage.ts"
import { Composer } from "../src/ui/uicontext/components/Composer.ts"
import { ReadDraft } from "../src/ui/uicontext/components/KeptDraft.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { RetryBotChat, RetryHostedBot } from "../src/Kira.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { NOTHING_HEARD } from "../src/CodeRun.ts"
import { hearing } from "./Hearing.ts"

// What a chat's page says when the host would not start it: why, in the host's words, and a way
// to try again. What a stranger sees on a bad day, so it is said plainly and never left spinning.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const WHY = "The host could not be reached."
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const asked = Command.match({ onSuccess: () => "settled", onFailure: () => "failed" })
const again = HtmlLocator.role("button", { name: "Try again" })

/** A chat whose bot is made, with its start refused by the host or not. */
const chatOf = (failed: boolean, unmade: boolean) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	if (failed) {
		board.hosted.failChat(CHAT, WHY, 6)
	}
	if (unmade) {
		board.hosted.failed(MAX, WHY, 6)
	}
	return { chat: board.hosted.ownChat(CHAT, person(BEA, 7)), bots: board.hosted.of(BEA) }
}

const page = (failed: boolean, unmade = false) => {
	const { chat, bots } = chatOf(failed, unmade)
	return Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) =>
		// with no run yet there are no files to read
		s
			.loaded("pins", [])
			.loaded("thinking", false)
			.loaded("chat", chat)
			.loaded("costs", [])
			.loaded("bots", bots)
			.loaded("shared", [])
			.loaded("approvals", [])
			.loaded("me", ME),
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

	// SEEN after the agent service lost the bot twice within the hour: "Starting Max…", for ever
	it("says why its bot could not be made while it waits for it, and tries the bot again", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false, true), (s) => {
					s.expect(Locator.text(WHY))
						.toExist()
						.expect(Locator.text("Starting Max…"))
						.toBeAbsent()
						.click(again)
						.expectExact(RetryHostedBot.make({ id: MAX }).pipe(asked))
						.resolve(RetryHostedBot, undefined)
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

// A message that did not go is still the person's: the composer keeps its words (it is told the
// send was refused, and why), and the page keeps its files, so sending again sends all of it.
describe("a message to a bot that could not be sent", () => {
	it("keeps its files for the next send, and lets go of them once one is taken", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
		board.hosted.attach(CHAT, "cf_chat", 6)
		const chat = board.hosted.ownChat(CHAT, person(BEA, 7))
		const file = new File(["%PDF"], "report.pdf", { type: "application/pdf" })
		const next = new File(["image"], "next.png", { type: "image/png" })
		const picture = [{ id: "f2", name: next.name, type: next.type, size: next.size, preview: null }]
		const composer = CHAT
		const shown = [
			{ id: "f1", name: "report.pdf", type: "application/pdf", size: 4, preview: null },
		]
		const sends = (request: string) =>
			({
				_tag: "Sent",
				text: "Sum this up",
				mode: null,
				queued: false,
				files: shown,
				request,
			}) as const
		const sent = Command.match({ onSuccess: () => "sent", onFailure: (_: string) => "failed" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", chat)
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.keepPending("feed")
						.childEmit(Composer, composer, {
							_tag: "Attached",
							names: ["report.pdf"],
							files: shown,
							added: [{ id: "f1", file }],
						})
						.childEmit(Composer, composer, sends("r1"))
						.expectExact(
							SendToBot.make({ id: CHAT, text: "Sum this up", files: [file] }).pipe(sent),
						)
						.fail(SendToBot, "Couldn't reach the server.")
						// sent again: the file goes again
						.childEmit(Composer, composer, sends("r2"))
						.expectExact(
							SendToBot.make({ id: CHAT, text: "Sum this up", files: [file] }).pipe(sent),
						)
						.keepPending(SendToBot)
						.childEmit(Composer, composer, {
							_tag: "Attached",
							names: [next.name],
							files: picture,
							retained: ["f1"],
							added: [{ id: "f2", file: next }],
						})
						.resolve(SendToBot, undefined)
						.childEmit(Composer, composer, { ...sends("picture"), text: "", files: picture })
						.expectExact(SendToBot.make({ id: CHAT, text: "", files: [next] }).pipe(sent))
						.resolve(SendToBot, undefined)
						// taken: the next message has no file of the last one's
						.childEmit(Composer, composer, { ...sends("r3"), text: "And this", files: [] })
						.expectExact(SendToBot.make({ id: CHAT, text: "And this", files: [] }).pipe(sent))
						.resolve(SendToBot, undefined)
				}),
			),
		)
	})
})

// A chat's feed is the same feed a coding session's is, asked for the same way.
describe("a chat's feed", () => {
	const broke = { _tag: "Broken" } as const

	it("is not asked for while its chat has no run: not one starting, nor one that never got one", () => {
		for (const failed of [false, true]) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(page(failed), (s) => {
						assert.throws(() => s.loaded("feed", NOTHING_HEARD), /"feed" is disabled/u)
					}),
				),
			)
		}
	})

	it("says once that it broke while kira keeps trying, and stops saying so when it is back", () => {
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
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", chat)
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(broke))
						.expect(Locator.text(CHAT_FEED_BROKEN))
						.toExist()
						.loaded("feed", hears({ _tag: "Mended" }))
						.expect(Locator.text(CHAT_FEED_BROKEN))
						.toBeAbsent()
						// the agent service says it has no such conversation: nothing is being tried
						.loaded("feed", hears(broke, { _tag: "Gone" }))
						.expect(Locator.text(chatGone(false)))
						.toExist()
						.expect(Locator.text(CHAT_FEED_BROKEN))
						.toBeAbsent()
				}),
			),
		)
	})
})

describe("a chat its person can't read any more", () => {
	it("goes from an open page once the board says so, as from one opened now", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.expect(Locator.text("Starting Max…"))
						.toExist()
						// the bot is shared with them no more: what was said is not theirs to read
						.loadFailed("chat", refusal("NotFound"))
						.expect(Locator.text("There's no such chat"))
						.toExist()
						.expect(Locator.text("Starting Max…"))
						.toBeAbsent()
						.resolve(ReadDraft, "")
				}),
			),
		)
	})

	// SEEN as a bot stopped being shared while a teammate wrote to it: Enter, and the words were gone
	// from the page, from what the tab keeps, and from the box once it was shared again
	it("says the words that did not go, with a way to copy them", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.childEmit(Composer, CHAT, {
						_tag: "Sent",
						text: "half written words",
						mode: null,
						queued: false,
						files: [],
						request: "r1",
					})
						// the page hears it first: the box is gone before its send is answered
						.loadFailed("chat", refusal("NotFound"))
						.resolve(ReadDraft, "")
						.fail(SendToBot, "It's gone.")
						.sent(ToastProvider, notSentToast(CHAT, "half written words", []))
				}),
			),
		)
	})

	it("says them where the send is answered first, and the page goes before the box has them", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.childEmit(Composer, CHAT, {
						_tag: "Sent",
						text: "half written words",
						mode: null,
						queued: false,
						files: [],
						request: "r1",
					})
						.fail(SendToBot, "It's gone.")
						.loadFailed("chat", refusal("NotFound"))
						.resolve(ReadDraft, "")
						.sent(ToastProvider, notSentToast(CHAT, "half written words", []))
				}),
			),
		)
	})

	it("says the words still in its box too", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.loadFailed("chat", refusal("NotFound"))
						.resolve(ReadDraft, "half written words")
						.sent(ToastProvider, notSentToast(CHAT, "half written words", []))
				}),
			),
		)
	})

	it("names a file picked for it, with words beside it or none", () => {
		const file = new File(["a small note"], "note.txt")
		for (const words of ["half written words", ""]) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(page(false), (s) => {
						s.childEmit(Composer, CHAT, {
							_tag: "Attached",
							names: ["note.txt"],
							files: [{ id: "f1", name: "note.txt", type: "text/plain", size: 12, preview: null }],
							added: [{ id: "f1", file }],
						})
							.loadFailed("chat", refusal("NotFound"))
							.resolve(ReadDraft, words)
							.sent(ToastProvider, notSentToast(CHAT, words, ["note.txt"]))
					}),
				),
			)
		}
	})

	it("stays while kira only can't be reached", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(page(false), (s) => {
					s.loadFailed("chat", refusal("Unavailable"))
						.expect(Locator.text("Starting Max…"))
						.toExist()
						.expect(Locator.text("There's no such chat"))
						.toBeAbsent()
				}),
			),
		)
	})
})
