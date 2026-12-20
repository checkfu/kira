import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChannelPins } from "../src/ChannelPins.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A channel's pinned messages, from its header: what was kept in view, each opening the channel at it.

const Stage = Html.component({
	name: "PinsStage",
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
							children: [ChannelPins(h, { key: "pins", props: { channel: "c1" } })],
						}),
				}),
		}),
})

describe("a channel's pins", () => {
	it("lists what is pinned there, each a link to its message, and unpins one from the list", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Release is Friday" },
				bea,
				"m1",
			)
			made.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m2")
			made.pins.set("m1", true, bea, "p1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pinned messages" }))
			const list = HtmlLocator.role("list", { name: "Pinned" })
			yield* page.expect(Locator.inside(list, Locator.text("Release is Friday"))).toExist()
			yield* page.expect(Locator.text("Lunch?")).toBeAbsent()
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link")))
				.toHaveAttribute("href", "/chat/c1?thread=m1#message-m1")
			yield* page.click(HtmlLocator.role("button", { name: /^Unpin/u }))
			yield* page
				.expect(Locator.text("Nothing is pinned here. Pin a message from its More menu."))
				.toExist()
			assert.deepStrictEqual(board.pins.list("c1", BEA), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1321): a pinned message that was deleted stayed in the list with its words,
	// while the channel read "This message was deleted."; Undo of the delete lists it again
	it("leaves a deleted message out of the list, and lists it again once it is brought back", async () => {
		const pinned = (restore: boolean) =>
			world((made) => {
				const bea = person(BEA, 2)
				made.channels.create({ id: "c1", title: "general" }, bea, "c1")
				made.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: "Release is Friday" },
					bea,
					"m1",
				)
				made.pins.set("m1", true, bea, "p1")
				made.messages.edit("m1", "archived", false, true, person(BEA, 3), "del")
				if (restore) {
					made.messages.edit("m1", "archived", true, false, person(BEA, 4), "undo")
				}
			}).layer
		const list = HtmlLocator.role("list", { name: "Pinned" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pinned messages" }))
			yield* page.expect(Locator.text("Release is Friday")).toBeAbsent()
			yield* page
				.expect(Locator.text("Nothing is pinned here. Pin a message from its More menu."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(pinned(false)), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pinned messages" }))
			yield* page.expect(Locator.inside(list, Locator.text("Release is Friday"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(pinned(true)), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1156): a pin from an imported writer read by the export's raw id ("U2"),
	// where the channel above names them
	it("names a pinned message's imported writer as the channel does", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			const ben = made.contacts.mirror(
				{ source: "chat", sourceId: "U2", name: "Ben Test" },
				bea,
				"contact:U2",
			)
			made.messages.import(
				{
					id: "m1",
					homeType: "channel",
					home: "c1",
					body: "Old news",
					author: ben.id,
					postedAt: 3,
				},
				bea,
				"m1",
			)
			made.pins.set("m1", true, bea, "p1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Pinned messages" }))
			const list = HtmlLocator.role("list", { name: "Pinned" })
			yield* page.expect(Locator.inside(list, Locator.text("Ben Test"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
