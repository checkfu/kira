import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A message's emoji picker has a search field: typing a word finds the emoji by its name
// or a word that goes with it, and picking one reacts.

/** A thread on its page: a channel's messages, or the comments on a doc, a design or a whiteboard. */
const threadOn = (homeType: "channel", home: string) =>
	Html.component({
		name: "ThreadOn",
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
									ThreadPanel(h, {
										key: "thread",
										props: { homeType, home, archived: false },
									}),
							}),
					}),
			}),
	})

const General = threadOn("channel", "c1")

const message = HtmlLocator.role("article", { name: "Bea's message" })
const add = Locator.inside(message, HtmlLocator.role("button", { name: "Add a reaction" }))
const search = HtmlLocator.label("Search emoji")

describe("a message's emoji picker", () => {
	it("finds an emoji by what it is called, or a word that goes with it, and reacts with it", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.click(add)
			yield* page.expect(search).toExist()
			// what is used most is there before a word is typed
			yield* page.expect(HtmlLocator.role("button", { name: "+1" })).toExist()
			yield* page.type(search, "celebrate")
			yield* page.expect(HtmlLocator.role("button", { name: "tada" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "+1" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "tada" }))
			yield* page
				.expect(
					Locator.inside(HtmlLocator.role("group", { name: "Reactions" }), Locator.text("🎉")),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when nothing matches", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.click(add)
			yield* page.type(search, "zzzzqq")
			yield* page.expect(Locator.text("No emoji match “zzzzqq”")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
