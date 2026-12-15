import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { aimedAt } from "../src/doc/Moving.ts"
import { DocsPage } from "../src/DocsPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Docs and tables are one list (KIR-272): no "Tables" heading apart from the docs, one order, and
// one New that offers both. A table made in a doc is drawn under its doc.

/** A doc, a table after it, a doc after that, and a table in the first doc. */
const mixed = () =>
	world((made) => {
		made.docs.create({ id: "top", title: "Handbook", text: "" }, person(BEA, 2), "d1")
		made.tables.create({ id: "t1", title: "Budget" }, person(BEA, 3), "t1")
		made.docs.create({ id: "flat", title: "Notes", text: "" }, person(BEA, 4), "d2")
		made.tables.create({ id: "t2", title: "Vendors", doc: "top" }, person(BEA, 5), "t2")
	})

const staged = (name: string, part: "sidebar" | "page") =>
	Html.component({ name, model: Schema.Struct({}), message: StageMessage }).make({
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
										part === "page" && DocsPage(h, { key: "page", props: { kind: "doc" } }),
										part === "sidebar" &&
											DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: null } }),
									),
							}),
					}),
			}),
	})
const Side = staged("Side", "sidebar")
const Whole = staged("Whole", "page")

const button = (name: string) => HtmlLocator.role("button", { name })
const link = (name: string) => HtmlLocator.role("link", { name })

describe("docs and tables in the sidebar", () => {
	it("are one list, oldest first, a table in a doc under its doc", async () => {
		const { layer } = mixed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Side, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("heading", { name: "Tables" })).toBeAbsent()
			const order = page.root
				.all(
					Locator.inside(
						HtmlLocator.role("navigation", { name: "Docs" }),
						HtmlLocator.role("link"),
					),
				)
				.map((node) => node.attrs?.["href"])
			assert.deepStrictEqual(order, ["/doc/top", "/table/t2", "/table/t1", "/doc/flat"])
			// folded, the doc puts its table away as it does a doc
			yield* page.click(button("Fold Handbook"))
			yield* page.expect(link("Vendors")).toBeAbsent()
			yield* page.expect(link("Budget")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are started from one New, which offers a doc and a table", async () => {
		const { board, layer } = mixed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Side, {})
			yield* page.expect(button("New table")).toBeAbsent()
			yield* page.click(button("New"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Table" }))
			yield* TestHost.settle
			assert.strictEqual(board.tables.list().length, 2)
			yield* page.click(button("New"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Doc" }))
			yield* TestHost.settle
			assert.strictEqual(board.docs.list({ kind: "doc" }).length, 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a doc dropped anywhere on a table to the table's level, never inside it", () => {
		const { board } = mixed()
		board.docs.create({ id: "in", title: "Inner", home: "doc:top" }, person(BEA, 6), "d3")
		const docs = board.docs.list({})
		assert.deepStrictEqual(
			aimedAt(docs, "in", { into: "t1", y: 14, height: 28 }, board.tables.list()),
			{ _tag: "To", place: { home: null, project: null } },
		)
	})
})

describe("docs and tables on Docs' own page", () => {
	it("are one list, newest edit first, each saying which it is", async () => {
		const { layer } = mixed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Whole, {})
			yield* TestHost.settle
			const order = page.root
				.all(Locator.inside(HtmlLocator.role("treegrid"), HtmlLocator.role("link")))
				.map((node) => node.attrs?.["href"])
			assert.deepStrictEqual(order, ["/table/t2", "/doc/flat", "/table/t1", "/doc/top"])
			yield* page.expect(link("Budget")).toExist()
			yield* page.expect(button("New table")).toBeAbsent()
			yield* page.expect(button("New")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
