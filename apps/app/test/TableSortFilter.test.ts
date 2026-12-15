import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { notFiltering, picked, TableFilterMenu } from "../src/table/Filters.ts"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table's rows sorted by a column and narrowed by words, on the page alone: the board's rows
// stay as they are. Each kind of column sorts by its own kind, empties last both ways; the filter
// keeps the rows where any cell holds the words; and an edit or an archive while sorted or
// filtered acts on the row it was meant for.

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

const header = (name: string) => HtmlLocator.role("columnheader", { name: new RegExp(name, "u") })

/** An item of a column's menu, pressed. */
const sortBy = <Model, Msg, Events, Props>(
	page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>,
	column: string,
	item: "Sort ascending" | "Sort descending" | "Clear sort",
) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: `${column} column menu` }))
		yield* page.click(Locator.inside(header(column), HtmlLocator.role("button", { name: item })))
		yield* TestHost.settle
	})

/** The column, its order up, and its order down: empties last both ways. */
const KINDS: ReadonlyArray<
	readonly [
		kind: string,
		column: string,
		ascending: ReadonlyArray<string>,
		descending: ReadonlyArray<string>,
	]
> = [
	["text", "Name", [BOOK, RECORD, WRITE], [WRITE, RECORD, BOOK]],
	// by number, not by its words: 3 before 10
	["number", "Size", [WRITE, RECORD, BOOK], [RECORD, WRITE, BOOK]],
	["date", "Due", [RECORD, WRITE, BOOK], [WRITE, RECORD, BOOK]],
	// by the choices' own order: Idea, Doing, Done
	["choice", "Stage", [BOOK, WRITE, RECORD], [RECORD, WRITE, BOOK]],
	// by the person's name: Bea, Sam
	["person", "Owner", [RECORD, WRITE, BOOK], [WRITE, RECORD, BOOK]],
]

const findBox = HtmlLocator.role("searchbox", { name: "Find rows" })

describe("a table's rows, sorted by a column", () => {
	for (const [kind, column, ascending, descending] of KINDS) {
		it(`a ${kind} column sorts by its ${kind}s both ways, empties last, and Clear sort undoes it`, async () => {
			const { layer } = launch()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheTable, {})
				const root = page.root.container
				yield* TestHost.settle
				assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK], "as made")
				yield* sortBy(page, column, "Sort ascending")
				assert.deepStrictEqual(shownRows(root), ascending, "ascending")
				yield* page.expect(header(column)).toHaveAttributes({ "aria-sort": "ascending" })
				yield* page.expect(Locator.inside(header(column), Locator.text("↑"))).toExist()
				yield* sortBy(page, column, "Sort descending")
				assert.deepStrictEqual(shownRows(root), descending, "descending")
				yield* page.expect(header(column)).toHaveAttributes({ "aria-sort": "descending" })
				yield* page.expect(Locator.inside(header(column), Locator.text("↓"))).toExist()
				yield* sortBy(page, column, "Clear sort")
				assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK], "cleared")
				yield* page.expect(header(column)).toHaveAttributes({ "aria-sort": false })
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

describe("a table's rows, narrowed by words", () => {
	// SEEN: a filter that kept no row said "No rows yet. Add one with New row", as if the table were empty
	it("says no rows match when the words keep none of the rows that are there, and Clear find brings them", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* TestHost.settle
			yield* page.type(findBox, "no row has these words")
			yield* TestHost.settle
			yield* page.expect(Locator.text("No rows match")).toExist()
			yield* page.expect(Locator.text("No rows yet")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Clear find" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("No rows match")).toBeAbsent()
			assert.deepStrictEqual(shownRows(page.root.container), [WRITE, RECORD, BOOK])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Find keeps the rows with the words in any cell, says how many, and clears", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* TestHost.settle
			yield* page.expect(findBox).toBeFocused()
			// words in a title
			yield* page.type(findBox, "the r")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [BOOK])
			yield* page.expect(Locator.text("1 of 3 rows")).toExist()
			// a choice, a person's name: any cell, whatever its case
			yield* page.type(findBox, "doing")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [WRITE])
			yield* page.type(findBox, "bea")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [RECORD])
			yield* page.type(findBox, "nowhere")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [])
			yield* page.expect(Locator.text("0 of 3 rows")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Clear find" }))
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [WRITE, RECORD, BOOK])
			yield* page.expect(findBox).toBeAbsent()
			yield* page.expect(Locator.text("of 3 rows", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a sorted, filtered table acts on the rows it means", () => {
	it("an edit in a sorted, filtered view changes the row edited, and no other", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* sortBy(page, "Size", "Sort descending")
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* page.type(findBox, " the ")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [RECORD, WRITE, BOOK])
			// Doing, Done and demo: the two rows with "do" in a cell, the larger first
			yield* page.type(findBox, "do")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [RECORD, WRITE])
			// the size cell of Record the demo, second in the table as made and first here
			yield* page.click(HtmlLocator.role("gridcell", { name: /^10$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "7")
			yield* page.submit(editor)
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r2")?.cells["f_size"], 7)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
			assert.strictEqual(board.tables.row("r3")?.cells["f_size"], undefined)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Archive with rows picked and then filtered out archives only the picked rows shown", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("checkbox", { name: `Select ${WRITE}` }))
			yield* page.click(HtmlLocator.role("checkbox", { name: `Select ${RECORD}` }))
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* page.type(findBox, "post")
			yield* TestHost.settle
			assert.deepStrictEqual(shownRows(root), [WRITE])
			const bar = HtmlLocator.role("toolbar", { name: "Launch tasks: selected rows" })
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
			yield* TestHost.settle
			assert.isTrue(board.tables.row("r1")?.archived)
			assert.isFalse(board.tables.row("r2")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a row made while filtered stays shown, and takes the caret", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* page.type(findBox, "post")
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* TestHost.settle
			const made = board.tables
				.rows("t1", { take: 50 })
				.rows.filter((row) => !["r1", "r2", "r3"].includes(row.id))
			assert.lengthOf(made, 1, "one row made")
			assert.lengthOf(shownRows(root), 2, "the post and the new row")
			assert.include(shownRows(root), WRITE)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a new filter on a column of words or numbers", () => {
	// SEEN: picking Size put the caret in the new pill, and the closing menu took it back to its
	// button 10 ms later. This test page does not act that out: what is pinned is that the pick says
	// where the caret went, which is what the menu is told by, and that the pill is given it.
	it("says the caret went to its pill, where a day's says the menu only closed", () => {
		const field = (id: string, kind: "number" | "text" | "date") => ({
			id,
			name: id,
			kind,
			choices: [],
			retired: false,
		})
		const of = {
			view: "first",
			filters: [],
			skipped: [],
			fields: [field("size", "number"), field("notes", "text"), field("due", "date")],
		}
		const choosing = { ...notFiltering("first"), menu: TableFilterMenu.Fields({ query: "" }) }
		const menuAfter = (id: string) => picked(of, choosing, id).filtering.menu._tag
		assert.deepStrictEqual(["size", "notes", "due"].map(menuAfter), ["Typing", "Typing", "Closed"])
	})

	it("has the caret in its pill", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /Size/u }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("textbox", { name: "Size is" })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
