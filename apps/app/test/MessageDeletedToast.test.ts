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
			yield* page.expect(Locator.text("This message was deleted.")).toExist()
			yield* page.expect(inNotice(Locator.text("Message deleted"))).toExist()
			yield* page.click(inNotice(HtmlLocator.role("button", { name: "Undo" })))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.expect(Locator.text("This message was deleted.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.messages.thread("channel", "c1").find((m) => m.id === "m1")?.archived)
	})
})
