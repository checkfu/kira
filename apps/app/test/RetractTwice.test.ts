import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { UndoMessageDelete } from "../src/thread/DeletedToast.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a browser: Delete pressed twice in a row (a double click) retracted the message and
// then said "Someone changed this since you last saw it": the second press went out while the
// first was on its way, against what the page showed before it. While one is on its way, another
// press on that message's Delete or Undo is not sent.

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
								UndoMessageDelete(h, { key: "undo-message-delete" }),
								ThreadPanel(h, {
									key: "thread",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
							],
						}),
				}),
		}),
})

describe("Delete pressed twice", () => {
	it("deletes once, and says nothing went wrong", async () => {
		// the board's answer to the first press, held back while the second is pressed
		const asked = { times: 0 }
		const answer = Deferred.makeUnsafe<void, Refused>()
		const hold = Effect.suspend(() => {
			asked.times += 1
			return Deferred.await(answer)
		})
		const { board, layer } = world(
			(made) => {
				const bea = person(BEA, 2)
				made.channels.create({ id: "c1", title: "general" }, bea, "c1")
				made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
			},
			[],
			{ environments: [], vaults: [] },
			null,
			[],
			null,
			null,
			null,
			hold,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			const more = Locator.inside(
				HtmlLocator.role("article", { name: "Bea's message" }),
				HtmlLocator.role("button", { name: "More actions" }),
			)
			const retract = HtmlLocator.role("menuitem", { name: /^Delete/u })
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// picked, and picked again from the menu while the board has not answered the first
			yield* page.click(more)
			yield* page.click(retract)
			yield* page.click(more)
			yield* page.click(retract)
			yield* Deferred.succeed(answer, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toBeAbsent()
			yield* page.expect(Locator.text("changed this")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(asked.times, 1)
		assert.isTrue(board.messages.thread("channel", "c1").find((m) => m.id === "m1")?.archived)
	})

	it("is undone by Undo, which brings its words back", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			const more = Locator.inside(
				HtmlLocator.role("article", { name: "Bea's message" }),
				HtmlLocator.role("button", { name: "More actions" }),
			)
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Delete/u }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.messages.thread("channel", "c1").find((m) => m.id === "m1")?.archived)
	})
})
