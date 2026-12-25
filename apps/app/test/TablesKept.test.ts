import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { MAY_BE_PASTED, pasteAtRest, TablePage } from "../src/TablePage.ts"
import { notKept, OVERTAKEN, TOO_LONG } from "../src/table/Cells.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a person wrote in Tables, kept when the board does not take it.
//
// SEEN: "Paste rows" refused, and the refusal was said on the page behind the dialog: the person
// saw the dialog sit there with nothing said. And a cell whose save failed for any reason but
// someone else's write put the old value back, the editor shut, and the words typed were gone.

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
							children: TablePage(h, {
								key: "page",
								props: { id: "t1", layout: null },
							}),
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
		board.tables.addField(
			"t1",
			{ id: "f_notes", name: "Notes", kind: "text" },
			person(BEA, 4),
			"k-f3",
		)
		board.tables.addRow(
			{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_size: 3, f_notes: "Short" } },
			person(BEA, 5),
			"k-r1",
		)
	})

describe("a paste the board refuses", () => {
	it("is said in the dialog, with the rows still written there", async () => {
		// nothing takes uploads here, so the paste is refused
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Write the post")).toExist()
			const dialog = HtmlLocator.role("dialog", { name: "Paste rows" })
			const written = "Name\tSize\nDraw\t2\nShip\t4"
			yield* page.click(HtmlLocator.role("button", { name: "Paste rows" }))
			yield* page.type(HtmlLocator.label("Rows"), written)
			yield* page.click(HtmlLocator.role("button", { name: "Bring them in" }))
			// the refusal is in the dialog, and said once: not again on the page behind it
			yield* page.expect(Locator.inside(dialog, HtmlLocator.role("alert"))).toExist()
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(1)
			// the rows are still written, to send again
			yield* page.expect(HtmlLocator.label("Rows")).toHaveValue(written)
			yield* page.expect(Locator.text("2 rows into Name, Size.")).toExist()
			yield* page
				.expect(
					Locator.inside(dialog, Locator.tag("button").pipe(Locator.and(Locator.attr("disabled")))),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("comes back as it was after Back or a reload: the rows and why, nothing on its way", () => {
		const refused = { _tag: "Refused", text: "Draw\t2", reason: "No." } as const
		assert.deepStrictEqual(pasteAtRest(refused), refused)
		assert.deepStrictEqual(pasteAtRest({ _tag: "Sending", text: "Draw\t2" }), {
			_tag: "Sent",
			note: MAY_BE_PASTED,
		})
	})
})

describe("a cell whose save fails", () => {
	it("keeps the words typed in its editor, and says why", async () => {
		// more words than a cell holds: they cannot be sent, and nobody else wrote the cell
		const words = `${"word ".repeat(2000)}and more`
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^Short$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Notes/u })
			yield* page.type(editor, words)
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_notes"], "Short")
			// the words are back in the cell's editor, to send again or copy
			yield* page.expect(editor).toHaveValue(words)
			yield* page.expect(editor).toHaveAttribute("aria-invalid", "true")
			// and why is said
			yield* page.expect(Locator.text(TOO_LONG)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("an open cell editor holding words not saved", () => {
	it("says under it why, when the cell's own check refuses them", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Size/u })
			yield* page.type(editor, "12.5Kept words 77")
			yield* page.submit(editor)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
			yield* page.expect(editor).toHaveValue("12.5Kept words 77")
			// said where the person is looking, as an alert, and tied to the editor
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(/Size takes a number\./u)
			yield* page.expect(editor).toHaveAttribute("aria-invalid", "true")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says under it why, when the words were refused and put back", async () => {
		const words = `${"word ".repeat(2000)}and more`
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("gridcell", { name: /^Short$/u }))
			yield* page.press("Enter")
			const editor = HtmlLocator.role("textbox", { name: /Notes/u })
			yield* page.type(editor, words)
			yield* page.submit(editor)
			yield* page.expect(editor).toHaveValue(words)
			yield* page.expect(HtmlLocator.role("alert")).toHaveText(TOO_LONG)
			// the toast says where the words are, not that the old value is back
			yield* page.expect(Locator.text("Your words are still in the cell")).toExist()
			yield* page.expect(Locator.text("The old value is back.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a cell someone else wrote first", () => {
	it("shows theirs with the editor shut, and says the words that were not kept", async () => {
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
			// theirs is in the cell: these words are not put back over it
			yield* page.expect(editor).toBeAbsent()
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^8$/u })).toExist()
			yield* page.expect(Locator.text(`${OVERTAKEN} Yours was: 5`)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN: these were said by ids ("look_row_1 · Name"), of "A record", and that "the old value is
// back" in a row that was gone, with nothing to copy the words by
describe("a cell whose row or column went before what was typed in it was kept", () => {
	const typed = Effect.fnUntraced(function* (went: () => void) {
		const page = yield* HtmlPlay.make(TheTable, {})
		yield* page.click(HtmlLocator.role("gridcell", { name: /^Short$/u }))
		yield* page.press("Enter")
		const editor = HtmlLocator.role("textbox", { name: /Notes/u })
		yield* page.type(editor, "Long words")
		went()
		yield* page.submit(editor)
		yield* page.expect(Locator.text("You wrote: “Long words”")).toExist()
		yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toExist()
		yield* page.expect(Locator.text("The old value is back.", { exact: false })).toBeAbsent()
		yield* page.expect(Locator.text("A record", { exact: false })).toBeAbsent()
		return page
	})

	it("is said by its names, with the words to copy, when the row was archived", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* typed(() =>
				board.tables.editRow("r1", "archived", false, true, person(BEA, 30), "k-away"),
			)
			yield* page
				.expect(
					Locator.text("Couldn't save Notes of “Write the post”. That row was archived.", {
						exact: false,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is said the same way when the column was retired", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* typed(() =>
				board.tables.editField("t1", "f_notes", { retired: true }, person(BEA, 30), "k-retired"),
			)
			yield* page.expect(Locator.text("Notes is retired", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a cell's write the board did not keep", () => {
	it("says why with the words written, for when another cell's editor is open by then", () => {
		assert.strictEqual(
			notKept("Couldn't reach the workspace.", "Ship it"),
			"Couldn't reach the workspace. Yours was: Ship it",
		)
		assert.strictEqual(
			notKept("Couldn't reach the workspace.", null),
			"Couldn't reach the workspace.",
		)
	})
})
