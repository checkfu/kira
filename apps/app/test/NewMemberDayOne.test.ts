import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { InboxNotices } from "../src/InboxNotices.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A new member's first day, walked in the harness as a second person (Bea) in a workspace Ada
// started: read a channel, reply in a thread, react, be mentioned, find it in the Inbox, snooze
// it, read it. Not seen in a browser.

const ADA = "ada@example.com"

const Stage = (screen: "chat" | "inbox", channel = "c1") =>
	Html.component({
		name: `Day${screen}${channel}`,
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () =>
									h.div.children(
										LiveIssues(h, { key: "live" }),
										screen === "chat"
											? ChatPage(h, { key: "page", props: { id: channel } })
											: InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
									),
							}),
					}),
			}),
	})

const firstDay = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.channels.create({ id: "c2", title: "launch" }, bea, "c2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Welcome aboard" },
			person(ADA, 3),
			"m1",
		)
	})

describe("a new member's first day", () => {
	it("reads a channel and replies in a thread", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage("chat"), {})
			yield* page.expect(Locator.text("Welcome aboard")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
			const reply = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
			yield* page.type(reply, "Glad to be here")
			yield* page.keydown(reply, "Enter")
			yield* page.expect(Locator.text("Glad to be here")).toExist()
			assert.deepStrictEqual(
				board.messages.thread("channel", "c1").map((m) => [m.parent, m.body, m.author]),
				[
					[null, "Welcome aboard", ADA],
					["m1", "Glad to be here", BEA],
				],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reacts to a message", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage("chat"), {})
			const message = HtmlLocator.role("article", { name: "Ada's message" })
			yield* page.click(
				Locator.inside(message, HtmlLocator.role("button", { name: "Add a reaction" })),
			)
			yield* page.click(HtmlLocator.role("button", { name: "+1" }))
			yield* page
				.expect(
					Locator.inside(HtmlLocator.role("group", { name: "Reactions" }), Locator.text("👍")),
				)
				.toExist()
			assert.deepStrictEqual(
				board.emoji.on(["m1"]).map((e) => [e.emoji, e.members]),
				[["👍", [BEA]]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is mentioned, finds it in the Inbox, snoozes it, then reads it", async () => {
		const { board, layer } = firstDay()
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} can you look at the plan?` },
			person(ADA, 5),
			"m2",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage("inbox"), {})
			const row = HtmlLocator.role("link", { name: /launch/u })
			yield* page.expect(row).toExist()
			yield* page.expect(Locator.text("can you look at the plan?")).toExist()
			// snoozed: gone from the list, counted nowhere, until its time
			yield* page.keydown(row, "s")
			yield* page.click(HtmlLocator.role("button", { name: /Tomorrow/u }))
			yield* page.expect(row).toBeAbsent()
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 0)
			// woken from the Snoozed list, it is there again, unread
			yield* page.click(HtmlLocator.role("button", { name: "Snoozed" }))
			yield* page.click(HtmlLocator.role("button", { name: /Wake/u }))
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("marks a mention read by hand, and unread again", async () => {
		const { board, layer } = firstDay()
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} can you look at the plan?` },
			person(ADA, 5),
			"m2",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage("inbox"), {})
			yield* page.click(HtmlLocator.role("button", { name: /^Mark read: launch/u }))
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 0)
			assert.strictEqual(board.notices.inbox(BEA).entries[0]?.state, "read")
			yield* page.click(HtmlLocator.role("button", { name: /^Mark unread: launch/u }))
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("mentions a teammate by picking them, and it reaches them", async () => {
		const { board, layer } = firstDay()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage("chat"), {})
			const box = Locator.inside(HtmlLocator.label("Message the channel"), Locator.tag("textarea"))
			yield* page.type(box, "hello @Ad")
			yield* page.click(HtmlLocator.role("option", { name: /Ada/u }))
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("")
			assert.strictEqual(board.messages.thread("channel", "c1").at(-1)?.body, `hello @${ADA}`)
			assert.strictEqual(board.notices.inbox(ADA).unread.mention, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
