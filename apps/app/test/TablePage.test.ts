import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { TABLE_ARCHIVED, TablePage } from "../src/TablePage.ts"
import { DROPPED_TYPING, OVERTAKEN } from "../src/table/Cells.ts"
import { AddField, RowsOf } from "../src/Kira.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { UndoKey } from "../src/UndoKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table's page on a real board in memory: its rows in a grid, a cell written in place as one
// write of that cell, a row and a field added, and a field retired and restored.

/** Table t1's page, as the shell draws it, in a layout. */
const tableIn = (layout: "grid" | "board" | null) =>
	Html.component({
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
										props: { id: "t1", layout },
									}),
							}),
					}),
			}),
	})
const TheTable = tableIn(null)

/** Table t1's page with the workspace's undo key kept to the table, as the shell has it. */
const TableWithUndo = Html.component({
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
								h.div.children(
									UndoKey(h, { key: "undo", props: { inside: { type: "table", id: "t1" } } }),
									TablePage(h, { key: "page", props: { id: "t1", layout: null } }),
								),
						}),
				}),
		}),
})

/** Table t1's page with C's New issue beside it, as the shell has it: a key that reaches it opens its dialog. */
const TableWithC = Html.component({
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
								h.div.children(
									NewIssueKey(h, { key: "new", props: { project: null } }),
									TablePage(h, { key: "page", props: { id: "t1", layout: null } }),
								),
						}),
				}),
		}),
})
const NEW_ISSUE = HtmlLocator.label("Issue title")

/** A world whose new rows are made only when the test lets them: the round trip of a real network. */
const slowRows = () => {
	const made = Deferred.makeUnsafe<void>()
	const hold = Deferred.await(made)
	const release = Deferred.succeed(made, undefined)
	const { board, layer } = world(
		(b) => {
			b.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			b.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f1")
			b.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(BEA, 5),
				"k-r1",
			)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[],
		null,
		null,
		null,
		null,
		null,
		null,
		null,
		hold,
	)
	return { board, layer, release }
}

/** Table t1's page under the app's toaster, so a toast's words are on the page. */
const ToastedTable = Html.component({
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

const CY = "cy@example.com"

/** A table as New table makes it: its made-up name and the one field it starts with. */
const asMade = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Untitled table" }, person(BEA, 2), "k-t1")
		board.tables.addField(
			"t1",
			{ id: "f_name", name: "Name", kind: "text" },
			person(BEA, 3),
			"k-f1",
		)
	})

describe("a table's page", () => {
	it("shows its rows under its fields, and writes a cell as one write of that cell", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("grid", { name: "Launch tasks" })).toExist()
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Size/u })).toExist()
			yield* page.expect(Locator.text("Write the post")).toExist()
			// the size cell: focus it, start an edit, type, and commit
			const size = HtmlLocator.role("gridcell", { name: /^3$/u })
			yield* page.click(size)
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "5")
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 5)
			const [line] = board.history("row", "r1").filter((each) => each.field === "cells")
			assert.deepStrictEqual(
				[line?.was, line?.now, line?.by],
				['{"f_size":3}', '{"f_size":5}', BEA],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the old number instead of rounding or joining mistyped digits", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			for (const words of ["9007199254740993", "1,5", "1 2", "0x10"]) {
				yield* page.type(editor, words)
				yield* page.submit(editor)
				assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
				yield* page.expect(editor).toHaveValue(words)
				yield* page
					.expect(HtmlLocator.role("alert"))
					.toHaveText(words === "9007199254740993" ? /text column/u : /Size takes a number/u)
			}
			yield* page.type(editor, "1,250.5")
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 1250.5)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("writes a cell typed without Enter when its field is left; Escape throws it away", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const size = HtmlLocator.role("gridcell", { name: /^3$/u })
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.click(size)
			yield* page.press("Enter")
			yield* page.type(editor, "8")
			yield* page.blur(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 8)
			// typed again and Escape pressed: nothing more is written
			yield* page.click(HtmlLocator.role("gridcell", { name: /^8$/u }))
			yield* page.press("Enter")
			yield* page.type(editor, "9")
			yield* page.keydown(editor, "Escape")
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 8)
			// a word in a number cell, left: nothing is written
			yield* page.click(HtmlLocator.role("gridcell", { name: /^8$/u }))
			yield* page.press("Enter")
			yield* page.type(editor, "lots")
			yield* page.blur(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 8)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: Escape in a cell threw away what was typed, with no sign and no way back
	it("says so when Escape drops what was typed, and Mod+Z on that cell brings it back", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			const size = HtmlLocator.role("gridcell", { name: /^3$/u })
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.click(size)
			yield* page.press("Enter")
			yield* page.type(editor, "8")
			yield* page.keydown(editor, "Escape")
			// the old value stays, and the page says what happened
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
			yield* page.expect(editor).toBeAbsent()
			yield* page.expect(Locator.text(DROPPED_TYPING.title)).toExist()
			yield* page.press("z", { code: "KeyZ", ctrl: true })
			yield* page.expect(editor).toHaveValue("8")
			// dropped again: the toast's Undo brings them back too
			yield* page.type(editor, "9")
			yield* page.keydown(editor, "Escape")
			const toasts = HtmlLocator.role("region", { name: "Notifications" })
			yield* page.click(Locator.inside(toasts, HtmlLocator.role("button", { name: "Undo" })))
			yield* page.expect(editor).toHaveValue("9")
			// Enter now writes it
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 9)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("drops nothing new on Escape with nothing typed, and forgets the dropped words on a move", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			const size = HtmlLocator.role("gridcell", { name: /^3$/u })
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.click(size)
			yield* page.press("Enter")
			yield* page.keydown(editor, "Escape")
			yield* page.expect(Locator.text(DROPPED_TYPING.title)).toBeAbsent()
			// with nothing of its own to take back, the grid leaves the key to the page
			yield* page.press("z", { code: "KeyZ", ctrl: true })
			yield* page.expectIgnored()
			yield* page.expect(editor).toBeAbsent()
			// typed, dropped, then the focus moves away and back: Mod+Z no longer brings it
			yield* page.press("Enter")
			yield* page.type(editor, "8")
			yield* page.keydown(editor, "Escape")
			yield* page.press("ArrowLeft")
			yield* page.press("ArrowRight")
			yield* page.press("z", { code: "KeyZ", ctrl: true })
			yield* page.expectIgnored()
			yield* page.expect(editor).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a table just made could not be named anywhere; "Untitled table" stayed
	it("is named in place, as one change of its title, and an empty name keeps the old", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const title = HtmlLocator.role("textbox", { name: "Title" })
			yield* page.expect(title).toExist()
			yield* page.type(title, "Launch checklist")
			yield* page.change(title, "Launch checklist")
			yield* page.expect(HtmlLocator.role("grid", { name: "Launch checklist" })).toExist()
			yield* page.change(title, "   ")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.tables.get("t1")?.title, "Launch checklist")
		assert.deepStrictEqual(
			board
				.history("table", "t1")
				.filter((line) => line.field === "title")
				.map((line) => line.now),
			["Launch checklist"],
		)
	})

	// SEEN: Enter in a table's name left focus on the page, so the next keys went nowhere
	it("Enter in its name goes on to the first row's first cell, each time", async () => {
		const { layer } = launch()
		const first = HtmlLocator.role("rowheader", { name: /Write the post/u })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const title = HtmlLocator.role("textbox", { name: "Title" })
			yield* page.expect(first).toExist()
			yield* page.keydown(title, "Enter")
			yield* page.expect(first).toBeFocused()
			// the same row asked for a second time is still an ask
			yield* page.focus(title)
			yield* page.keydown(title, "Enter")
			yield* page.expect(first).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN on live: typing the table's name and pressing Enter made a row nobody asked for
	it("Enter in the name of a table with no rows leaves the field, keeps the name, and makes no row", async () => {
		const { board, layer } = asMade()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const title = HtmlLocator.role("textbox", { name: "Title" })
			yield* page.focus(title)
			yield* page.type(title, "Vendors")
			yield* page.keydown(title, "Enter")
			yield* page.expect(title).toBeFocused(false)
			// leaving a field commits it: its change keeps the name
			yield* page.change(title, "Vendors")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.tables.get("t1")?.title, "Vendors")
		assert.lengthOf(board.tables.rows("t1", { take: 10 }).rows, 0)
	})

	// SEEN on live: a new row read "Untitled" as bright as a name, as if it were its text
	it("shows a row with no name as a dim Untitled, and the row holds no text", async () => {
		const { board, layer } = asMade()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Open Untitled" })).toExist()
			yield* page.expect(Locator.text("Untitled")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const rows = board.tables.rows("t1", { take: 10 }).rows
		assert.lengthOf(rows, 1)
		assert.deepStrictEqual(rows[0]?.cells, {})
	})

	// SEEN on live: New row left the cursor where it was, and the new row's name was a click away
	it("puts the cursor in the new row's name, ready to type", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// the grid's rule: Enter goes down to the next row there is; only the last row makes one
	it("Enter on a row's name above the last saves it and moves down, making no row", async () => {
		const { board, layer } = launch()
		board.tables.addRow(
			{ id: "r2", table: "t1", cells: { f_name: "Book the room" } },
			person(BEA, 6),
			"k-r2",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Write the post/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Write the launch post")
			yield* page.submit(editor)
			yield* page.expect(HtmlLocator.role("rowheader", { name: /Book the room/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.lengthOf(board.tables.rows("t1", { take: 10 }).rows, 2)
		assert.strictEqual(board.tables.row("r1")?.cells["f_name"], "Write the launch post")
	})

	// SEEN on a stage: New row, a name, Enter saved it and made another empty row (260 became 262)
	it("Enter on the last row's name saves it and stays: only New row makes a row", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Write the post/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Write the notes")
			yield* page.submit(editor)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const rows = board.tables.rows("t1", { take: 10 }).rows
		assert.strictEqual(rows.length, 1)
		assert.strictEqual(rows[0]?.cells["f_name"], "Write the notes")
	})

	// SEEN on live: the row is made after a round trip, and what was typed meanwhile opened New issue
	it("New row, then check and Enter before the row exists: one row named check, no dialog", async () => {
		const { board, layer, release } = slowRows()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithC, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			for (const key of ["c", "h", "e", "c", "k"]) {
				yield* page.press(key)
			}
			yield* page.press("Enter")
			yield* release
			yield* TestHost.settle
			yield* page.expect(NEW_ISSUE).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const rows = board.tables.rows("t1", { take: 10 }).rows
		assert.strictEqual(rows.length, 2)
		assert.deepStrictEqual(
			rows.map((row) => row.cells["f_name"]).sort((a, b) => String(a).localeCompare(String(b))),
			["check", "Write the post"],
		)
	})

	it("New row, whenever the row comes, puts the cursor in its name, and a letter there is not C", async () => {
		const { layer, release } = slowRows()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithC, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* release
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
			yield* page.press("c")
			yield* page.expectIgnored()
			yield* page.expect(NEW_ISSUE).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("New row on a long table puts the cursor in its name too", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			for (let n = 0; n < 260; n++) {
				board.tables.addRow(
					{ id: `r${n}`, table: "t1", cells: { f_name: `Row ${n}` } },
					person(BEA, 5),
					`k-r${n}`,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithC, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Open Untitled" })).toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("C pressed on a cell of the grid starts editing it, and is not New issue", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithC, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Write the post/u }))
			yield* page.press("c")
			yield* page.expect(NEW_ISSUE).toBeAbsent()
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1166: with nothing of its own to take back, the grid leaves Mod+Z to the page's undo
	it("Undo with a header focused brings back a column retired from its menu", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithUndo, {})
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Retire column" }))
			yield* TestHost.settle
			assert.isTrue(board.tables.get("t1")?.fields.find((field) => field.id === "f_size")?.retired)
			yield* page.focus(HtmlLocator.role("columnheader", { name: /Name/u }))
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.isFalse(board.tables.get("t1")?.fields.find((field) => field.id === "f_size")?.retired)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Undo takes back a new row's name, then the row", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TableWithUndo, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Book the room")
			yield* page.submit(editor)
			yield* TestHost.settle
			const names = () =>
				board.tables
					.rows("t1", { take: 10 })
					.rows.map((r) => String(r.cells["f_name"] ?? "-"))
					.join("|")
			assert.strictEqual(names(), "Write the post|Book the room")
			// the first takes back the name, the second the row
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(names(), "Write the post|-")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(names(), "Write the post")
			// a third takes back nothing more of the table
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* TestHost.settle
			assert.strictEqual(names(), "Write the post")
			// Redo brings the row back, then the name
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* TestHost.settle
			assert.strictEqual(names(), "Write the post|-")
			yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* TestHost.settle
			assert.strictEqual(names(), "Write the post|Book the room")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("New row, a name and Enter make exactly one row", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			const editor = HtmlLocator.role("textbox", { name: /Name/u })
			yield* page.type(editor, "Book the room")
			yield* page.submit(editor)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const rows = board.tables.rows("t1", { take: 10 }).rows
		assert.strictEqual(rows.length, 2)
		assert.isTrue(rows.some((row) => row.cells["f_name"] === "Book the room"))
	})

	// SEEN: every New table pressed and left stayed in the sidebar as "Untitled table"
	it("removes a table its maker left as it was made, on the way out", async () => {
		const { board, layer } = asMade()
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("grid", { name: "Untitled table" })).toExist()
			const router = yield* Router.Router
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(went, "/docs")
		assert.isUndefined(board.tables.get("t1"))
	})

	it("keeps a table as made that someone else opened while it was open", async () => {
		const { board, layer, here } = asMade()
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("grid", { name: "Untitled table" })).toExist()
			yield* here("t1", [BEA, CY])
			yield* TestHost.settle
			yield* here("t1", [BEA])
			yield* TestHost.settle
			const router = yield* Router.Router
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(went, "/docs")
		assert.isDefined(board.tables.get("t1"))
	})

	it("keeps a table named or written in, and lets the move go", async () => {
		const { board, layer } = launch()
		const went = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("grid", { name: "Launch tasks" })).toExist()
			const router = yield* Router.Router
			yield* router.navigate("/docs")
			yield* TestHost.settle
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(went, "/docs")
		assert.isDefined(board.tables.get("t1"))
	})

	it("says when someone else's write to the cell landed first, and shows theirs", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^3$/u })).toExist()
			// someone else writes the size while this page still shows 3
			board.tables.setCells("r1", { f_size: 3 }, { f_size: 8 }, person(BEA, 30), "k-other")
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "5")
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 8)
			yield* page.expect(Locator.text(OVERTAKEN)).toExist()
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^8$/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("previews impossible spreadsheet dates by field and row", async () => {
		const { board, layer } = launch()
		board.tables.addField(
			"t1",
			{ id: "f_day", name: "Start", kind: "date" },
			person(BEA, 7),
			"k-day",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(
				HtmlLocator.label("Rows"),
				"Name\tStart\nA\t2026-02-29\nB\t2026-04-31\nC\t2028-02-29",
			)
			yield* page.expect(Locator.text("3 rows into Name, Start.")).toExist()
			yield* page
				.expect(Locator.text("Start in row 1, Start in row 2.", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("blocks repeated spreadsheet columns and names both positions", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Size\tName\t size \n2\tDraw\t4")
			yield* page
				.expect(
					Locator.text("Columns 1 and 3 both match Size. Keep just one column for this field."),
				)
				.toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Bring them in" }))
				.toHaveAttribute("disabled", "")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the original rows available to correct before any cells are lost or rounded", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const rows = HtmlLocator.label("Rows")
			const bring = HtmlLocator.role("button", { name: "Bring them in" })
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			const extra = "Name\tSize\nDraw\t2\tHigh"
			yield* page.type(rows, extra)
			yield* page.expect(Locator.text("Row 1, column 3", { exact: false })).toExist()
			yield* page.expect(bring).toBeDisabled()
			yield* page.expect(rows).toHaveValue(extra)
			const large = "Name\tSize\nDraw\t9007199254740993"
			yield* page.type(rows, large)
			yield* page.expect(Locator.text("text column", { exact: false })).toExist()
			yield* page.expect(bring).toBeDisabled()
			yield* page.expect(rows).toHaveValue(large)
			yield* page.type(rows, "Name\tSize\n9007199254740993\t2")
			yield* page.expect(bring).toBeDisabled(false)
			yield* page.expect(Locator.text("1 row into Name, Size.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("pastes rows from a spreadsheet, saying how many and into which fields", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), "Name\tSize\nDraw\t2\nShip\t4")
			yield* page.expect(Locator.text("2 rows into Name, Size.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers New row and then Paste rows together, in one group under the grid", async () => {
		const { layer } = launch()
		// the group's own buttons, in order, by their words (a "+" drawn beside a name is decoration)
		const together = Locator.make("New row then Paste rows, in one group", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.attrs?.["role"] === "group" &&
					(node.children ?? [])
						.flatMap((child) =>
							child.tag === "button" ? [Locator.textOf(child).replace("+", "").trim()] : [],
						)
						.join(" | ") === "New row | Paste rows",
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.expect(together).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the rows written when they could not be sent, and starts empty when opened anew", async () => {
		// nothing takes uploads here, so the paste cannot begin
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const dialog = HtmlLocator.role("dialog", { name: "Paste rows" })
			const bring = HtmlLocator.role("button", { name: "Bring them in" })
			const written = "Name\tSize\nDraw\t2\nShip\t4"
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			// nothing written, nothing to bring in
			yield* page.expect(bring).toBeDisabled()
			yield* page.type(HtmlLocator.label("Rows"), written)
			yield* page.click(bring)
			// not begun: nothing says it was, the rows are still written, and they can be sent again
			yield* page.expect(Locator.text("Pasted", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("2 rows into Name, Size.")).toExist()
			yield* page
				.expect(
					Locator.inside(dialog, Locator.tag("button").pipe(Locator.and(Locator.attr("disabled")))),
				)
				.toBeAbsent()
			// shut and opened again, it starts empty
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.expect(Locator.text("2 rows into Name, Size.")).toBeAbsent()
			yield* page.expect(bring).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a refused field in the form itself, which stays open with the name as typed", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const form = HtmlLocator.role("dialog", { name: "Add a column" })
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Points")
			// the table is archived by someone else while the form is open: the board refuses
			board.tables.edit("t1", "archived", false, true, person(BEA, 9), "k-arch")
			yield* page.click(Locator.inside(form, HtmlLocator.role("button", { name: "Add column" })))
			// nothing was added; the form is still open and says why, with the name kept
			assert.lengthOf(board.tables.get("t1")?.fields ?? [], 2)
			yield* page.expect(HtmlLocator.label("Column name")).toHaveValue("Points")
			yield* page.expect(Locator.inside(form, HtmlLocator.role("alert"))).toExist()
			// and it is said once, not again on the page behind the form
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes no longer a field name than the board holds", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.expect(HtmlLocator.label("Column name")).toHaveAttribute("maxlength", "100")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds the column on Cmd+Enter from its type, where Enter alone sends nothing", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const columns = () => board.tables.get("t1")?.fields.length
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Points")
			yield* page.focus(HtmlLocator.label("Type"))
			yield* page.press("Enter")
			yield* TestHost.settle
			assert.strictEqual(columns(), 2)
			yield* page.press("Enter", { meta: true })
			yield* TestHost.settle
			assert.strictEqual(columns(), 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each([false, true])(
		"keeps a newer column name and the local draft (reopened: %s)",
		async (reopen) => {
			const { board, layer } = launch()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(ToastedTable, {})
				yield* page.expect(Locator.text("Write the post")).toExist()
				const form = HtmlLocator.role("dialog", { name: "Rename column" })
				yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
				yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
				const field = HtmlLocator.label("Column name")
				yield* page.type(field, "Points")
				if (reopen) {
					yield* page.click(Locator.inside(form, HtmlLocator.role("button", { name: "Cancel" })))
				}
				board.tables.editField("t1", "f_size", { name: "Hours" }, person(BEA, 10), "other-device")
				if (reopen) {
					yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
				}
				yield* page.click(Locator.inside(form, HtmlLocator.role("button", { name: "Rename" })))
				yield* TestHost.settle
				assert.strictEqual(
					board.tables.get("t1")?.fields.find((column) => column.id === "f_size")?.name,
					"Hours",
				)
				yield* page.expect(field).toHaveValue("Points")
				yield* page.expect(Locator.inside(form, HtmlLocator.role("alert"))).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("renames a field in a form with a name and nothing else, and shuts it on Cancel", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const form = HtmlLocator.role("dialog", { name: "Rename column" })
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
			yield* page.expect(HtmlLocator.label("Column name")).toHaveValue("Size")
			// a rename chooses no kind
			yield* page.expect(HtmlLocator.label("Type")).toBeAbsent()
			yield* page.click(Locator.inside(form, HtmlLocator.role("button", { name: "Cancel" })))
			// adding one after a rename was left starts empty, with its kind to choose
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.expect(HtmlLocator.label("Column name")).toHaveValue("")
			yield* page.expect(HtmlLocator.label("Type")).toExist()
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("dialog", { name: "Add a column" }),
					HtmlLocator.role("button", { name: "Cancel" }),
				),
			)
			// renamed for real
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Points")
			yield* page.click(Locator.inside(form, HtmlLocator.role("button", { name: "Rename" })))
			assert.strictEqual(
				board.tables.get("t1")?.fields.find((field) => field.id === "f_size")?.name,
				"Points",
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a row, adds a field of a kind, and retires and restores a field", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			assert.strictEqual(board.tables.rows("t1", { take: 10 }).rows.length, 2)

			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Stage")
			yield* page.change(HtmlLocator.label("Type"), "status")
			yield* page.click(HtmlLocator.role("button", { name: "Add column" }))
			const stage = board.tables.get("t1")?.fields.find((field) => field.name === "Stage")
			assert.strictEqual(stage?.kind, "status")
			assert.deepStrictEqual(
				stage?.choices.map((choice) => choice.group),
				["todo", "doing", "done"],
			)
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Stage/u })).toExist()

			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Retire column" }))
			assert.isTrue(board.tables.get("t1")?.fields.find((field) => field.id === "f_size")?.retired)
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Size/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Restore Size" }))
			assert.isFalse(board.tables.get("t1")?.fields.find((field) => field.id === "f_size")?.retired)
			// its value kept all along
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a table with a status field as a board, a column for each choice", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			board.tables.addField(
				"t1",
				{
					id: "f_stage",
					name: "Stage",
					kind: "status",
					choices: [
						{ name: "Not started", group: "todo" },
						{ name: "Done", group: "done" },
					],
				},
				person(BEA, 4),
				"k-f2",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_stage: "Done" } },
				person(BEA, 5),
				"k-r1",
			)
			board.tables.addRow(
				{ id: "r2", table: "t1", cells: { f_name: "Plan the launch" } },
				person(BEA, 6),
				"k-r2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableIn("board"), {})
			yield* page.expect(HtmlLocator.role("radio", { name: "Board" })).toBeChecked()
			const done = HtmlLocator.role("region", { name: /^Done/u })
			yield* page.expect(Locator.inside(done, Locator.text("Write the post"))).toExist()
			const none = HtmlLocator.role("region", { name: /^No stage/u })
			yield* page.expect(Locator.inside(none, Locator.text("Plan the launch"))).toExist()
			yield* page.expect(HtmlLocator.role("region", { name: /^Not started/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("archives the table from More and stays on it, read-only, until Restore", async () => {
		const { board, layer } = launch()
		const [before, after] = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const router = yield* Router.Router
			const before = router.location().url
			yield* page.expect(HtmlLocator.role("button", { name: "Copy table link" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive table" }))
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toExist()
			yield* page
				.expect(HtmlLocator.role("textbox", { name: "Title" }))
				.toHaveAttribute("readonly", "")
			// no new row from an archived table
			yield* page.expect(HtmlLocator.role("button", { name: "New row" })).toBeAbsent()
			return [before, router.location().url] as const
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isTrue(board.tables.get("t1")?.archived)
		assert.strictEqual(after, before)
	})

	it("says an archived table is archived, and Restore brings it back", async () => {
		const { board, layer } = launch()
		board.tables.edit("t1", "archived", false, true, person(BEA, 9), "k-arch")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toExist()
			// the header keeps More while archived, holding Restore table
			const more = HtmlLocator.role("button", { name: "More" })
			yield* page.click(more)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Restore table" })).toExist()
			// Restore beside the banner's words brings it back
			yield* page.click(
				Locator.inside(HtmlLocator.role("status"), HtmlLocator.role("button", { name: "Restore" })),
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toBeAbsent()
			// the menu, still open, offers to archive it again
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Archive table" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Restore table" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.tables.get("t1")?.archived)
	})

	// KIR-1241: a table in a doc goes away with the doc; its page says which doc to restore, and
	// offers no Restore of its own, which the board would refuse
	it("says a table put away with its doc came with it, and offers that doc's Restore, not its own", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "plan", title: "Plan" }, person(BEA, 1), "k-plan")
			board.tables.create({ id: "t1", title: "Launch tasks", doc: "plan" }, person(BEA, 2), "k-t1")
			board.docs.edit("plan", "archived", false, true, person(BEA, 3), "k-away")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toExist()
			yield* page
				.expect(
					Locator.text("It came with the archived doc Plan: restore that one to bring it back.", {
						exact: false,
					}),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("status"),
						HtmlLocator.role("button", { name: "Restore" }),
					),
				)
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Restore table" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-249: the archived banner sits directly under the page header on every page, above the
	// title, as on an issue and a doc: the table's had been under it
	it("says an archived table is archived above its title, where every archived page says it", async () => {
		const { board, layer } = launch()
		board.tables.edit("t1", "archived", false, true, person(BEA, 9), "k-arch")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toExist()
			const all = Locator.elements(page.root.container)
			const banner = Locator.all(page.root.container, HtmlLocator.role("status"))
				.filter((node) => Locator.textOf(node).includes(TABLE_ARCHIVED.trim()))
				.map((node) => all.indexOf(node))
				.filter((at) => at >= 0)
			const title = Locator.all(page.root.container, HtmlLocator.role("textbox", { name: "Title" }))
				.map((node) => all.indexOf(node))
				.filter((at) => at >= 0)
			assert.lengthOf(title, 1)
			assert.lengthOf(banner, 1)
			assert.isTrue(banner[0]! < title[0]!, "the banner comes before the title")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("an archived table with no rows says only that: New row is not offered there", async () => {
		const { board, layer } = asMade()
		board.tables.edit("t1", "archived", false, true, person(BEA, 9), "k-arch")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text(TABLE_ARCHIVED.trim())).toExist()
			yield* page.expect(Locator.text("This table has no rows.")).toExist()
			yield* page.expect(Locator.text("New row")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a table with no rows, not archived, says to add one with New row", async () => {
		const { layer } = asMade()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Add one with New row.")).toExist()
			yield* page.expect(Locator.text("This table has no rows.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when there is no such table", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("There's no such table")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN: a table's page came up with its name selected, on a table with rows that still had the
// name it was made with: its rows were not read yet, and no rows read was taken for none
describe("a table's name, as its page opens", () => {
	/** What the name's field is asked: whether it takes the keyboard, its words selected. */
	const asks = Effect.gen(function* () {
		const { host } = yield* TestHost.TestHost
		return host
			.mounts()
			.filter((each) => each.mount.name === "Record.NameFirst")
			.map((each) => each.mount.args)
	})
	/** The rows, never read: the page as it stands before they come. */
	const rowsHeld = RowsOf.toLayer(Effect.succeed(() => Effect.never))

	it("is left alone while the rows are read, even under the name the table was made with", async () => {
		const { layer } = world((board) => {
			board.tables.create({ id: "t1", title: "Untitled table" }, person(BEA, 2), "k-t1")
			board.tables.addField(
				"t1",
				{ id: "f_name", name: "Name", kind: "text" },
				person(BEA, 3),
				"k-f1",
			)
			board.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(BEA, 4),
				"k-r1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			assert.deepStrictEqual(yield* asks, [{ unnamed: false }])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, rowsHeld)), Effect.runPromise)
	})

	it("is left alone on a table with a name", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			assert.deepStrictEqual(yield* asks, [{ unnamed: false }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes the keyboard, its made-up name selected, on a table just made with no rows", async () => {
		const { layer } = asMade()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			assert.deepStrictEqual(yield* asks, [{ unnamed: true }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a whole-app run: Add a column and Rename column opened with the caret nowhere
describe("a table's column form, as it opens", () => {
	it("puts the caret in Column name, for a new column and for a rename, each time it opens", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const name = HtmlLocator.label("Column name")
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.expect(name).toBeFocused()
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("dialog", { name: "Add a column" }),
					HtmlLocator.role("button", { name: "Cancel" }),
				),
			)
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
			yield* page.expect(name).toHaveValue("Size")
			yield* page.expect(name).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a whole-app run: Escape in Add a column, with Type focused, shut the form and the name
// typed in it was gone, with no word and no way back; Cancel did the same
describe("a table's column form, let go", () => {
	// Escape and Cancel close the form by one message (the dialog's onOpenChange and the button's
	// click): Cancel drives it here, as the dialog hears Escape in a mount a scene does not run
	const toast = HtmlLocator.role("region", { name: "Notifications" })
	const name = HtmlLocator.label("Column name")
	const adding = HtmlLocator.role("dialog", { name: "Add a column" })

	it("shuts at once when nothing was typed, with nothing to say", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.click(Locator.inside(adding, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(HtmlLocator.role("dialog", { name: "Add a column" })).toBeAbsent()
			yield* page
				.expect(Locator.inside(toast, Locator.text("Dropped", { exact: false })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when a name was typed, and Undo opens it again with that name and type", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(name, "Points")
			yield* page.change(HtmlLocator.label("Type"), "number")
			yield* page.click(Locator.inside(adding, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(HtmlLocator.role("dialog", { name: "Add a column" })).toBeAbsent()
			yield* page.expect(Locator.inside(toast, Locator.text("Dropped the new column."))).toExist()
			yield* page.click(Locator.inside(toast, HtmlLocator.role("button", { name: "Undo" })))
			yield* page.expect(HtmlLocator.role("dialog", { name: "Add a column" })).toExist()
			yield* page.expect(name).toHaveValue("Points")
			yield* page.expect(HtmlLocator.label("Type")).toHaveValue("number")
			yield* page.expect(name).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so on Cancel when a new name was typed for a column, and Undo opens the rename again", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const rename = HtmlLocator.role("dialog", { name: "Rename column" })
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
			yield* page.type(name, "Effort")
			yield* page.click(Locator.inside(rename, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(rename).toBeAbsent()
			yield* page
				.expect(Locator.inside(toast, Locator.text("Dropped the column's new name.")))
				.toExist()
			yield* page.click(Locator.inside(toast, HtmlLocator.role("button", { name: "Undo" })))
			yield* page.expect(rename).toExist()
			yield* page.expect(name).toHaveValue("Effort")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN by a tester: a table gained a column although its form was let go, by Escape on one and
// Cancel on another. Closing never sends an add, and Undo only opens the form again; an add sent
// before the form was closed is on its way, and is not said to be dropped
/** The names of table t1's columns, in order. */
const names = (board: ReturnType<typeof launch>["board"]) =>
	board.tables.get("t1")?.fields.map((field) => field.name)

describe("a table's column form, closed, adds nothing", () => {
	const toast = HtmlLocator.role("region", { name: "Notifications" })
	const adding = HtmlLocator.role("dialog", { name: "Add a column" })
	const cancel = Locator.inside(adding, HtmlLocator.role("button", { name: "Cancel" }))

	it("on Cancel, on Undo, and on Cancel again", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const before = names(board)
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			yield* page.change(HtmlLocator.label("Type"), "choice")
			yield* page.click(cancel)
			assert.deepStrictEqual(names(board), before)
			yield* page.click(Locator.inside(toast, HtmlLocator.role("button", { name: "Undo" })))
			yield* page.expect(HtmlLocator.label("Column name")).toHaveValue("Kind")
			assert.deepStrictEqual(names(board), before)
			yield* page.click(cancel)
			assert.deepStrictEqual(names(board), before)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("sends one add however often it is pressed, and closing it then says nothing was dropped", async () => {
		const { layer } = launch()
		const sent: Array<string> = []
		// the board has not answered yet: the add is on its way
		const held = AddField.toLayer(
			Effect.succeed(({ field }: { readonly field: { readonly name: string } }) =>
				Effect.andThen(
					Effect.sync(() => sent.push(field.name)),
					Effect.never,
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			const add = Locator.inside(adding, HtmlLocator.role("button", { name: "Add column" }))
			yield* page.click(add)
			yield* page.click(add)
			yield* page.click(cancel)
			assert.deepStrictEqual(sent, ["Kind"])
			yield* page.expect(adding).toBeAbsent()
			yield* page
				.expect(Locator.inside(toast, Locator.text("Dropped", { exact: false })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, held)), Effect.runPromise)
	})
})

// SEEN in a browser: Enter on Add a column's Type select sent the form, and the column was added
// with the form still open. Only Add, and Enter in a typed field, send it: Enter on Type is kept
// from the form (the browser's own sending of a form on Enter)
describe("Enter on a column form's Type", () => {
	it("is kept from the form, and adds nothing", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const before = board.tables.get("t1")?.fields.map((field) => field.name)
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			yield* page.focus(HtmlLocator.label("Type"))
			yield* page.press("Enter")
			yield* page.expect(HtmlLocator.role("dialog", { name: "Add a column" })).toExist()
			assert.deepStrictEqual(
				board.tables.get("t1")?.fields.map((field) => field.name),
				before,
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a browser: right after Add a column, a column already there was drawn as a blank sliver,
// header and values gone, until the table was opened again. The grid's columns were given their
// widths by place: the add column's own was handed the new column's width, and a new one made
// for it. Each column keeps its own, by its key, as its cells do
/** The grid's columns, as its colgroup draws them. */
const cols = (root: Parameters<typeof Locator.elements>[0]) =>
	Locator.elements(root).filter((node) => node.tag === "col")

describe("a table's columns, as one is added", () => {
	it("keep each its own width, and the new one comes in with its own", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const before = cols(page.root.get(HtmlLocator.role("grid")))
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			yield* page.click(HtmlLocator.role("button", { name: "Add column" }))
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Kind/u })).toExist()
			const after = cols(page.root.get(HtmlLocator.role("grid")))
			assert.lengthOf(after, before.length + 1)
			// the lead, the title and Size are the columns they were, and so is the add column at the end
			before.slice(0, -1).forEach((col, n) => assert.strictEqual(after[n], col))
			assert.strictEqual(after.at(-1), before.at(-1))
			assert.deepStrictEqual(
				after.map((col) => col.attrs?.["style"]),
				[...before.slice(0, -1), after.at(-2)!, before.at(-1)!].map((col) => col.attrs?.["style"]),
			)
			// the new column's place is a new one, not the add column's
			assert.isFalse(before.includes(after.at(-2)!))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a browser: "Dropped the new column." with its Undo was still up after a later Add
// went through. The form opened again takes it away: for a new column and for a rename
describe("the toast of a dropped column form", () => {
	// the toast, still showing: one that is going has `data-ending-style` while it fades
	const dropped = HtmlLocator.role("dialog", { name: /^Dropped/u }).pipe(
		Locator.and(Locator.not(Locator.attr("data-ending-style"))),
	)
	const adding = HtmlLocator.role("dialog", { name: "Add a column" })

	it("goes when the form is opened again, and stays gone once a column is added", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			yield* page.click(Locator.inside(adding, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(dropped).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.expect(dropped).toBeAbsent()
			yield* page.type(HtmlLocator.label("Column name"), "Effort")
			yield* page.click(Locator.inside(adding, HtmlLocator.role("button", { name: "Add column" })))
			yield* page.expect(HtmlLocator.role("columnheader", { name: /Effort/u })).toExist()
			yield* page.expect(dropped).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes when a column's rename is opened", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ToastedTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a column" }))
			yield* page.type(HtmlLocator.label("Column name"), "Kind")
			yield* page.click(Locator.inside(adding, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(dropped).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /Size.*menu|menu.*Size/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Rename column" }))
			yield* page.expect(dropped).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
