import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AddRow, AddRows, SetCells } from "../src/Kira.ts"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Line } from "./cutLine.ts"
import { overLine } from "./cutLine.ts"
import { StageMessage, BEA, world } from "./world.ts"

// SEEN in a browser: a cell edited twice in a few seconds was refused the second time, "Someone
// changed this cell just now", with nobody else there. The second write named the first's words
// as what it saw, and reached the board while the first was still on its way: the board still held
// the old words, so it said they had changed. A write waits for the one before it.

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
							view: () => TablePage(h, { key: "page", props: { id: "t1", layout: null } }),
						}),
				}),
		}),
})

describe("a cell written twice while the first write is on its way", () => {
	it("keeps the second, and says nobody else changed it", async () => {
		const gate = Deferred.makeUnsafe<void>()
		let writes = 0
		// the first write is held back; any later one is taken at once
		const held = Effect.suspend(() => (writes++ === 0 ? Deferred.await(gate) : Effect.void))
		const { board, layer } = world(
			(b) => {
				b.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
				b.tables.addField(
					"t1",
					{ id: "f_name", name: "Name", kind: "text" },
					person(BEA, 3),
					"k-f1",
				)
				b.tables.addField(
					"t1",
					{ id: "f_notes", name: "Notes", kind: "text" },
					person(BEA, 4),
					"k-f2",
				)
				b.tables.addRow(
					{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_notes: "Short" } },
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
			held,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const editor = HtmlLocator.role("textbox", { name: /Notes/u })
			yield* page.click(HtmlLocator.role("gridcell", { name: /^Short$/u }))
			yield* page.press("Enter")
			yield* page.type(editor, "One")
			yield* page.submit(editor)
			// the first is still on its way: the cell shows it, and the board does not hold it yet
			yield* page.click(HtmlLocator.role("gridcell", { name: /^One$/u }))
			yield* page.press("Enter")
			yield* page.type(editor, "Two")
			yield* page.submit(editor)
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_notes"], "Two")
			yield* page.expect(Locator.text("Someone changed this cell just now")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a row's name cleared", () => {
	it("comes back with the undo key: an empty name is what was left there, not someone's change", async () => {
		const { board, layer } = world((b) => {
			b.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			b.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f1")
			b.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post" } },
				person(BEA, 4),
				"k-r1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Write the post/u }))
			yield* page.press("Delete")
			yield* TestHost.settle
			assert.isUndefined(board.tables.row("r1")?.cells["f_name"])
			yield* page.press("z", { meta: true })
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_name"], "Write the post")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a cell written while the board can't be reached", () => {
	// SEEN: it was refused, and what was typed was gone with the page unless sent again by hand
	it("reaches it once it can be, the last words last", async () => {
		const { board, layer } = world((b) => {
			b.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			b.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f1")
			b.tables.addField(
				"t1",
				{ id: "f_notes", name: "Notes", kind: "text" },
				person(BEA, 4),
				"k-f2",
			)
			b.tables.addRow(
				{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_notes: "Short" } },
				person(BEA, 5),
				"k-r1",
			)
		})
		const line: Line = { is: "cut" }
		const writes = Layer.fresh(SetCells.layer).pipe(Layer.provide(overLine(line, "RowCells")))
		const notes = () => board.tables.row("r1")?.cells["f_notes"]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const editor = HtmlLocator.role("textbox", { name: /Notes/u })
			for (const [was, now] of [
				["Short", "One"],
				["One", "Two"],
			] as const) {
				yield* page.click(HtmlLocator.role("gridcell", { name: was }))
				yield* page.press("Enter")
				yield* page.type(editor, now)
				yield* page.submit(editor)
			}
			yield* TestClock.adjust("15 seconds")
			assert.strictEqual(notes(), "Short")
			line.is = "losing answers"
			yield* TestClock.adjust("10 seconds")
			line.is = "up"
			yield* TestClock.adjust("15 seconds")
			yield* TestHost.settle
			assert.strictEqual(notes(), "Two")
			yield* page.expect(Locator.text("Someone changed this cell just now")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(writes, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
	})
})

describe("rows added while the board can't be reached", () => {
	const table = () =>
		world((b) => {
			b.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
			b.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f1")
			b.tables.addRow({ id: "r1", table: "t1", cells: { f_name: "First" } }, person(BEA, 4), "k-r1")
		})
	const back = (line: Line) =>
		Effect.gen(function* () {
			// two misses and a landed call whose answer is lost, then the network is back
			yield* TestClock.adjust("2 seconds")
			line.is = "losing answers"
			yield* TestClock.adjust("10 seconds")
			line.is = "up"
			yield* TestClock.adjust("15 seconds")
			yield* TestHost.settle
		})

	// SEEN: New row was refused, and pressed again and again it did nothing till the network was back
	it("are made once each when it can be, one for each press", async () => {
		const { board, layer } = table()
		const line: Line = { is: "cut" }
		const adds = Layer.fresh(AddRow.layer).pipe(Layer.provide(overLine(line, "RowAdd")))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* page.click(HtmlLocator.role("button", { name: "New row" }))
			yield* back(line)
			assert.strictEqual(board.tables.rows("t1", { take: 20 }).rows.length, 3)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(adds, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
	})

	// SEEN: a paste waited behind a Retry button, and was gone with the page
	it("by a paste are made once, with nothing to press", async () => {
		const { board, layer } = table()
		const line: Line = { is: "cut" }
		const adds = Layer.fresh(AddRows.layer).pipe(Layer.provide(overLine(line, "RowsPaste")))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /First/u }))
			yield* page.fire(HtmlLocator.role("grid"), "paste", { text: "One\nTwo\nThree", files: [] })
			yield* back(line)
			yield* page.expect(HtmlLocator.role("button", { name: "Retry paste" })).toBeAbsent()
			assert.deepStrictEqual(
				board.tables.rows("t1", { take: 20 }).rows.map((row) => row.cells["f_name"]),
				["One", "Two", "Three"],
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(adds, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
	})
})
