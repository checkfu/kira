import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A doc's page on a real board in memory. A doc is a page: its comments are there once it
// has some, or when asked for.

/** The doc's page as the shell draws it: under the words, the clock and the toasts. */
const TheDoc = Html.component({
	name: "TheDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

const comments = HtmlLocator.role("heading", { name: "Comments" })

describe("a doc's page", () => {
	it("shows no comments part until asked, then a place to write one", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(HtmlLocator.label("Title")).toHaveValue("Plan")
			yield* page.expect(comments).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Comment" }))
			yield* page.expect(comments).toExist()
			yield* page.expect(HtmlLocator.label("Write in the thread")).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("shows the comments a doc has", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "Two lines.\n" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "doc", home: "doc_a", body: "Looks right" },
				person(BEA, 3),
				"k2",
			)
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.expect(Locator.text("Looks right")).toExist()
			yield* page.expect(comments).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})
})
