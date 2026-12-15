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
									props: { id: "t1", layout: null, site: "https://kira.test" },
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

// A table's rows grouped by a column with choices (a choice, a status, a person), on the page
// alone: nothing is sent to the board. A column of words, numbers or dates offers no grouping.

/** The groups' header cells, top to bottom, as a screen reader names them. */
const GROUPS = HtmlLocator.role("gridcell", { name: /^Stage: /u })

const groupsShown = (root: TestHost.TestElement) =>
	Locator.all(root, GROUPS).map((cell) => HtmlLocator.nameOf(root, cell) ?? "")

const header = (name: string) => HtmlLocator.role("columnheader", { name: new RegExp(name, "u") })

const columnMenu = (name: string) => HtmlLocator.role("button", { name: `${name} column menu` })

const inMenu = (column: string, item: string) =>
	Locator.inside(header(column), HtmlLocator.role("button", { name: item }))

describe("a table's rows, grouped by a column", () => {
	it("group under each choice from the column's menu, and Ungroup lets them go", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			assert.deepStrictEqual(groupsShown(root), [], "not grouped at first")
			yield* page.click(columnMenu("Stage"))
			yield* page.click(inMenu("Stage", "Group by this column"))
			yield* TestHost.settle
			// a group for each choice a row holds, in the choices' own order, each with its count
			assert.deepStrictEqual(groupsShown(root), [
				"Stage: Idea, 1 row",
				"Stage: Doing, 1 row",
				"Stage: Done, 1 row",
			])
			// the page's alone: the table on the board is as it was
			assert.strictEqual(board.tables.row("r1")?.cells["f_stage"], "Doing")
			yield* page.click(columnMenu("Stage"))
			yield* page.click(inMenu("Stage", "Ungroup"))
			yield* TestHost.settle
			assert.deepStrictEqual(groupsShown(root), [], "ungrouped")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is offered on a column with choices, and not on one of words, numbers or dates", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.click(columnMenu("Owner"))
			yield* page.expect(inMenu("Owner", "Group by this column")).toExist()
			for (const column of ["Name", "Size", "Due"]) {
				yield* page.click(columnMenu(column))
				// the menu is open: its sorts are there, its grouping is not
				yield* page.expect(inMenu(column, "Sort ascending")).toExist()
				yield* page.expect(inMenu(column, "Group by this column")).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
