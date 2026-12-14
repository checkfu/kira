import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The docs someone archived, found again: at the foot of Docs' sidebar, folded away, then the
// archived doc's page, which offers Restore. On a real board in memory.

/** Docs' sidebar beside an archived doc's page, as the shell draws them. */
const Shelf = Html.component({
	name: "Shelf",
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
								h.div.children(
									DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: "doc_a" } }),
									DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
								),
						}),
				}),
		}),
})

/** Docs' sidebar beside an archived table's page. */
const TableShelf = Html.component({
	name: "TableShelf",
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
								h.div.children(
									DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: "t1" } }),
									TablePage(h, {
										key: "page",
										props: { id: "t1", layout: null, site: "https://kira.test" },
									}),
								),
						}),
				}),
		}),
})

const shelf = HtmlLocator.role("region", { name: "Archived" })
const toggle = Locator.inside(shelf, HtmlLocator.role("button", { name: "Archived" }))
const shelved = (name: string) => Locator.inside(shelf, HtmlLocator.role("link", { name }))
const listed = (name: string) =>
	Locator.inside(
		HtmlLocator.role("navigation", { name: "Docs" }),
		HtmlLocator.role("link", { name }),
	)

const tables = (name: string) =>
	Locator.inside(HtmlLocator.role("region", { name: "Tables" }), HtmlLocator.role("link", { name }))

describe("archived docs in Docs' sidebar", () => {
	it("lists an archived doc under Archived, and Restore brings it back to the list", async () => {
		const { board, layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			made.docs.create({ id: "doc_b", title: "Notes", text: "" }, person(BEA, 3), "k2")
			made.docs.edit("doc_a", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shelf, {})
			yield* TestHost.settle
			// folded away at first: only its name shows
			yield* page.expect(toggle).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(listed("Plan")).toBeAbsent()
			yield* page.expect(listed("Notes")).toExist()
			yield* page.click(toggle)
			yield* page.expect(toggle).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(shelved("Plan")).toHaveAttribute("href", "/doc/doc_a")
			// a doc that is not archived stays in the list above, not here
			yield* page.expect(shelved("Notes")).toBeAbsent()
			yield* page.expect(Locator.text("This doc is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			assert.isFalse(board.docs.get("doc_a")?.archived)
			yield* TestHost.settle
			// nothing archived now: the list at the foot is gone, and the doc is back above
			yield* page.expect(shelf).toBeAbsent()
			yield* page.expect(listed("Plan")).toExist()
			yield* page.expect(Locator.text("This doc is archived.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lists an archived table there too, and its page's Restore brings it back to Tables", async () => {
		const { board, layer } = world((made) => {
			made.tables.create({ id: "t1", title: "Vendors" }, person(BEA, 2), "k1")
			made.tables.create({ id: "t2", title: "Budget" }, person(BEA, 3), "k2")
			made.tables.edit("t1", "archived", false, true, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableShelf, {})
			yield* TestHost.settle
			yield* page.expect(tables("Budget")).toExist()
			yield* page.expect(tables("Vendors")).toBeAbsent()
			yield* page.click(toggle)
			yield* page.expect(shelved("Vendors")).toHaveAttribute("href", "/table/t1")
			yield* page.expect(shelved("Budget")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
			assert.isFalse(board.tables.get("t1")?.archived)
			yield* page.expect(shelf).toBeAbsent()
			yield* page.expect(tables("Vendors")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("moves a doc archived from its page to Archived at once, and back on Restore", async () => {
		const { layer } = world((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
			made.docs.create({ id: "doc_b", title: "Notes", text: "" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shelf, {})
			yield* TestHost.settle
			yield* page.expect(listed("Plan")).toExist()
			yield* page.expect(shelf).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive doc" }))
			yield* TestHost.settle
			// the page stays on it, and the list has it under Archived
			yield* page.expect(Locator.text("This doc is archived.")).toExist()
			yield* page.click(toggle)
			yield* page.expect(shelved("Plan")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
			yield* page.expect(shelf).toBeAbsent()
			yield* page.expect(listed("Plan")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
