import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester on live: a doc's Parent picker listed three docs all called "Untitled", with
// nothing to tell them apart. Each row now says, dim beside its title, when that doc last changed.

/** The doc's page as the shell draws it, under the shell's clock. */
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

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

describe("a doc's Parent picker", () => {
	it("says beside each doc's title when it last changed, so two untitled docs differ", async () => {
		const now = Date.now()
		const { layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "" }, person(BEA, now - DAY), "k0")
			made.docs.create(
				{ id: "doc_b", title: "Untitled", text: "" },
				person(BEA, now - 3 * DAY),
				"k1",
			)
			made.docs.create(
				{ id: "doc_c", title: "Untitled", text: "" },
				person(BEA, now - 5 * HOUR),
				"k2",
			)
			made.docs.create(
				{ id: "doc_d", title: "Roadmap", text: "" },
				person(BEA, now - 2 * HOUR),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(HtmlLocator.role("button", { name: "Show details" }))
			yield* page.click(HtmlLocator.role("button", { name: "No parent" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Untitled\s*3d ago$/u })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Untitled\s*5h ago$/u })).toExist()
			// every row, not only the untitled ones
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Roadmap\s*2h ago$/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
