import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A notice can be put to sleep until later today, tomorrow or next week: it leaves the
// list, waits under Snoozed, and wakes by hand or when something new happens there. Undo (z) takes
// the snooze back.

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

const ADA = "ada@example.com"

const mentioned = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
	})

const row = HtmlLocator.role("link", { name: /general/u })

describe("a row's tools beside the list", () => {
	// SEEN at 1440: three worded tools took the row's room on hover and left "KIR-4" of a title; in the
	// narrow column they are marks, named for those who cannot see them
	it("are marks, not words, so a title keeps its room", async () => {
		const { layer } = mentioned()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(HtmlLocator.role("button", { name: /^Done: general/u })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /Snooze/u })).toExist()
			yield* page.expect(Locator.text("Done")).toBeAbsent()
			yield* page.expect(Locator.text("Snooze")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("snoozing a notice", () => {
	it("takes it out of the list until woken, from the Snoozed list", async () => {
		const { board, layer } = mentioned()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(row).toExist()
			yield* page.keydown(row, "s")
			yield* page.click(HtmlLocator.role("button", { name: /Tomorrow/u }))
			yield* page.expect(row).toBeAbsent()
			const asleep = board.notices.inbox(BEA).entries[0]
			assert.isNumber(asleep?.snoozedUntil)
			yield* page.click(HtmlLocator.role("button", { name: "Snoozed" }))
			yield* page.expect(row).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /Wake/u }))
			assert.isNull(board.notices.inbox(BEA).entries[0]?.snoozedUntil)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is taken back by z, and the notice is as it was", async () => {
		const { board, layer } = mentioned()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.keydown(row, "s")
			yield* page.click(HtmlLocator.role("button", { name: /Later today/u }))
			yield* page.expect(row).toBeAbsent()
			yield* page.press("z")
			yield* page.expect(row).toExist()
			assert.deepStrictEqual(
				[
					board.notices.inbox(BEA).entries[0]?.snoozedUntil,
					board.notices.inbox(BEA).entries[0]?.state,
				],
				[null, "unread"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
