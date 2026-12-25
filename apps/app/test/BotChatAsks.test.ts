import { person } from "@kira/board/Values"
import { Clock, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { answerWords, ApprovalCards, cameTogether } from "../src/ApprovalCards.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The reference stops at the point that needs its person's yes, and they answer where they asked.
// A bot here holds such a change at the door: its chat shows what it holds for that chat's person,
// answered in the chat, and the bot is told the answer there so it goes on, or goes another way.

const MAX = `agent_${"d".repeat(32)}`
const OTHER = `agent_${"e".repeat(32)}`
const ADA = "ada@example.com"
const CHAT = "chat_0123456789ab"

const held = (id: string, bot: string, forWhom: string, issue: string) => ({
	id,
	bot,
	for: forWhom,
	day: new Date().toISOString().slice(0, 10),
	why: "It archives an issue.",
	held: { command: "IssueArchive", input: JSON.stringify({ issue }), key: `key-${id}` },
	shown: `IssueArchive\nissue: ${issue}`,
})

/** What the chat was asked to tell its bot. */
const told: Array<string> = []

/** A chat's cards, under the toasts the app puts above every page. */
const TheAsks = Html.component({
	name: "TheAsks",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				h.div.children(
					// what listens to the workspace's pulse, as in the app
					LiveIssues(h, { key: "live" }),
					ApprovalCards(h, {
						key: "asks",
						props: { whenNone: null, chat: { id: CHAT, bot: MAX } },
						onEmit: only({
							Answered: ({ tell }) => {
								told.push(tell)
								return undefined
							},
						}),
					}),
				),
		}),
})

const seeded = () => {
	told.length = 0
	const made = world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.hosted.make(
			{ id: OTHER, name: "Otto", emoji: "🦉", instructions: "" },
			person(BEA, 3),
			null,
		)
		const now = Date.now()
		board.approvals.ask(held("appr_mine", MAX, BEA, "KIR-1"), now)
		// another bot's, and one this bot holds for someone else: not this chat's
		board.approvals.ask(held("appr_other_bot", OTHER, BEA, "KIR-2"), now)
		board.approvals.ask(held("appr_other_person", MAX, ADA, "KIR-3"), now)
	})
	return made
}

const file = (id: string, title: string) => ({
	id,
	bot: MAX,
	for: BEA,
	day: new Date().toISOString().slice(0, 10),
	why: "It files more than 20 in a day.",
	held: { command: "IssueFile", input: JSON.stringify({ title }), key: `key-${id}` },
	shown: `IssueFile\ntitle: ${title}`,
})

const press = (name: string) => HtmlLocator.role("button", { name })

const piled = () => {
	const made = seeded()
	for (let n = 1; n <= 14; n += 1) {
		made.board.approvals.ask(file(`appr_f${n}`, `Issue ${n}`), Date.now())
	}
	return made
}

const filesOpen = (board: ReturnType<typeof piled>["board"]) =>
	board.approvals.open(Date.now()).filter((each) => each.command === "IssueFile")

describe("a bot's chat, when it holds a change for its person's yes", () => {
	it("shows only what its bot holds for the person signed in, in plain lines", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAsks, {})
			const asks = HtmlLocator.role("region", { name: "Waiting for your approval" })
			yield* page.expect(asks).toExist()
			// one card: the request shows under its Details once that is pressed
			const details = Locator.inside(asks, HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(details).toHaveCount(1)
			yield* page.click(details)
			yield* page
				.expect(Locator.inside(asks, Locator.text("issue: KIR-1", { exact: false })))
				.toExist()
			yield* page.expect(Locator.text("issue: KIR-2", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("issue: KIR-3", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("denies it there, nothing runs, and its bot is told to go another way", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAsks, {})
			yield* page.click(HtmlLocator.role("button", { name: "Deny" }))
			const now = yield* Clock.currentTimeMillis
			assert.strictEqual(
				board.approvals.list(now, 10).find((each) => each.id === "appr_mine")?.state,
				"denied",
			)
			assert.deepStrictEqual(told, [
				"I said no to your request (Archive an issue: KIR-1): nothing ran. Go another way, or ask me what I'd rather.",
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a yes and what came of it to the bot, so it carries on", () => {
		const { board } = seeded()
		const approval = board.approvals.list(Date.now(), 10).find((each) => each.id === "appr_mine")
		assert.isDefined(approval)
		assert.strictEqual(
			answerWords(approval ?? board.approvals.list(0, 1)[0]!, true, "Archived KIR-1."),
			"I approved your request (Archive an issue: KIR-1). Archived KIR-1. Carry on from there.",
		)
	})

	// The same held command is a card in the Inbox too: answered there first, the chat's card
	// shows it settled at its next read, and the bot is told nothing for it.
	// In this world LiveIssues reads again on any pulse it is sent, so this passes even without the
	// board's beat; ApprovalLife.test.ts pins the beat. In the app the workspace's socket sends a
	// pulse only when its number grows, so without the beat the card would wait for a timed read.
	it("shows one answered in the Inbox as settled, and tells the bot nothing for it", async () => {
		const { board, layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAsks, {})
			const asks = HtmlLocator.role("region", { name: "Waiting for your approval" })
			yield* page.expect(asks).toExist()
			const now = yield* Clock.currentTimeMillis
			board.approvals.settle("appr_mine", "denied", BEA, now, null)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(asks).toBeAbsent()
			assert.deepStrictEqual(told, [])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("tells the bot a yes once, however often the cards are read while it is answered", async () => {
		const { layer, pulse } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAsks, {})
			yield* page.click(HtmlLocator.role("button", { name: "Approve" }))
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(told.length, 1)
			assert.match(told[0] ?? "", /^I approved your request \(Archive an issue: KIR-1\)\. /u)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// The same pile as the inbox's: a bot that files many sends them a few to a call, and each call
	// waits on its own. In its chat they are one card too, with one answer, told to the bot once.
	describe("when it asks for many of one kind at once", () => {
		const card = HtmlLocator.role("region", { name: /^Approval: File 14 issues/u })

		it("shows them as one card beside the other, each named in its Details", async () => {
			const { layer } = piled()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAsks, {})
				yield* page.expect(card).toExist()
				yield* page.expect(HtmlLocator.role("region", { name: /^Approval: /u })).toHaveCount(2)
				yield* page.expect(press("Approve")).toHaveCount(1)
				// said over them, as the last may be scrolled out of sight
				yield* page.expect(Locator.text("15 requests wait for your yes")).toExist()
				yield* page.click(Locator.inside(card, press("Details")))
				yield* page
					.expect(Locator.inside(card, Locator.text("Issue 14", { exact: false })))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

		it("answers them all with one press and tells the bot once, however often they are read", async () => {
			const { board, layer, pulse } = piled()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAsks, {})
				yield* page.click(press("Deny all"))
				yield* pulse
				yield* TestHost.settle
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				yield* page.expect(card).toBeAbsent()
				assert.lengthOf(filesOpen(board), 0)
				assert.deepStrictEqual(told, [
					"I said no to all 14 requests (File 14 issues). 14 denied. Go another way, or ask me what I'd rather.",
				])
				// the archive beside them is another kind, and still waits
				yield* page.expect(press("Approve")).toHaveCount(1)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})

		it("says what came of a yes to all, in one line to the bot", async () => {
			const { board, layer } = piled()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAsks, {})
				yield* page.click(press("Approve all"))
				assert.lengthOf(filesOpen(board), 0)
				assert.lengthOf(told, 1)
				assert.match(told[0] ?? "", /^I approved all 14 requests \(File 14 issues\)\. .*14 /u)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})

		// SEEN: "78 denied." with a card for 24 of them under it, until the list was read again
		it("knows which requests an answer settled, so a list read before it shows none of them", () => {
			const { board } = piled()
			const [first, second] = filesOpen(board)
			assert.isDefined(first)
			assert.isDefined(second)
			const came = cameTogether(
				[first, second].flatMap((each) => each ?? []),
				[
					{ _tag: "Settled", id: "appr_f1", state: "denied", result: null },
					{ _tag: "NotTaken", id: "appr_f2", why: "Try again." },
				],
			)
			assert.deepStrictEqual(came, {
				said: "1 denied, 1 not answered: Try again.",
				well: false,
				settled: ["appr_f1"],
				links: [],
			})
		})

		it("lets one be answered alone, and keeps one card for the others", async () => {
			const { board, layer } = piled()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAsks, {})
				yield* page.click(press("Answer each request"))
				const third = HtmlLocator.role("region", { name: /^Approval: .*Issue 3$/u })
				yield* page.click(Locator.inside(third, press("Deny")))
				assert.lengthOf(filesOpen(board), 13)
				assert.lengthOf(told, 1)
				yield* page
					.expect(HtmlLocator.role("region", { name: /^Approval: File 13 issues/u }))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	})
})
