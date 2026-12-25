import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { PAGES_AT_ONCE, readingOf, readingWords, readsOn } from "../src/table/Reading.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { LINES_LOOKED_AT } from "@kira/board/RowsMoved"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: a filter on a table of over 200 rows looked through the first 200 alone, and said "3 of 200
// rows" as if those were all. What answers about a table reads all of it, and says so until it has.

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
								// what listens to the workspace's pulse, as in the app
								LiveIssues(h, { key: "live" }),
								TablePage(h, { key: "page", props: { id: "t1", layout: null } }),
							],
						}),
				}),
		}),
})

const ADA = "ada@example.com"
const bea = (at: number) => person(BEA, at)

/** 450 rows, three pages: row 3 and row 449 are Overdue, the rest Fine, each smaller than the one before. */
const long = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Invoices" }, bea(3), "k-t1")
		board.tables.addField("t1", { id: "name", name: "Name", kind: "text" }, bea(4), "k-f0")
		board.tables.addField("t1", { id: "state", name: "State", kind: "text" }, bea(5), "k-f1")
		board.tables.addField("t1", { id: "size", name: "Size", kind: "number" }, bea(6), "k-f2")
		for (let n = 0; n < 450; n++) {
			const state = n === 3 || n === 449 ? "Overdue" : "Fine"
			board.tables.addRow(
				{ id: `r${n}`, table: "t1", cells: { name: `Row ${n}`, state, size: 450 - n } },
				bea(10 + n),
				`k-r${n}`,
			)
		}
	})

const rows = (root: TestHost.TestElement) =>
	Locator.all(root, HtmlLocator.role("checkbox", { name: /^Select(?! all rows$)/u })).map((pick) =>
		(HtmlLocator.nameOf(root, pick) ?? "").replace(/^Select ?/u, ""),
	)

describe("a table of more rows than one page", () => {
	// SEEN: 260 rows said "200 rows" at the foot of the grid, over Show more rows
	it("says how many rows there are, not how many were read, until it has them all", async () => {
		const { layer } = long()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("200 of 450 rows")).toExist()
			const more = HtmlLocator.role("button", { name: "Show more rows" })
			yield* page.click(more)
			yield* page.expect(Locator.text("400 of 450 rows")).toExist()
			yield* page.click(more)
			yield* page.expect(Locator.text("450 rows")).toExist()
			yield* page.expect(Locator.text("of 450", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	it("a filter finds the match on the last page, and counts every row", async () => {
		const { board, layer } = long()
		const filter = { id: "f", field: "state", op: "is" as const, value: "Overdue" }
		board.tables.changeView("t1", { _tag: "Filtered", view: "first", filter }, bea(900), "v")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			assert.deepStrictEqual(rows(page.root.container), ["Row 3", "Row 449"])
			yield* page.expect(Locator.text("2 of 450 rows")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Show more rows" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a plain grid reads a page; Find, and a sort, read the rest", async () => {
		const { board, layer } = long()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Show more rows" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Find" }))
			yield* page.type(HtmlLocator.role("searchbox", { name: "Find rows" }), "overdue")
			assert.deepStrictEqual(rows(page.root.container), ["Row 3", "Row 449"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const sort = [{ field: "size", direction: "asc" as const }]
		board.tables.changeView("t1", { _tag: "Sorted", view: "first", sort }, bea(901), "s")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			assert.strictEqual(rows(page.root.container)[0], "Row 449", "the smallest of all 450")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a page open while someone else changes the table", () => {
	const ada = (at: number) => person(ADA, at)
	/** The page of the long table, filtered to Overdue, where Ada changes it and the page hears of it. */
	const beside = async (
		change: (board: ReturnType<typeof long>["board"]) => void,
		seen: ReadonlyArray<string>,
		count: string,
	) => {
		const { board, layer, pulse } = long()
		board.people.invite(ADA, bea(800))
		board.people.join(ADA, "Ada", ada(801))
		const filter = { id: "f", field: "state", op: "is" as const, value: "Overdue" }
		board.tables.changeView("t1", { _tag: "Filtered", view: "first", filter }, bea(900), "v")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			assert.deepStrictEqual(rows(page.root.container), ["Row 3", "Row 449"])
			change(board)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.deepStrictEqual(rows(page.root.container), seen)
			yield* page.expect(Locator.text(count)).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	}

	it("a row they edit out of the filter leaves, and one they edit into it comes", async () => {
		await beside(
			(board) => {
				board.tables.setCells("r449", { state: "Overdue" }, { state: "Fine" }, ada(1000), "e1")
				board.tables.setCells("r7", { state: "Fine" }, { state: "Overdue" }, ada(1001), "e2")
			},
			["Row 3", "Row 7"],
			"2 of 450 rows",
		)
	})

	it("a row they archive leaves", async () => {
		await beside(
			(board) => board.tables.editRow("r3", "archived", false, true, ada(1000), "a"),
			["Row 449"],
			"1 of 449 rows",
		)
	})

	it("is right after more changes than the board looks through, as when it was asleep", async () => {
		await beside(
			(board) => {
				board.tables.setCells("r449", { state: "Overdue" }, { state: "Fine" }, ada(1000), "e1")
				board.tables.editRow("r3", "archived", false, true, ada(1001), "a")
				board.tables.setCells("r7", { state: "Fine" }, { state: "Overdue" }, ada(1002), "e2")
				for (let n = 0; n <= LINES_LOOKED_AT; n++) {
					const was = n === 0 ? "Row 8" : `Name ${n - 1}`
					board.tables.setCells("r8", { name: was }, { name: `Name ${n}` }, ada(1010 + n), `n${n}`)
				}
				// the last word said is past what one answer looks through: it has to be read whole
				assert.deepStrictEqual(
					board.tables.rowsMoved("t1", board.lastLine() - LINES_LOOKED_AT - 1),
					{
						_tag: "Whole",
					},
				)
			},
			["Row 7"],
			"1 of 449 rows",
		)
	})
})

describe("what is said of a table's reading", () => {
	const said = (
		read: number,
		total: number | null,
		more: "End" | "Available" | "Loading" | "Failed",
	) => readingWords(readingOf([{ read, pages: read / 200, total, more }]), 3)
	it("says how far it is until every row is read, and how far it got when it stops short", () => {
		assert.strictEqual(said(200, 1240, "Available"), "Looking through 200 of 1,240 rows")
		assert.strictEqual(said(400, 1240, "Loading"), "Looking through 400 of 1,240 rows")
		assert.strictEqual(said(1240, 1240, "End"), "3 of 1,240 rows")
		assert.strictEqual(said(5000, 12_000, "Available"), "3 found in 5,000 of 12,000 rows")
		assert.strictEqual(
			said(400, 1240, "Failed"),
			"3 found in 400 of 1,240 rows: the rest couldn't be read",
		)
		assert.strictEqual(said(200, null, "Available"), "Looking through the first 200 rows")
	})
	it("reads as many again once one more page was asked for, however many rows left meanwhile", () => {
		const on = (pages: number, read = pages * 200) =>
			readsOn({ read, pages, total: 12_000, more: "Available" })
		assert.isTrue(on(PAGES_AT_ONCE - 1))
		assert.isFalse(on(PAGES_AT_ONCE))
		assert.isFalse(on(PAGES_AT_ONCE, 4990))
		assert.isTrue(on(PAGES_AT_ONCE + 1))
		assert.isFalse(on(2 * PAGES_AT_ONCE))
	})
	it("sorted or grouped alone, says so only while rows are missing", () => {
		const words = (more: "End" | "Available", read: number) =>
			readingWords(readingOf([{ read, pages: read / 200, total: 12_000, more }]), null)
		assert.isNull(words("End", 450))
		assert.strictEqual(words("Available", 5000), "Shows 5,000 of 12,000 rows")
	})
})
