import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/DoorSchemas"
import { FIRST_VIEW } from "@kira/board/TableViews"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { columnChanges } from "../src/table/Columns.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table's columns: their widths, their order and which are hidden are the table's, for everyone.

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

const tasks = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch tasks" }, bea(3), "k-t1")
		for (const [n, name] of ["Name", "Size", "Due"].entries()) {
			board.tables.addField("t1", { id: `f${n}`, name, kind: "text" }, bea(4 + n), `k-f${n}`)
		}
		board.tables.addRow({ id: "r1", table: "t1", cells: { f0: "Write" } }, bea(9), "k-r1")
	})

const header = (name: string) => HtmlLocator.role("columnheader", { name: new RegExp(name, "u") })
const headers = (root: TestHost.TestElement) =>
	Locator.all(root, HtmlLocator.role("columnheader"))
		.map((each) => HtmlLocator.nameOf(root, each) ?? "")
		.filter((name) => /Name|Size|Due/u.test(name))
		.map((name) => /Name|Size|Due/u.exec(name)?.[0])

describe("a table's columns", () => {
	it("shows the same columns as get when an older view tried to hide the title", async () => {
		const { board, layer } = tasks()
		const { act, get } = makeDoor(board)
		const call: DoorCall = { actor: bea(10), link: (path) => path, newId: (type) => `${type}_1` }
		act({ command: "TableSetView", input: { table: "t1", columns: ["Due", "Size"] } }, call)
		board.tables.changeView(
			"t1",
			{ _tag: "Shown", view: "first", field: "f0", shown: false },
			bea(11),
			"legacy",
		)
		const view = get({ table: "t1" }, call).table?.views[0]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const expected = ["Name", "Due", "Size"]
			assert.deepStrictEqual(headers(page.root.container), expected)
			assert.deepStrictEqual(view?.columns, expected)
			assert.isUndefined(view?.hidden)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a column widened, moved or hidden is kept on the table, and Properties shows it again", async () => {
		const { board, layer } = tasks()
		const view = () => board.tables.get("t1")?.views[0]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			const root = page.root.container
			yield* TestHost.settle
			assert.deepStrictEqual(headers(root), ["Name", "Size", "Due"])
			// the keys on a header do what dragging it, or its edge, does
			yield* page.click(header("Due"))
			yield* page.keydown(header("Due"), "ArrowLeft", { alt: true, shift: true })
			assert.deepStrictEqual(headers(root), ["Name", "Due", "Size"])
			assert.deepStrictEqual(view()?.order, ["f2", "f1"])
			yield* page.keydown(header("Due"), "ArrowRight", { alt: true, shift: false })
			assert.deepStrictEqual(view()?.widths, { f2: 236 })

			yield* page.click(HtmlLocator.role("button", { name: "Size column menu" }))
			yield* page.click(
				Locator.inside(header("Size"), HtmlLocator.role("button", { name: "Hide column" })),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(headers(root), ["Name", "Due"])
			assert.deepStrictEqual(view()?.hidden, ["f1"])
			yield* page.click(HtmlLocator.role("button", { name: "Properties, 1 hidden" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Due" }))
			assert.deepStrictEqual(headers(root), ["Name"])
			yield* page.click(HtmlLocator.role("menuitem", { name: "Show all" }))
			assert.deepStrictEqual(headers(root), ["Name", "Due", "Size"])
			assert.deepStrictEqual(view()?.hidden, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps only what moved, and the title's width under its field", () => {
		const title = { id: "f0", name: "Name", kind: "text" as const, choices: [], retired: false }
		const held = { ...FIRST_VIEW, hidden: ["f2"], widths: { f0: 300 } }
		const same = { order: [], hidden: ["f2"], widths: { title: 300 }, sort: [], groupBy: null }
		assert.deepStrictEqual(columnChanges(held, title, same), [])
		assert.deepStrictEqual(
			columnChanges(held, title, { ...same, hidden: [], widths: { title: 340 } }),
			[
				{ _tag: "Widened", view: "first", field: "f0", width: 340 },
				{ _tag: "Shown", view: "first", field: "f2", shown: true },
			],
		)
		assert.deepStrictEqual(
			columnChanges(held, title, {
				...same,
				sort: [{ key: "title", direction: "asc" }],
				groupBy: "f1",
			}),
			[
				{ _tag: "Sorted", view: "first", sort: [{ field: "f0", direction: "asc" }] },
				{ _tag: "Grouped", view: "first", group: "f1" },
			],
		)
	})
})
