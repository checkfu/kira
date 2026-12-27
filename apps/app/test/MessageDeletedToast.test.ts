import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: Delete turned the message into "This message was deleted." and said nothing else:
// the way back was ⌘Z. It says so in a notice with Undo, as an archived issue does.

const General = Html.component({
	name: "General",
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
							children: [
								ThreadPanel(h, {
									key: "thread",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((made) => {
		const bea = person(BEA, 2)
		made.channels.create({ id: "c1", title: "general" }, bea, "c1")
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
	})

const inNotice = (locator: Locator.Locator) =>
	Locator.inside(Locator.attr("data-toast-viewport", ""), locator)

describe("deleting a message", () => {
	it.each([true, false])(
		"offers only a changed draft after remote deletion (changed: %s)",
		async (changed) => {
			const { board, layer, nudge } = seeded()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(General, {})
				yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
				if (changed) {
					yield* page.type(HtmlLocator.label("Message"), "Lunch at noon?")
				}
				board.messages.edit("m1", "archived", false, true, person(BEA, 5), "removed")
				yield* nudge("c1")
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.label("Message")).toBeAbsent()
				const copy = inNotice(HtmlLocator.role("button", { name: "Copy" }))
				if (changed) {
					yield* page.expect(inNotice(Locator.text("Lunch at noon?"))).toExist()
					yield* page.expect(copy).toExist()
				} else {
					yield* page.expect(copy).toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("says so in a notice with Undo, and Undo brings the words back", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			const more = Locator.inside(
				HtmlLocator.role("article", { name: "Bea's message" }),
				HtmlLocator.role("button", { name: "More actions" }),
			)
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Delete/u }))
			yield* TestHost.settle
			// with no replies it goes from the channel: the notice is the way back
			yield* page.expect(HtmlLocator.role("article", { name: "Bea's message" })).toBeAbsent()
			yield* page.expect(Locator.text("This message was deleted.")).toBeAbsent()
			yield* page.expect(inNotice(Locator.text("Message deleted"))).toExist()
			yield* page.click(inNotice(HtmlLocator.role("button", { name: "Undo" })))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.messages.thread("channel", "c1").find((m) => m.id === "m1")?.archived)
	})
})

// SEEN 2026-12-19 (KIR-1363): a deleted message with no replies stayed in the channel as a
// "This message was deleted." row; #roads held four of them in a row
describe("a deleted message in a channel", () => {
	it("is gone with no replies, and keeps its line where a thread hangs off it", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Alone" }, bea, "m1")
			made.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Asked" }, bea, "m2")
			made.messages.post(
				{ id: "m3", homeType: "channel", home: "c1", body: "Answered", parent: "m2" },
				person(BEA, 3),
				"m3",
			)
			made.messages.edit("m1", "archived", false, true, person(BEA, 4), "d1")
			made.messages.edit("m2", "archived", false, true, person(BEA, 5), "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* TestHost.settle
			// one line for the deleted message that holds a reply, none for the one alone
			yield* page.expect(HtmlLocator.role("article", { name: "Bea's message" })).toHaveCount(1)
			yield* page.expect(Locator.text("This message was deleted.")).toHaveCount(1)
			yield* page.expect(Locator.text("1 reply", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
