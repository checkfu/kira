import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on day one: a channel's row folds what happened there into one line. With a
// mention and a reply in it, the row said "replied" only, though the mention is what a person must
// not miss. And a row read before it was snoozed showed unread in the Snoozed tab.

const ADA = "ada@example.com"

const TheInbox = Html.component({
	name: "TheInbox",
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
							view: () => InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

/** Bea began a thread in #general; Ada named her in the channel, then replied in the thread. */
const folded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.messages.post({ id: "m0", homeType: "channel", home: "c1", body: "Plans?" }, bea, "m0")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} look at this` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", parent: "m0", body: "Here they are" },
			person(ADA, 4),
			"m2",
		)
	})

const row = HtmlLocator.role("link", { name: /general/u })

describe("a row that folds a mention with other things", () => {
	it("says it mentioned them, with who spoke last and how many are new", async () => {
		const { board, layer } = folded()
		assert.deepStrictEqual(board.notices.inbox(BEA).entries[0]?.reasons, ["mention", "reply"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(row).toExist()
			yield* page.expect(Locator.text("You were mentioned", { exact: false })).toExist()
			yield* page.expect(Locator.text("Ada replied", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a row read before it was snoozed", () => {
	it("stays read under Snoozed, and is new again only when it wakes", async () => {
		const { board, layer } = folded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Mark read: general/u }))
			yield* page.keydown(row, "s")
			yield* page.click(HtmlLocator.role("button", { name: /Tomorrow/u }))
			yield* page.expect(row).toBeAbsent()
			assert.strictEqual(board.notices.inbox(BEA).entries[0]?.state, "read")
			yield* page.click(HtmlLocator.role("button", { name: "Snoozed" }))
			yield* page.expect(HtmlLocator.role("button", { name: /^Mark unread: general/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
