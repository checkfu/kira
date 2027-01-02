import { CHECKED } from "@kira/board/DataTables"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { RowPage } from "../src/RowPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A row's own page on a real board in memory: its cells under its table's fields, its history in
// the fields' names as they are now, its thread, and a change put back.

const TheRow = Html.component({
	name: "TheRow",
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
							view: () => RowPage(h, { key: "page", props: { id: "r1" } }),
						}),
				}),
		}),
})

/** The row's title, written in place: a heading that is its own editor. */
const titled = (name: string) => HtmlLocator.role("heading", { name: `Title: ${name}. Edit` })

const launch = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
		board.tables.addField(
			"t1",
			{ id: "f_size", name: "Size", kind: "number" },
			person(BEA, 4),
			"k-f2",
		)
		board.tables.addField(
			"t1",
			{ id: "f_note", name: "Note", kind: "text" },
			person(BEA, 5),
			"k-f3",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_size: 3 } },
			person(BEA, 6),
			"k-r1",
		)
		board.tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(BEA, 7), "k-c1")
		board.tables.setCells("r1", { f_note: null }, { f_note: "draft" }, person(BEA, 8), "k-c2")
		// renamed and retired since: the history names it as it is now
		board.tables.editField("t1", "f_size", { name: "Points" }, person(BEA, 9), "k-f4")
		board.tables.editField("t1", "f_note", { retired: true }, person(BEA, 10), "k-f5")
	})

describe("a row's page", () => {
	it("lists the docs on it, which no other list does", async () => {
		const { board, layer } = launch()
		board.docs.create({ id: "d1", title: "Its notes", home: "row:r1" }, person(BEA, 11), "k-d1")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Its notes" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.docs.list({}), [])
	})

	it("shows its cells and its history, has a thread, and puts a change back", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(titled("Write the post")).toExist()
			// each live field and its cell, the fields under their names as they are now
			// each live field and its cell, but not a retired field's
			yield* page.expect(HtmlLocator.label("Cells")).toHaveText("Cells⌄Points5")
			yield* page.expect(Locator.text("changed Points from 3 to 5")).toExist()
			yield* page.expect(Locator.text("set Note (retired) to draft")).toExist()

			// a thread to write in, as any record's
			yield* page.expect(HtmlLocator.label("Leave a comment")).toExist()

			yield* page.click(HtmlLocator.role("button", { name: "Undo: changed Points from 3 to 5" }))
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN (KIR-1296): a text cell that went to or from "" read "cleared Note (was )" and "set Note to "
	it("reads a line of history that holds no words as the cell going empty or filled", async () => {
		const { board, layer } = world((made) => {
			made.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			made.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			made.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(BEA, 6),
				"k-r1",
			)
		})
		board.records.editParts(
			"row",
			"r1",
			"cells",
			JSON.stringify({ f_name: "" }),
			JSON.stringify({ f_name: "Write the post" }),
			JSON.stringify({ f_name: "" }),
			person(BEA, 20),
			"k-legacy",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(Locator.text("cleared Name (was Write the post)")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN on the stage: a row's page showed its date as 2026-12-20, where its table shows Dec 20.
	it("shows a date the way its table does", async () => {
		const { board, layer } = launch()
		board.tables.addField(
			"t1",
			{ id: "f_start", name: "Start", kind: "date" },
			person(BEA, 11),
			"k-f6",
		)
		board.tables.setCells(
			"r1",
			{ f_start: null },
			// of this year: a date of another is shown with its year
			{ f_start: `${new Date().getFullYear()}-12-20` },
			person(BEA, 12),
			"k-c3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(HtmlLocator.label("Cells")).toHaveText("Cells⌄Points5StartDec 20")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the tab by the row, then its table", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(titled("Write the post")).toExist()
			assert.strictEqual(page.root.head().title, "Write the post · Launch tasks")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names an unnamed row's tab Untitled, then its table", async () => {
		const { board, layer } = launch()
		board.tables.setCells(
			"r1",
			{ f_name: "Write the post" },
			{ f_name: null },
			person(BEA, 30),
			"k-c3",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(titled("Untitled row")).toExist()
			assert.strictEqual(page.root.head().title, "Untitled · Launch tasks")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers cell undo only after restoring the archived row", async () => {
		const { board, layer } = launch()
		board.tables.editRow("r1", "archived", false, true, person(BEA, 21), "k-a")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			const cell = HtmlLocator.role("button", { name: "Undo: changed Points from 3 to 5" })
			yield* page.expect(Locator.text("changed Points from 3 to 5")).toExist()
			yield* page.expect(cell).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Undo: archived the row" }))
			assert.strictEqual(board.tables.row("r1")?.archived, false)
			yield* page.click(cell)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the document to restore when a row inherits its archive state", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "plan", title: "Launch plan" }, person(BEA, 1), "doc")
			board.tables.create({ id: "t1", title: "Tasks", doc: "plan" }, person(BEA, 2), "table")
			board.tables.addField(
				"t1",
				{ id: "name", name: "Name", kind: "text" },
				person(BEA, 3),
				"field",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { name: "Review" } },
				person(BEA, 4),
				"row",
			)
			board.docs.edit("plan", "archived", false, true, person(BEA, 5), "archive")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page
				.expect(
					Locator.text(
						"It came with the archived doc Launch plan: restore that one to bring it back.",
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps existing comments readable with the table archived but closes the composer", async () => {
		const { board, layer } = launch()
		board.messages.post(
			{ id: "m1", homeType: "row", home: "r1", body: "Ship it Friday" },
			person(BEA, 20),
			"k-m1",
		)
		board.tables.edit("t1", "archived", false, true, person(BEA, 21), "k-a")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(Locator.text("Ship it Friday")).toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Leave a comment" })).toBeDisabled()
			yield* page.expect(Locator.text("This table is archived.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads an archived row's thread, and its composer is shut and says why", async () => {
		const { board, layer } = launch()
		board.messages.post(
			{ id: "m1", homeType: "row", home: "r1", body: "Ship it Friday" },
			person(BEA, 20),
			"k-m1",
		)
		board.tables.editRow("r1", "archived", false, true, person(BEA, 21), "k-a")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(Locator.text("This row is archived.")).toExist()
			yield* page.expect(Locator.text("Ship it Friday")).toExist()
			// the composer is there, shut, and says why
			yield* page.expect(HtmlLocator.role("combobox", { name: "Leave a comment" })).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("archives the row from More, says so, and Restore brings it back", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(titled("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive row" }))
			// the page says so, and the board has it archived
			assert.strictEqual(board.tables.row("r1")?.archived, true)
			yield* page.expect(Locator.text("This row is archived.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			assert.strictEqual(board.tables.row("r1")?.archived, false)
			yield* page.expect(Locator.text("This row is archived.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// what one wrote on a row follows it; More holds Follow, as an issue's does, to stop
	it("follows the row from More, and stops", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Subscribed" }))
			assert.isTrue(board.notices.following(BEA, "row", "r1"))
			// a checkbox keeps the menu open: pressed again, it stops
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Subscribed" }))
			assert.isFalse(board.notices.following(BEA, "row", "r1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// one rule for a record's header: More, archived or not, holds Archive or Restore
	it("keeps More in its header when archived, and Restore row there restores it", async () => {
		const { board, layer } = launch()
		const header = HtmlLocator.role("toolbar", { name: "Row" })
		const more = Locator.inside(header, HtmlLocator.role("button", { name: "More" }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(titled("Write the post")).toExist()
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive row" }))
			assert.strictEqual(board.tables.row("r1")?.archived, true)
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Restore row" }))
			assert.strictEqual(board.tables.row("r1")?.archived, false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when there's no such row", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			yield* page.expect(Locator.text("There's no such row")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1103: its cells took no change; they take the grid's own pickers, and the title is written in place
	it("sets a choice and a check with the grid's pickers, and renames it in place", async () => {
		const { board, layer } = launch()
		board.tables.addField(
			"t1",
			{
				id: "f_stage",
				name: "Stage",
				kind: "choice",
				choices: [{ name: "Lead" }, { name: "Won" }],
			},
			person(BEA, 11),
			"k-f6",
		)
		board.tables.addField(
			"t1",
			{ id: "f_ok", name: "Ok", kind: "checkbox" },
			person(BEA, 12),
			"k-f7",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRow, {})
			const cells = HtmlLocator.label("Cells")
			yield* page.click(Locator.inside(cells, HtmlLocator.role("button", { name: /^Stage/u })))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Won" }))
			yield* page.expect(Locator.text("Won")).toExist()
			assert.strictEqual(board.tables.row("r1")?.cells["f_stage"], "Won")
			yield* page.click(Locator.inside(cells, HtmlLocator.role("button", { name: /^Ok:/u })))
			yield* page.expect(Locator.text("Won")).toExist()
			assert.strictEqual(board.tables.row("r1")?.cells["f_ok"], CHECKED)
			yield* page.click(HtmlLocator.role("button", { name: "Title: Write the post. Edit" }))
			yield* page.type(HtmlLocator.role("textbox", { name: "Title" }), "Write the launch post")
			yield* page.press("Enter")
			yield* page.expect(titled("Write the launch post")).toExist()
			assert.strictEqual(board.tables.row("r1")?.cells["f_name"], "Write the launch post")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
