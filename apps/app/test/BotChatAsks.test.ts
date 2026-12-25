import { person } from "@kira/board/Values"
import { Clock, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { answerWords, ApprovalCards } from "../src/ApprovalCards.ts"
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

const held = (id: string, bot: string, forWhom: string, column: string) => ({
	id,
	bot,
	for: forWhom,
	day: new Date().toISOString().slice(0, 10),
	why: "It takes a column off.",
	held: { command: "TableRemoveColumn", input: JSON.stringify({ column }), key: `key-${id}` },
	shown: `Table: Leads\nTakes: the column ${column}`,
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
		board.approvals.ask(held("appr_mine", MAX, BEA, "Size"), now)
		// another bot's, and one this bot holds for someone else: not this chat's
		board.approvals.ask(held("appr_other_bot", OTHER, BEA, "Stage"), now)
		board.approvals.ask(held("appr_other_person", MAX, ADA, "Owner"), now)
	})
	return made
}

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
				.expect(Locator.inside(asks, Locator.text("Takes: the column Size", { exact: false })))
				.toExist()
			yield* page.expect(Locator.text("Takes: the column Stage", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("Takes: the column Owner", { exact: false })).toBeAbsent()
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
				"I said no to your request (Take the column Size in Leads): nothing ran. Go another way, or ask me what I'd rather.",
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a yes and what came of it to the bot, so it carries on", () => {
		const { board } = seeded()
		const approval = board.approvals.list(Date.now(), 10).find((each) => each.id === "appr_mine")
		assert.isDefined(approval)
		assert.strictEqual(
			answerWords(approval ?? board.approvals.list(0, 1)[0]!, true, "Took it off."),
			"I approved your request (Take the column Size in Leads). Took it off. Carry on from there.",
		)
		// SEEN: "when https://example.com changes Carry on from there."
		assert.include(
			answerWords(approval ?? board.approvals.list(0, 1)[0]!, true, "Set the watch"),
			"Set the watch. Carry on from there.",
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
			assert.match(told[0] ?? "", /^I approved your request \(Take the column Size in Leads\)\. /u)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows several of a kind each as its own card, with its own answer", async () => {
		const { board, layer } = seeded()
		const prompts = ["A fox", "An owl", "A hare"]
		for (const prompt of prompts) {
			board.approvals.ask(
				{
					...held(`appr_${prompt}`, MAX, BEA, ""),
					held: { command: "PictureMake", input: JSON.stringify({ prompt }), key: prompt },
					shown: `Costs: $0.20\n\n${prompt}`,
				},
				Date.now(),
			)
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAsks, {})
			yield* page.expect(HtmlLocator.role("region", { name: /^Approval: /u })).toHaveCount(4)
			yield* page.expect(HtmlLocator.role("button", { name: "Approve" })).toHaveCount(4)
			for (const prompt of prompts) {
				yield* page.expect(Locator.text(prompt)).toExist()
			}
			// said over them, as the last may be scrolled out of sight
			yield* page.expect(Locator.text("4 requests wait for your yes")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
