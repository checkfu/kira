import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { UndoTable } from "../src/table/UndoTable.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { color } from "../src/ui/uicontext/components/tokens.stylex.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: in a table a person could add a row and never remove one. Rows picked by their numbers now
// offer Archive in the selection's bar, and Delete does the same while rows are picked.

const TheTable = Html.component({
	name: "TheTable",
	props: Schema.Struct({ away: Schema.optional(Schema.Boolean) }),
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
						// the app's toaster, so a toast's words are on the page
						Toaster(h, {
							children: [
								UndoTable(h, { key: "undo-table", props: { current: h.props.away ? null : "t1" } }),
								!h.props.away &&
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
		board.tables.addRow(
			{ id: "r2", table: "t1", cells: { f_name: "Record the demo", f_size: 2 } },
			person(BEA, 6),
			"k-r2",
		)
		board.tables.addRow(
			{ id: "r3", table: "t1", cells: { f_name: "Book the room", f_size: 1 } },
			person(BEA, 7),
			"k-r3",
		)
	})

const pick = (title: string) => HtmlLocator.role("checkbox", { name: `Select ${title}` })
const bar = HtmlLocator.role("toolbar", { name: "Launch tasks: selected rows" })
// the rows toast, still showing: one that is going has `data-ending-style` while it fades
const showing = HtmlLocator.role("dialog", { name: "Archived 1 row" }).pipe(
	Locator.and(Locator.not(Locator.attr("data-ending-style"))),
)

describe("a table's rows, archived from the grid", () => {
	it("picked by their numbers, go on Archive in the bar, and a toast says how many", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(pick("Write the post"))
			yield* page.click(pick("Record the demo"))
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
			assert.deepStrictEqual(
				["r1", "r2", "r3"].map((id) => board.tables.row(id)?.archived),
				[true, true, false],
			)
			yield* page.expect(Locator.text("Archived 2 rows")).toExist()
			yield* page.expect(Locator.text("Write the post")).toBeAbsent()
			yield* page.expect(Locator.text("Record the demo")).toBeAbsent()
			yield* page.expect(Locator.text("Book the room")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: "Archived 1 row" offered no way back but finding the archived rows and restoring them
	it.each([false, true])("undoes an archive and a restore (left the table: %s)", async (away) => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(pick("Write the post"))
			yield* page.click(pick("Record the demo"))
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
			const toast = HtmlLocator.role("region", { name: "Notifications" })
			yield* page.expect(Locator.inside(toast, Locator.text("Archived 2 rows"))).toExist()
			page.root.setProps({ away })
			yield* TestHost.settle
			yield* page.click(Locator.inside(toast, HtmlLocator.role("button", { name: "Undo" })))
			yield* TestHost.settle
			page.root.setProps({})
			yield* TestHost.settle
			assert.deepStrictEqual(
				["r1", "r2", "r3"].map((id) => board.tables.row(id)?.archived),
				[false, false, false],
			)
			yield* page.expect(Locator.text("Write the post")).toExist()
			yield* page.expect(Locator.text("Record the demo")).toExist()
			// the undo says so, and its own Undo archives them again
			yield* page.expect(Locator.inside(toast, Locator.text("Restored 2 rows"))).toExist()
			page.root.setProps({ away })
			yield* TestHost.settle
			yield* page.click(Locator.inside(toast, HtmlLocator.role("button", { name: "Undo" })))
			yield* TestHost.settle
			page.root.setProps({})
			yield* TestHost.settle
			assert.deepStrictEqual(
				["r1", "r2", "r3"].map((id) => board.tables.row(id)?.archived),
				[true, true, false],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: "Archived 1 row · Undo" was gone in a few seconds, and the tester missed their Undo
	it("the toast with Undo stays past a plain toast's time, then goes on its own", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(pick("Write the post"))
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
			yield* page.expect(showing).toExist()
			// a plain toast is gone by now
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			yield* page.expect(showing).toExist()
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			yield* page.expect(showing).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("picked, go on Delete too; with none picked, Delete clears the cell and archives nothing", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			const size = HtmlLocator.role("gridcell", { name: /^1$/u })
			yield* page.click(size)
			yield* page.press("Delete")
			assert.strictEqual(board.tables.row("r3")?.archived, false)
			assert.strictEqual(board.tables.row("r3")?.cells["f_size"] ?? null, null)
			yield* page.click(pick("Book the room"))
			// focus on another row's cell: the picked rows go, and that cell keeps its value
			yield* page.click(HtmlLocator.role("gridcell", { name: /^3$/u }))
			yield* page.press("Delete")
			assert.strictEqual(board.tables.row("r3")?.archived, true)
			assert.strictEqual(board.tables.row("r1")?.archived, false)
			assert.strictEqual(board.tables.row("r1")?.cells["f_size"], 3)
			yield* page.expect(Locator.text("Archived 1 row")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a table's archived rows", () => {
	it("show from More, dimmed and read-only, and picked ones offer Restore in place of Archive", async () => {
		const { board, layer } = launch()
		board.tables.editRow("r2", "archived", false, true, person(BEA, 8), "k-a2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.expect(Locator.text("Record the demo")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Show archived rows" }))
			// the archived row is there, read-only, after the live ones
			yield* page.expect(Locator.text("Record the demo")).toExist()
			yield* page
				.expect(HtmlLocator.role("row", { name: /Record the demo/u }))
				.toHaveAttribute("aria-disabled", "true")
			yield* page.click(pick("Record the demo"))
			yield* page
				.expect(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
				.toBeAbsent()
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Restore" })))
			assert.strictEqual(board.tables.row("r2")?.archived, false)
			yield* page.expect(Locator.text("Restored 1 row")).toExist()
			// back among the live rows: hidden again, it stays
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Hide archived rows" }))
			yield* page.expect(Locator.text("Record the demo")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** The dim a read-only cell takes, as the grid's own styles write it. */
const dims = stylex.create({ locked: { color: color.muted } })
const dimmed = (node: Locator.Node) => {
	const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
	return String(sx(dims.locked).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")
		.every((one) => has.has(one))
}

// SEEN on the stage: with archived rows shown, an archived row's name looked like a live row's;
// only its other cells were dim. Its name is dim too now, as the rest of the row is.
describe("an archived row shown in its table", () => {
	it("has its name dim, as its other cells are, and a live row's name is not", async () => {
		const { board, layer } = launch()
		board.tables.editRow("r2", "archived", false, true, person(BEA, 8), "k-a2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Show archived rows" }))
			const [archived] = page.root.all(HtmlLocator.role("rowheader", { name: /Record the demo/u }))
			const [live] = page.root.all(HtmlLocator.role("rowheader", { name: /Book the room/u }))
			assert.isDefined(archived)
			assert.isDefined(live)
			// the matcher is the grid's: the row's other cells were dim already
			const cells = page.root.all(
				Locator.inside(
					HtmlLocator.role("row", { name: /Record the demo/u }),
					HtmlLocator.role("gridcell"),
				),
			)
			assert.isTrue(cells.some(dimmed), "other cells dim")
			assert.isTrue(dimmed(archived), "archived name dim")
			assert.isFalse(dimmed(live))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the rows picked in a table", () => {
	it("are let go once Archive or Restore runs: the bar goes, so a second click hits nothing", async () => {
		const { board, layer } = launch()
		board.tables.editRow("r2", "archived", false, true, person(BEA, 8), "k-a2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Show archived rows" }))
			yield* page.click(pick("Record the demo"))
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Restore" })))
			assert.strictEqual(board.tables.row("r2")?.archived, false)
			// restored and among the live rows, it is not picked: no bar offers Archive in Restore's place
			yield* page.expect(bar).toBeAbsent()
			yield* page.expect(pick("Record the demo")).toBeChecked(false)
			yield* page.click(pick("Book the room"))
			yield* page.click(Locator.inside(bar, HtmlLocator.role("button", { name: "Archive" })))
			assert.strictEqual(board.tables.row("r3")?.archived, true)
			yield* page.expect(bar).toBeAbsent()
			yield* page.expect(pick("Book the room")).toBeChecked(false)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are let go when archived rows are shown or hidden", async () => {
		const { board, layer } = launch()
		board.tables.editRow("r2", "archived", false, true, person(BEA, 8), "k-a2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Book the room")).toExist()
			yield* page.click(pick("Book the room"))
			yield* page.expect(bar).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Show archived rows" }))
			yield* page.expect(Locator.text("Record the demo")).toExist()
			yield* page.expect(bar).toBeAbsent()
			yield* page.click(pick("Record the demo"))
			yield* page.expect(bar).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Hide archived rows" }))
			yield* page.expect(bar).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
