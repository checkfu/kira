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

// SEEN in a browser: a date typed into a table's date cell and Enter pressed kept nothing, and
// the caret stayed in the field. The cell's editor relied on the browser sending its form on
// Enter, and a browser does not send a form from a date field. Enter in the editor now saves
// the cell itself, whatever kind of field it is.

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
									props: { id: "t1", layout: null },
								}),
						}),
				}),
		}),
})

/** A table with a name and a start date, and one row with neither date. */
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
			{ id: "f_start", name: "Start", kind: "date" },
			person(BEA, 4),
			"k-f2",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "tbl-Ana" } },
			person(BEA, 5),
			"k-r1",
		)
	})

describe("a table's date cell", () => {
	it("saves the date typed into it on Enter", async () => {
		const { board, layer } = crew()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Start/u })).toExist()
			// the row's name, then the cell beside it: its start date
			yield* page.click(HtmlLocator.role("rowheader", { name: /tbl-Ana/u }))
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			const editor = HtmlLocator.label("Start")
			yield* page.type(editor, "2026-12-20")
			yield* page.keydown(editor, "Enter")
			assert.isDefined(board.tables.row("r1")?.cells["f_start"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1327): the cell was the browser's own date input; 2026-02-30 typed into it
	// became 60230-02-02, and the refusal quoted that, a date never typed
	it("is typed as words: a day written any way is saved, and one that isn't a day is quoted as typed", async () => {
		const { board, layer } = crew()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Start/u })).toExist()
			yield* page.click(HtmlLocator.role("rowheader", { name: /tbl-Ana/u }))
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			const editor = HtmlLocator.label("Start")
			yield* page.expect(editor).toHaveAttribute("type", "text")
			yield* page.type(editor, "2026-02-30")
			yield* page.keydown(editor, "Enter")
			yield* TestHost.settle
			assert.isUndefined(board.tables.row("r1")?.cells["f_start"])
			yield* page.expect(Locator.text("2026-02-30", { exact: false })).toExist()
			yield* page.expect(Locator.text("60230", { exact: false })).toBeAbsent()
			yield* page.type(editor, "Dec 31 2026")
			yield* page.keydown(editor, "Enter")
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_start"], "2026-12-31")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
