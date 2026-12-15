import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on a phone: Done sits beside Mark read on every row, the same size. One tap took a notice
// out of the list, and nothing offered it back: no bar, and no tab lists a done notice.
// SEEN by the owner: the offer, a bar at the foot of the list, stayed there and took its own strip of
// space. It is the kit's toast now, six seconds, held while the pointer or focus is on it; z still
// takes the last Done back after it has gone.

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
						Toaster(h, {
							children: [InboxNotices(h, { key: "inbox", props: { shows: "all", open: null } })],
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

/** The Done button of a row, named for its row as the read toggle beside it is. */
const doneOn = (title: string) => HtmlLocator.role("button", { name: `Done: ${title}` })
const undo = HtmlLocator.role("button", { name: "Undo" })
/** A toast on its way out: the kit marks it as it closes, and takes it from the page when it has faded. */
const leaving = Locator.make("a notice on its way out", (root) =>
	Locator.elements(root).filter((node) => node.attrs?.["data-ending-style"] !== undefined),
)

describe("a notice marked done", () => {
	it("is offered back by a notice that names it, and Undo brings it back unread as it was", async () => {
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
			// taken back, its notice goes with it
			yield* page.expect(leaving).toExist()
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

	it("leaves after six seconds, the list never giving up space for it, and z still takes it back", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Done: general")).toExist()
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			yield* page.expect(leaving).toBeAbsent()
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			yield* page.expect(leaving).toExist()
			// gone from the screen, not from reach
			yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			yield* TestHost.settle
			assert.deepStrictEqual(listed(board), { general: "unread", launch: "unread" })
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("starts the time again with each Done, and a taken-back one leaves with it", async () => {
		const { layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("general"))
			yield* TestHost.settle
			yield* TestClock.adjust("4 seconds")
			yield* page.click(doneOn("launch"))
			yield* TestHost.settle
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			// eight seconds after the first, four after the second: the second's words are still up
			yield* page.expect(Locator.text("Done: launch")).toExist()
			yield* page.expect(Locator.text("Done: general")).toBeAbsent()
			yield* page.expect(leaving).toBeAbsent()
			yield* page.click(undo)
			yield* TestHost.settle
			yield* page.expect(leaving).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
