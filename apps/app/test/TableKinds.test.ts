import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { leftOutNote, pastedRows } from "../src/PastedRows.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The kinds a table's column came to have after the first six, each in its cell: added from the
// page, changed by mouse and by keys, gathered, and pasted as text.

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
							children: [TablePage(h, { key: "page", props: { id: "t1", layout: null } })],
						}),
				}),
		}),
})

const bea = (at: number) => person(BEA, at)

const launch = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch" }, bea(2), "k-t1")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(3), "k-f1")
		board.tables.addField("t1", { id: "f_done", name: "Done", kind: "checkbox" }, bea(4), "k-f2")
		board.tables.addRow({ id: "r1", table: "t1", cells: { f_name: "Post" } }, bea(5), "k-r1")
		board.tables.addRow(
			{ id: "r2", table: "t1", cells: { f_name: "Demo", f_done: "Yes" } },
			bea(6),
			"k-r2",
		)
	})

const button = (name: string) => HtmlLocator.role("button", { name })
const header = (name: string) => HtmlLocator.role("columnheader", { name: new RegExp(name, "u") })

describe("a checkbox column", () => {
	it("is added from the page", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Add a column"))
			yield* page.type(HtmlLocator.label("Column name"), "Paid")
			yield* page.change(HtmlLocator.label("Type"), "checkbox")
			yield* page.click(button("Add column"))
			yield* TestHost.settle
			assert.deepInclude(board.tables.get("t1")?.fields.at(-1), { name: "Paid", kind: "checkbox" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is checked with a press, and unchecked with Space", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const boxes = HtmlLocator.role("checkbox", { name: "Done" })
			yield* page.expect(boxes).toHaveCount(2)
			yield* page.click(Locator.inside(HtmlLocator.role("row", { name: /Post/u }), boxes))
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_done"], "Yes")
			yield* page.click(HtmlLocator.role("rowheader", { name: /Demo/u }))
			yield* page.press("ArrowRight")
			yield* page.press(" ")
			yield* TestHost.settle
			assert.isUndefined(board.tables.row("r2")?.cells["f_done"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("groups the rows by whether it is checked", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Done column menu"))
			yield* page.click(Locator.inside(header("Done"), button("Group by this column")))
			yield* page.expect(HtmlLocator.role("gridcell", { name: /^Done: /u })).toHaveCount(2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes a paste of yes and no as spreadsheets write them, and says what it could not read", () => {
		const { board } = launch()
		const fields = board.tables.get("t1")?.fields ?? []
		const pasted = pastedRows("Name\tDone\nA\tTRUE\nB\tno\nC\tmaybe", fields)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_done"]),
			["Yes", null, null],
		)
		assert.strictEqual(
			leftOutNote(pasted.unread),
			"1 cell in row 3 wasn't yes or no, and was left empty.",
		)
	})
})

describe("a column of several choices", () => {
	const tagged = () => {
		const made = launch()
		made.board.tables.addField(
			"t1",
			{ id: "f_tags", name: "Tags", kind: "multi", choices: [{ name: "Web" }, { name: "Phone" }] },
			bea(7),
			"k-tags",
		)
		return made
	}

	it("is added with its choices", async () => {
		const { board, layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(button("Add a column"))
			yield* page.type(HtmlLocator.label("Column name"), "Where")
			yield* page.change(HtmlLocator.label("Type"), "multi")
			yield* page.type(HtmlLocator.label("Choices"), "Web, Phone")
			yield* page.click(button("Add column"))
			yield* TestHost.settle
			assert.deepInclude(board.tables.get("t1")?.fields.at(-1), {
				kind: "multi",
				choices: [{ name: "Web" }, { name: "Phone" }],
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes several picks in one opening, and shows each", async () => {
		const { board, layer } = tagged()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.click(HtmlLocator.role("rowheader", { name: /Post/u }))
			yield* page.press("ArrowRight")
			yield* page.press("ArrowRight")
			yield* page.press("Enter")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Web" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Phone" }))
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Web\nPhone")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Web" }))
			yield* TestHost.settle
			assert.strictEqual(board.tables.row("r1")?.cells["f_tags"], "Phone")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is pasted as names with commas, and left empty when one is not a choice", () => {
		const { board } = tagged()
		const fields = board.tables.get("t1")?.fields ?? []
		const pasted = pastedRows("Name\tTags\nA\tPhone, Web\nB\tWeb, Desk", fields)
		assert.deepStrictEqual(
			pasted.rows.map((row) => row["f_tags"]),
			["Phone\nWeb", null],
		)
	})
})
