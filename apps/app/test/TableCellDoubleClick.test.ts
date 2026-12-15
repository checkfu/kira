import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, BEA, world } from "./world.ts"

// SEEN on the stage: a double-click on a table's choice cell that already had the focus opened
// nothing. Its first click opened the cell's menu; its second pressed the menu's trigger, which
// the open cell had become, and that shut it (and the browser sent no dblclick after). The open
// cell is the menu's editor now: pressing it again keeps the menu open, so a double-click leaves
// it open. Escape, a press outside it and a pick still shut it.

/** Table t1's page, as the shell draws it. */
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

/** A table with a name and a team to choose, and one row with no team. */
const crew = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "tbl-Crew" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
		board.tables.addField(
			"t1",
			{ id: "f_team", name: "Team", kind: "choice", choices: [{ name: "Red" }, { name: "Blue" }] },
			person(BEA, 4),
			"k-f2",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "tbl-Ana" } },
			person(BEA, 5),
			"k-r1",
		)
	})

describe("a table's choice cell with the focus", () => {
	it("keeps its menu open when the open cell is pressed again, so a double-click opens it", async () => {
		const { layer } = crew()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const cell = Locator.inside(
				HtmlLocator.role("row", { name: /tbl-Ana/u }),
				Locator.attr("aria-colindex", "3"),
			)
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Team/u })).toExist()
			// the cell takes the focus, then a double-click: its first click opens the menu, its
			// second lands on the open cell, the menu's trigger
			yield* page.click(cell)
			yield* page.click(cell)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Red" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Team:/u }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Red" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
