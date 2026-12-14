import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxPage } from "../src/InboxPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on a phone: Done sits beside Mark read on every row, the same size. One tap took a notice
// out of the list, and nothing offered it back: no bar, and no tab lists a done notice.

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
							view: () => InboxPage(h, { key: "inbox", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

const ADA = "ada@example.com"

/** Bea's inbox with a mention in each of two channels: "general" first made, "launch" after. */
const twoNotices = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.channels.create({ id: "c2", title: "launch" }, bea, "c2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
	})

type Board = ReturnType<typeof twoNotices>["board"]
/** Each of Bea's notices that is not done, by its channel's name: what her list shows. */
const listed = (board: Board) =>
	Object.fromEntries(board.notices.inbox(BEA).entries.map((entry) => [entry.title, entry.state]))

/** The Done button of a row. The list is newest first: "launch", then "general". */
const ROWS = ["launch", "general"]
const doneOn = (title: string) =>
	Locator.make(`Done on the row of ${title}`, (root) => {
		const buttons = Locator.all(root, HtmlLocator.role("button", { name: "Done" }))
		// with one row left, its button is the only one
		return buttons.slice(buttons.length === 1 ? 0 : ROWS.indexOf(title)).slice(0, 1)
	})
const undo = HtmlLocator.role("button", { name: "Undo" })

describe("a notice marked done", () => {
	it("is offered back by a bar that names it, and Undo brings it back unread as it was", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(undo).toBeAbsent()
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { launch: "unread" })
			yield* page.expect(Locator.text("Done: general")).toExist()
			yield* page.click(undo)
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { general: "unread", launch: "unread" })
			// taken back, there is nothing left to take back
			yield* page.expect(undo).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("comes back read when it had been read", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(HtmlLocator.role("button", { name: "Mark read: general" }))
			yield* TestHost.settle
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			yield* page.click(undo)
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { general: "read", launch: "unread" })
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("offers back the last one only: a second Done replaces the first", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			yield* page.click(doneOn("launch"))
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), {})
			yield* page.expect(Locator.text("Done: launch")).toExist()
			yield* page.expect(Locator.text("Done: general")).toBeAbsent()
			yield* page.click(undo)
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { launch: "unread" })
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("comes back by the Z key too", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { general: "unread", launch: "unread" })
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
