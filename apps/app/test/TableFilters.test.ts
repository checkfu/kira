import { CHECKED } from "@kira/board/DataTables"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table's filters: a pill for each, kept on the table for everyone.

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
						Toaster(h, {
							children: [
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null },
								}),
							],
						}),
				}),
		}),
})

const SAM = "sam@example.com"

/** Bea, at `at`. */
const bea = (at: number) => person(BEA, at)

/**
 * Three rows over a column of each kind. As made: Write, Record, Book. Each column's order is
 * another, and Book has nothing in its number, date and person cells.
 */
const launch = () =>
	world((board) => {
		board.people.invite(SAM, bea(2))
		board.people.join(SAM, "Sam", person(SAM, 2))
		board.tables.create({ id: "t1", title: "Launch tasks" }, bea(3), "k-t1")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(4), "k-f1")
		board.tables.addField("t1", { id: "f_size", name: "Size", kind: "number" }, bea(5), "k-f2")
		board.tables.addField("t1", { id: "f_due", name: "Due", kind: "date" }, bea(6), "k-f3")
		board.tables.addField(
			"t1",
			{
				id: "f_stage",
				name: "Stage",
				kind: "choice",
				choices: [{ name: "Idea" }, { name: "Doing" }, { name: "Done" }],
			},
			bea(7),
			"k-f4",
		)
		board.tables.addField("t1", { id: "f_owner", name: "Owner", kind: "person" }, bea(8), "k-f5")
		board.tables.addRow(
			{
				id: "r1",
				table: "t1",
				cells: {
					f_name: "Write the post",
					f_size: 3,
					f_due: "2026-12-20",
					f_stage: "Doing",
					f_owner: SAM,
				},
			},
			bea(9),
			"k-r1",
		)
		board.tables.addRow(
			{
				id: "r2",
				table: "t1",
				cells: {
					f_name: "Record the demo",
					f_size: 10,
					f_due: "2026-12-02",
					f_stage: "Done",
					f_owner: BEA,
				},
			},
			bea(10),
			"k-r2",
		)
		board.tables.addRow(
			{ id: "r3", table: "t1", cells: { f_name: "Book the room", f_stage: "Idea" } },
			bea(11),
			"k-r3",
		)
	})

const WRITE = "Write the post"
const RECORD = "Record the demo"
const BOOK = "Book the room"

/** Each row's box that picks it: one a row, in the order the grid shows them ("Select" alone for a row with no title). */
const ROW_PICKS = HtmlLocator.role("checkbox", { name: /^Select(?! all rows$)/u })

/** The rows' titles, top to bottom, as the grid shows them. */
const shownRows = (root: TestHost.TestElement) =>
	Locator.all(root, ROW_PICKS).map((pick) =>
		(HtmlLocator.nameOf(root, pick) ?? "").replace(/^Select ?/u, ""),
	)

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const pill = (column: string) => HtmlLocator.role("group", { name: `${column} filter` })

/** Filter, then a column of its menu. */
const filterBy = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	column: string,
) =>
	Effect.gen(function* () {
		yield* page.click(button("Filter"))
		yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: column }))
	})
/** Another way of asking, from a pill's own menu. */
const ask = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	column: string,
	from: string,
	to: string,
) =>
	Effect.gen(function* () {
		yield* page.click(Locator.inside(pill(column), button(from)))
		yield* page.click(HtmlLocator.role("menuitemradio", { name: to }))
	})

describe("a table's filters", () => {
	// SEEN: "50" typed at once in a new filter's field left "0": the menu leaving drew the page again,
	// and the field was given back what was saved, nothing
	it("keeps the words in its field while the page is drawn again, and saves them when left", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* filterBy(page, "Size")
			const field = HtmlLocator.role("textbox", { name: "Size is" })
			yield* page.type(field, "1")
			yield* page.expect(field).toHaveValue("1")
			// nothing is saved until the field is left
			assert.deepStrictEqual(board.tables.get("t1")?.views[0].filters, [])
			yield* page.change(field, "10")
			yield* page.expect(field).toHaveValue("10")
			assert.deepStrictEqual(shownRows(page.root.container), [RECORD])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps a saved number filter while invalid text is corrected and lets a blank clear it", async () => {
		const { board, layer } = launch()
		const saved = () => board.tables.get("t1")?.views[0].filters
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const rows = () => shownRows(page.root.container)
			const size = HtmlLocator.role("textbox", { name: "Size is" })
			const alert = HtmlLocator.role("alert")
			yield* filterBy(page, "Size")
			yield* page.change(size, "10")
			const before = saved()
			assert.deepStrictEqual(rows(), [RECORD])
			yield* page.type(size, "1O")
			yield* page.change(size, "1O")
			assert.deepStrictEqual(saved(), before)
			assert.deepStrictEqual(rows(), [RECORD])
			yield* page.expect(size).toHaveValue("1O")
			yield* page.expect(size).toHaveAttribute("aria-invalid", "true")
			yield* page.expect(alert).toHaveText("Enter a number to apply this filter.")
			yield* page.change(size, "9007199254740993")
			assert.deepStrictEqual(saved(), before)
			yield* page.expect(alert).toExist()
			yield* page.change(size, "1,250.5")
			assert.strictEqual(saved()?.[0]?.value, 1250.5)
			yield* page.change(size, "3")
			yield* page.expect(alert).toBeAbsent()
			assert.deepStrictEqual(rows(), [WRITE])
			yield* page.change(size, "")
			assert.deepStrictEqual(saved(), [])
			assert.deepStrictEqual(rows(), [WRITE, RECORD, BOOK])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1310): a number column's chip wore the text mark; a column has one mark
	// wherever it is named, the header's
	it("names each column by the mark its header has", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			for (const [column, mark] of [
				["Size", "#"],
				["Name", "Aa"],
				["Due", "◷"],
			] as const) {
				yield* filterBy(page, column)
				yield* page.expect(Locator.inside(pill(column), Locator.text(mark))).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps two filters started in separate tabs on the same column", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const first = yield* HtmlPlay.make(TheTable, {})
			const second = yield* HtmlPlay.make(TheTable, {})
			yield* filterBy(first, "Name")
			yield* filterBy(second, "Name")
			yield* ask(second, "Name", "contains", "doesn't contain")
			yield* first.change(HtmlLocator.role("textbox", { name: "Name contains" }), "m")
			yield* second.change(HtmlLocator.role("textbox", { name: "Name doesn't contain" }), "demo")
			const saved = board.tables.get("t1")?.views[0].filters ?? []
			assert.deepStrictEqual(
				saved.map(({ op, value }) => [op, value]),
				[
					["contains", "m"],
					["notContains", "demo"],
				],
			)
			assert.notStrictEqual(saved[0]?.id, saved[1]?.id)
			const reopened = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(reopened.root.container), [BOOK])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("words in a column: nothing is held back until there are some, then the table keeps them", async () => {
		const { board, layer } = launch()
		const kept = () => board.tables.get("t1")?.views[0].filters
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* filterBy(page, "Name")
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK])
			assert.deepStrictEqual(kept(), [], "a filter with nothing to look for is not the table's")
			yield* page.change(HtmlLocator.role("textbox", { name: "Name contains" }), "the R")
			assert.deepStrictEqual(shownRows(root), [BOOK])
			const id = kept()?.[0]?.id
			assert.isDefined(id)
			assert.deepStrictEqual(kept(), [{ id, field: "f_name", op: "contains", value: "the R" }])
			yield* ask(page, "Name", "contains", "doesn't contain")
			assert.deepStrictEqual(kept(), [{ id, field: "f_name", op: "notContains", value: "the R" }])
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD])
			yield* page.expect(Locator.text("2 of 3 rows")).toExist()
			yield* page.click(button("Remove the name filter"))
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK])
			assert.deepStrictEqual(kept(), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("choices are ticked in the menu, and is empty asks with none", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* filterBy(page, "Stage")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Doing" }))
			assert.deepStrictEqual(shownRows(root), [WRITE])
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Idea" }))
			assert.deepStrictEqual(shownRows(root), [WRITE, BOOK])
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			yield* page
				.expect(Locator.inside(pill("Stage"), button("Change the stage filter: Doing, Idea")))
				.toExist()
			yield* filterBy(page, "Owner")
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			assert.deepStrictEqual(shownRows(root), [WRITE, BOOK], "nobody chosen yet")
			yield* ask(page, "Owner", "is", "is empty")
			assert.deepStrictEqual(shownRows(root), [BOOK], "both filters hold")
			yield* page.click(button("Clear"))
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("the table's own filters hold as the page opens: a number, and a day", async () => {
		const { board, layer } = launch()
		const keep = (id: string, field: string, op: "gt" | "before", value: string | number) =>
			board.tables.changeView(
				"t1",
				{ _tag: "Filtered", view: "first", filter: { id, field, op, value } },
				bea(20),
				`v-${id}`,
			)
		keep("a", "f_size", "gt", 2)
		keep("b", "f_due", "before", "2026-12-10")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [RECORD])
			yield* page
				.expect(Locator.inside(pill("Due"), button(/Due is before: .*Dec 2|10/u)))
				.toExist()
			const size = HtmlLocator.role("textbox", { name: "Size is more than" })
			const before = board.tables.get("t1")?.views[0].filters
			yield* page.change(size, "twenty")
			assert.deepStrictEqual(board.tables.get("t1")?.views[0].filters, before)
			yield* page.expect(size).toHaveValue("twenty")
			yield* page.change(size, "")
			assert.deepStrictEqual(
				board.tables.get("t1")?.views[0].filters.map(({ id }) => id),
				["b"],
			)
			yield* page.change(size, "10")
			assert.deepStrictEqual(shownRows(root), [])
			yield* page.expect(Locator.text("No rows match")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a checkbox is checked or not, and several choices are had any, all or none of", async () => {
		const { board, layer } = launch()
		board.tables.addField("t1", { id: "f_ok", name: "Ready", kind: "checkbox" }, bea(20), "k-ok")
		board.tables.addField(
			"t1",
			{ id: "f_on", name: "Channels", kind: "multi", choices: [{ name: "Mail" }, { name: "Web" }] },
			bea(21),
			"k-on",
		)
		const set = (row: string, field: string, value: string, at: number) =>
			board.tables.setCells(row, { [field]: null }, { [field]: value }, bea(at), `c${at}`)
		set("r1", "f_ok", CHECKED, 22)
		set("r1", "f_on", "Mail\nWeb", 23)
		set("r2", "f_on", "Mail", 24)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* filterBy(page, "Ready")
			assert.deepStrictEqual(shownRows(root), [WRITE])
			yield* ask(page, "Ready", "is checked", "is not checked")
			assert.deepStrictEqual(shownRows(root), [RECORD, BOOK])
			yield* page.click(button("Clear"))
			yield* filterBy(page, "Channels")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Mail" }))
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD])
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Web" }))
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			yield* ask(page, "Channels", "has any of", "has all of")
			assert.deepStrictEqual(shownRows(root), [WRITE])
			yield* ask(page, "Channels", "has all of", "has none of")
			assert.deepStrictEqual(shownRows(root), [BOOK])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a filter that can't be applied holds no row back, says why, and applies again once it can", async () => {
		const { board, layer } = launch()
		const stage = { id: "s", field: "f_stage", op: "is" as const, value: ["Doing"] }
		board.tables.changeView("t1", { _tag: "Filtered", view: "first", filter: stage }, bea(20), "v")
		board.tables.editField("t1", "f_stage", { retired: true }, bea(21), "r")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK])
			const why = Locator.text("not applied: its column is retired")
			yield* page.expect(Locator.inside(pill("Stage"), why)).toExist()
			assert.lengthOf(board.tables.get("t1")?.views[0].filters ?? [], 1)
			yield* page.click(button("Restore Stage"))
			assert.deepStrictEqual(shownRows(root), [WRITE])
			yield* page.expect(why).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("F opens the menu, and a row edited out of a filter stays until the filters change", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* page.press("f")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Size" }))
			yield* page.change(HtmlLocator.role("textbox", { name: "Size is" }), "10")
			assert.deepStrictEqual(shownRows(root), [RECORD])
			yield* page.click(HtmlLocator.role("gridcell", { name: /^10$/u }))
			yield* page.press("Enter")
			const editor = Locator.inside(HtmlLocator.role("grid"), HtmlLocator.role("textbox"))
			yield* page.type(editor, "7")
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r2")?.cells["f_size"], 7)
			assert.deepStrictEqual(shownRows(root), [RECORD])
			yield* page.change(HtmlLocator.role("textbox", { name: "Size is" }), "3")
			assert.deepStrictEqual(shownRows(root), [WRITE])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
