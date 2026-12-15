import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Move to… on a doc's own page, on a real board in memory: the docs it can go under are offered
// where its "…" was, and the page says where it went.

/** The doc's page as the shell draws it. */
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
						Toaster(h, {
							children: [
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
							],
						}),
				}),
		}),
})

const more = HtmlLocator.role("button", { name: "More" })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
/** A doc in the list: when it last changed follows its title. */
const listed = (name: RegExp) => HtmlLocator.role("menuitem", { name })

const seeded = () =>
	world((made) => {
		made.docs.create({ id: "top", title: "Handbook" }, person(BEA, 1), "k1")
		made.docs.create({ id: "doc_a", title: "Plan", text: "First." }, person(BEA, 2), "k2")
		made.docs.create({ id: "in", title: "Dates", home: "doc:doc_a" }, person(BEA, 3), "k3")
	})

describe("Move to… on a doc's page", () => {
	it("puts it under the doc picked and says so; not under itself or what is in it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(more)
			yield* page.click(item("Move to…"))
			yield* page.expect(listed(/^Dates/u)).toBeAbsent()
			yield* page.expect(listed(/^Plan/u)).toBeAbsent()
			yield* page.click(listed(/^Handbook/u))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Moved Plan into Handbook")).toExist()
			// its menu is back
			yield* page.click(more)
			yield* page.expect(item("Duplicate")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("doc_a")?.home, "doc:top")
	})
})
