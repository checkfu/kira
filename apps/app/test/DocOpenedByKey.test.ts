import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { OpenedByKey } from "../src/doc/OpenedByKey.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// SEEN: by keys, a doc opened from the docs list left the focus on its link, and its title was a
// Tab past every doc after it. Enter on a doc opens it for writing; a click only shows it.

/** The docs list beside the page of the doc picked: the shell, without the address bar. */
const Docs = Html.component({
	name: "Docs",
	model: Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
	message: Schema.Struct({ shown: Schema.String }),
}).make({
	init: () => ({ shown: null }),
	update: ($, { shown }) => $.evolve({ shown }),
	view: (h, { shown }) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								h.div.children(
									// what the address changing does in the shell
									h.button
										.attrs({ type: "button" })
										.on("click", { shown: "doc_a" })
										.children("Show Plan"),
									DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: shown } }),
									shown !== null &&
										DocPage(h, {
											key: `doc:${shown}`,
											props: { id: shown, site: "https://kira.test" },
										}),
								),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
	})

const title = HtmlLocator.label("Title")
const show = HtmlLocator.role("button", { name: "Show Plan" })

describe("a doc opened from the docs list", () => {
	it("takes the caret in its title when Enter opened it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* TestHost.settle
			yield* page.keydown(HtmlLocator.role("link", { name: "Plan" }), "Enter")
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual([at._tag, at._tag === "Doc" ? at.params.id : null], ["Doc", "doc_a"])
			yield* page.click(show)
			yield* TestHost.settle
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.expect(title).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves focus where it was when it was not Enter that opened it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* TestHost.settle
			yield* page.focus(show)
			yield* page.click(show)
			yield* TestHost.settle
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.expect(show).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// Enter pressed, but another doc's page opened first: the mark is gone, so a later click on the
	// first doc does not take the caret
	it("forgets the doc marked once any other doc's page has asked", () => {
		const taken = Effect.runSync(
			Effect.gen(function* () {
				const opened = yield* OpenedByKey
				opened.mark("doc_a")
				return [opened.take("doc_b"), opened.take("doc_a")]
			}),
		)
		assert.deepStrictEqual(taken, [false, false])
	})

	it("leaves Enter with a modifier to the browser: a new tab is not this page", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Docs, {})
			yield* TestHost.settle
			yield* page.keydown(HtmlLocator.role("link", { name: "Plan" }), "Enter", { meta: true })
			yield* page.expectIgnored()
			yield* page.focus(show)
			yield* page.click(show)
			yield* TestHost.settle
			yield* page.expect(title).toHaveValue("Plan")
			yield* page.expect(show).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
