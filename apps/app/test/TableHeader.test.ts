import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: an archived table's header lost its More, so Archive and Restore were in different
// places. One rule for a record's header: Copy link as an icon (a table has no star), everything
// else named in one More, Archive or Restore in it, archived or not.

/** Table t1's page as the shell draws it. */
const TheTable = Html.component({
	name: "TheTable",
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
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null, site: "https://kira.test" },
								}),
						}),
				}),
		}),
})

/** The bar's toolbars: "…" beside the breadcrumb, and the link and layout at the end of the bar. */
const header = Locator.make("a table's header toolbars", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.attrs?.["role"] === "toolbar" &&
			["Table", "Table view"].includes(String(node.attrs["aria-label"])),
	),
)
const inHeader = (name: string) => Locator.inside(header, HtmlLocator.role("button", { name }))

describe("a table's header", () => {
	it("is Copy table link and More, and More archives and restores it", async () => {
		const { board, layer } = world((made) => {
			made.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.expect(Locator.inside(header, HtmlLocator.role("button"))).toHaveCount(2)
			yield* page.expect(inHeader("Copy table link")).toExist()
			yield* page.click(inHeader("More"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive table" }))
			yield* TestHost.settle
			assert.isTrue(board.tables.get("t1")?.archived)
			// archived, More is still there and holds Restore
			yield* page.click(inHeader("More"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Restore table" }))
			yield* TestHost.settle
			assert.isFalse(board.tables.get("t1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
