import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { OVERTAKEN, wasOf } from "../src/table/Cells.ts"
import { ARCHIVED_UNDER_EDIT, RETIRED_UNDER_EDIT } from "../src/ui/uicontext/components/DataGrid.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN with two people: Andrew opened a cell and typed; Sam saved the same cell; Andrew pressed
// Enter. Sam's words were replaced and neither page said a thing. The write said the cell "was"
// what the page held as he saved, and the page had re-read Sam's words while his editor was open,
// so the board's check passed over them.
//
// The older scene (TablePage: "says when someone else's write to the cell landed first") writes
// behind the page's back and saves before any re-read, which a live page never does. Here the
// page hears the pulse and re-reads first, as it does on a real board.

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
						// the app's toasts, drawn, so what they say can be read
						Toaster(h, {
							children: h.div.children(
								// what listens to the workspace's pulse, as in the app
								LiveIssues(h, { key: "live" }),
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null },
								}),
							),
						}),
				}),
		}),
})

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
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_size: 3 } },
			person(BEA, 5),
			"k-r1",
		)
	})

/** The words that were not kept, said after the grid's last cell: where they move no row. */
const UNDER_THE_ROWS = Locator.make("the words not kept, under the rows", (root) => {
	const all = Locator.elements(root)
	const lastCell = all.findLastIndex((node) => node.tag === "td")
	const dismiss = Locator.all(root, HtmlLocator.role("button", { name: "Dismiss" }))
	return lastCell === -1 ? [] : dismiss.filter((node) => all.indexOf(node) > lastCell)
})

describe("a cell two people write", () => {
	it("keeps the first one's words when the second saves after the page re-read them", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "5")
			// someone else writes the size while this editor is open, and the page hears of it
			board.tables.setCells("r1", { f_size: 3 }, { f_size: 8 }, person(BEA, 30), "k-other")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.submit(editor)
			// theirs is kept, this person is told, and the cell shows theirs
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 8)
			// with the words that were not kept: the editor is shut and the cell shows theirs
			yield* page.expect(Locator.text(`${OVERTAKEN} Yours was: 5`)).toExist()
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^8$/u })).toExist()
			// SEEN: said above the rows, it moved them as it came and went, and a double-click on one
			// opened the row under it
			yield* page.expect(UNDER_THE_ROWS).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("still takes a write when the page re-read and nothing of that cell had changed", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "5")
			// someone else writes another cell of the row meanwhile
			board.tables.setCells(
				"r1",
				{ f_name: "Write the post" },
				{ f_name: "Post" },
				person(BEA, 30),
				"k-other",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 5)
			assert.strictEqual(board.tables.row("r1")?.cells["f_name"], "Post")
			yield* page.expect(Locator.text(OVERTAKEN)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("what a write says the cell held", () => {
	it("is the stored value while the page holds what was seen, and what was seen once it does not", () => {
		// nothing changed underneath: the stored value as kept (an empty cell is null, shown as "")
		assert.strictEqual(wasOf(null, ""), null)
		assert.strictEqual(wasOf("Acme", "Acme"), "Acme")
		assert.strictEqual(wasOf(3, 3), 3)
		// a change with no editor says nothing of what was seen: as before
		assert.strictEqual(wasOf("Acme", undefined), "Acme")
		// someone else's words are held now: say what was seen, and the board refuses
		assert.strictEqual(wasOf("Sam's", "Acme"), "Acme")
		assert.strictEqual(wasOf(8, 3), 3)
		assert.strictEqual(wasOf("Sam's", ""), null)
	})

	it("gives back a held link that nobody else touched, though it is shown as words", () => {
		// a link is kept as its type and id and held in the grid as "type id": compared as stored
		// against that, it would look changed, and every edit of a link cell would be refused
		const link = { type: "issue", id: "issue_1" } as const
		assert.strictEqual(wasOf(link, "issue issue_1"), link)
		// someone else pointed it elsewhere meanwhile: what was seen is said, and the board refuses
		assert.strictEqual(wasOf({ type: "issue", id: "issue_2" }, "issue issue_1"), "issue issue_1")
	})
})

describe("a row someone else archives while a cell of it is being typed in", () => {
	const STAYS = `${ARCHIVED_UNDER_EDIT} Your words are still here: copy them.`

	it("stays on the page with its editor and the words typed", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "57")
			// another tab archives the row, and this page hears of it
			board.tables.editRow("r1", "archived", false, true, person(BEA, 30), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			// the editor and what is typed in it are still there
			yield* page.expect(editor).toHaveValue("57")
			// and Enter does not send them to a row that is gone: they stay
			yield* page.submit(editor)
			yield* page.expect(editor).toHaveValue("57")
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN with two people: the table went under an open cell, and Enter dropped the words, unsaid
	it("stays too when the whole table is archived, and Enter says the words did not go", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "57")
			board.tables.edit("t1", "archived", false, true, person(BEA, 30), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.submit(editor)
			yield* page.expect(editor).toHaveValue("57")
			yield* page.expect(Locator.text("Yours was: 57", { exact: false })).toExist()
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says at once why its row moved, before anything is sent", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "57")
			yield* page.expect(Locator.text(STAYS)).toBeAbsent()
			board.tables.editRow("r1", "archived", false, true, person(BEA, 30), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			// nothing pressed: the words are in the editor, and the line says the row is gone
			yield* page.expect(editor).toHaveValue("57")
			yield* page.expect(Locator.text(STAYS)).toExist()
			// and once the editor is shut it is gone
			yield* page.press("Escape")
			yield* TestHost.settle
			yield* page.expect(Locator.text(STAYS)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says on Enter that one cell was left out, and where its words are, not that they can be sent again", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "57")
			board.tables.editRow("r1", "archived", false, true, person(BEA, 30), "k-arch")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.submit(editor)
			yield* page.expect(Locator.text("1 cell left out", { exact: false })).toExist()
			yield* page.expect(Locator.text("Yours was: 57", { exact: false })).toExist()
			yield* page.expect(Locator.text("press Enter to send them again")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("a column someone else takes away while a cell of it is being typed in", () => {
	const RETIRED = `${RETIRED_UNDER_EDIT} Your words are still here: copy them.`
	const typing = Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheTable, {})
		yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
		yield* page.press("Enter")
		const editor = HtmlLocator.role("textbox", { name: /Size/u })
		yield* page.type(editor, "57")
		return { page, editor }
	})

	// SEEN: the editor went with its column, the grid's focus fell to the row's name, and the rest of
	// what was typed was saved over that name
	it("stays with its editor and the words typed once it is retired, and sends them nowhere", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const { page, editor } = yield* typing
			board.tables.editField("t1", "f_size", { retired: true }, person(BEA, 30), "k-retire")
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue("57")
			yield* page.expect(Locator.text(RETIRED)).toExist()
			yield* page.submit(editor)
			yield* page.expect(editor).toHaveValue("57")
			yield* page.expect(Locator.text("Yours was: 57", { exact: false })).toExist()
			assert.deepStrictEqual(board.tables.row("r1")?.cells, { f_name: "Write the post", f_size: 3 })
			// shut, the column goes as it did for everyone else
			yield* page.press("Escape")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Size/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("stays, and saves, when the view everyone shares is made to hide it", async () => {
		const { board, layer, pulse } = launch()
		await Effect.gen(function* () {
			const { page, editor } = yield* typing
			board.tables.changeView(
				"t1",
				{ _tag: "Shown", view: "first", field: "f_size", shown: false },
				person(BEA, 30),
				"k-hide",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue("57")
			yield* page.submit(editor)
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 57)
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Size/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
