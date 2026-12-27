import { FIRST_VIEW } from "@kira/board/TableViews"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { UndoTable } from "../src/table/UndoTable.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table's views: a tab each, with its own layout, filters, sort and group, for everyone.

/** Table t1's page at an address: one of its views, or its first. */
const tableAt = (view?: string) =>
	Html.component({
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
							Toaster(h, {
								children: [
									UndoTable(h, {
										key: "undo-table",
										props: { current: h.props.away ? null : "t1" },
									}),
									!h.props.away &&
										TablePage(h, {
											key: "page",
											props: { id: "t1", layout: null, ...(view === undefined ? {} : { view }) },
										}),
								],
							}),
					}),
			}),
	})

const bea = (at: number) => person(BEA, at)

const tasks = () =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch tasks" }, bea(3), "k-t1")
		board.tables.addField("t1", { id: "name", name: "Name", kind: "text" }, bea(4), "k-f0")
		board.tables.addField("t1", { id: "size", name: "Size", kind: "number" }, bea(5), "k-f1")
		board.tables.addField(
			"t1",
			{ id: "stage", name: "Stage", kind: "status", choices: [{ name: "Doing", group: "doing" }] },
			bea(6),
			"k-f2",
		)
		for (const [n, [name, size, stage]] of (
			[
				["Write", 3, "Doing"],
				["Record", 10, null],
				["Book", 5, "Doing"],
			] as const
		).entries()) {
			board.tables.addRow(
				{ id: `r${n}`, table: "t1", cells: { name, size, stage } },
				bea(9 + n),
				`k-r${n}`,
			)
		}
	})

const { id: _, ...plain } = FIRST_VIEW
const button = (name: string) => HtmlLocator.role("button", { name })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const TABS = Locator.inside(
	HtmlLocator.role("navigation", { name: "Views" }),
	HtmlLocator.role("link"),
)
const tabs = (root: TestHost.TestElement) =>
	Locator.all(root, TABS).map((tab) => HtmlLocator.nameOf(root, tab))
const rows = (root: TestHost.TestElement) =>
	Locator.all(root, HtmlLocator.role("checkbox", { name: /^Select(?! all rows$)/u })).map((pick) =>
		(HtmlLocator.nameOf(root, pick) ?? "").replace(/^Select ?/u, ""),
	)

describe("a table's views", () => {
	it("each tab keeps its own layout, filters and sort", async () => {
		const { board, layer } = tasks()
		const view = (id: string) => board.tables.get("t1")?.views.find((each) => each.id === id)
		const add = (id: string, as: typeof plain, at: number) =>
			board.tables.changeView("t1", { _tag: "Added", view: id, as }, bea(at), `v${at}`)
		add(
			"big",
			{
				...plain,
				name: "Biggest",
				sort: [{ field: "size", direction: "desc" }],
				filters: [{ id: "f", field: "size", op: "gt", value: 4 }],
			},
			20,
		)
		add("board", { ...plain, name: "Work", layout: "board" }, 21)
		await Effect.gen(function* () {
			const first = yield* HtmlPlay.make(tableAt(), {})
			assert.deepStrictEqual(tabs(first.root.container), ["All rows", "Biggest", "Work"])
			assert.deepStrictEqual(rows(first.root.container), ["Write", "Record", "Book"])
			yield* first
				.expect(HtmlLocator.role("link", { name: "Biggest" }))
				.toHaveAttributes({ href: "/table/t1?view=big" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const big = yield* HtmlPlay.make(tableAt("big"), {})
			assert.deepStrictEqual(rows(big.root.container), ["Record", "Book"])
			yield* big.click(button("Size column menu"))
			yield* big.click(
				Locator.inside(
					HtmlLocator.role("columnheader", { name: /Size/u }),
					button("Sort ascending"),
				),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(rows(big.root.container), ["Book", "Record"])
			assert.deepStrictEqual(view("big")?.sort, [{ field: "size", direction: "asc" }])
			assert.deepStrictEqual(view("first"), FIRST_VIEW, "the other views stay as they were")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const work = yield* HtmlPlay.make(tableAt("board"), {})
			const doing = HtmlLocator.role("region", { name: /^Doing/u })
			yield* work.expect(Locator.inside(doing, Locator.text("Write"))).toExist()
			yield* work.click(HtmlLocator.role("radio", { name: "Grid" }))
			assert.deepStrictEqual(rows(work.root.container), ["Write", "Record", "Book"])
			assert.strictEqual(view("board")?.layout, "grid")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1282): the first view turned to a board took the name "Board", so with
	// an unnamed board view beside it both tabs read "Board"
	it("no two tabs read alike: the first stays All rows as a board, and a second unnamed board is counted", async () => {
		const { board, layer } = tasks()
		board.tables.changeView(
			"t1",
			{ _tag: "Added", view: "b1", as: { ...plain, layout: "board" } },
			bea(20),
			"v20",
		)
		board.tables.changeView(
			"t1",
			{ _tag: "Added", view: "b2", as: { ...plain, layout: "board" } },
			bea(21),
			"v21",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt(), {})
			assert.deepStrictEqual(tabs(page.root.container), ["All rows", "Board", "Board 2"])
			yield* page.click(HtmlLocator.role("radio", { name: "Board" }))
			yield* TestHost.settle
			assert.strictEqual(board.tables.get("t1")?.views[0]?.layout, "board")
			assert.deepStrictEqual(tabs(page.root.container), ["All rows", "Board", "Board 2"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("distinguishes duplicate tabs and edits the saved name without its number", async () => {
		const { board, layer } = tasks()
		for (const view of ["v1", "v2"]) {
			board.tables.changeView(
				"t1",
				{ _tag: "Added", view, as: { ...plain, name: "Launch" } },
				bea(20),
				view,
			)
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt("v2"), {})
			yield* TestHost.settle
			assert.deepStrictEqual(tabs(page.root.container), ["All rows", "Launch (1)", "Launch (2)"])
			yield* page.click(button("Launch (2) view menu"))
			yield* page.click(item("Rename…"))
			yield* page.expect(HtmlLocator.role("textbox", { name: "View name" })).toHaveValue("Launch")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a board's filter holds its cards back", async () => {
		const { board, layer } = tasks()
		const filter = { id: "f", field: "size", op: "gt" as const, value: 4 }
		board.tables.changeView("t1", { _tag: "LaidOut", view: "first", layout: "board" }, bea(20), "l")
		board.tables.changeView("t1", { _tag: "Filtered", view: "first", filter }, bea(21), "f")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt(), {})
			yield* page.expect(Locator.text("Book")).toExist()
			yield* page.expect(Locator.text("Write")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps my draft when a teammate renamed the open view", async () => {
		const { board, layer } = tasks()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt(), {})
			yield* TestHost.settle
			yield* page.click(button("All rows view menu"))
			yield* page.click(item("Rename…"))
			const name = HtmlLocator.role("textbox", { name: "View name" })
			yield* page.type(name, "Everything")
			board.tables.changeView(
				"t1",
				{ _tag: "Named", view: FIRST_VIEW.id, name: "Planning" },
				bea(400),
				"renamed",
			)
			yield* page.submit(name)
			assert.strictEqual(board.tables.get("t1")?.views[0]?.name, "Planning")
			yield* page.expect(name).toHaveValue("Everything")
			yield* page
				.expect(Locator.text("This view changed. Reopen it to review its current name."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a view is made, renamed, copied, deleted, and brought back by Undo", async () => {
		const { board, layer } = tasks()
		const names = () => board.tables.get("t1")?.views.map((view) => view.name)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt(), {})
			const router = yield* Router.Router
			const root = page.root.container
			yield* TestHost.settle
			yield* page.click(button("New view"))
			yield* page.click(item("Board"))
			assert.deepStrictEqual(names(), ["", "Board"])
			const made = board.tables.get("t1")?.views[1]
			assert.strictEqual(made?.layout, "board")
			assert.include(String(router.location().url), `/table/t1?view=${made?.id}`)

			yield* page.click(button("All rows view menu"))
			yield* page.click(item("Rename…"))
			const name = HtmlLocator.role("textbox", { name: "View name" })
			yield* page.type(name, "Everything")
			yield* page.submit(name)
			assert.deepStrictEqual(tabs(root), ["Everything", "Board"])
			yield* page.expect(HtmlLocator.role("dialog", { name: "Rename view" })).toBeAbsent()

			yield* page.click(button("Everything view menu"))
			yield* page.click(item("Duplicate"))
			assert.deepStrictEqual(names(), ["Everything", "Board", "Everything copy"])

			yield* page.click(button("Everything view menu"))
			yield* page.click(item("Delete view"))
			assert.deepStrictEqual(tabs(root), ["Board", "Everything copy"])
			yield* page.click(button("Undo"))
			assert.deepStrictEqual(names(), ["Board", "Everything copy", "Everything"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("restores a view with its address without returning to a table the user left", async () => {
		const { board, layer } = tasks()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt(), {})
			const router = yield* Router.Router
			yield* TestHost.settle
			yield* page.click(button("New view"))
			yield* page.click(item("Board"))
			const original = board.tables.get("t1")?.views[1]
			assert.isDefined(original)
			yield* page.click(button("All rows view menu"))
			yield* page.click(item("Delete view"))
			const afterDelete = board.tables.get("t1")?.views
			assert.deepStrictEqual(afterDelete, [original])
			page.root.setProps({ away: true })
			yield* TestHost.settle
			const address = String(router.location().url)
			yield* page.click(button("Undo"))
			yield* TestHost.settle
			assert.strictEqual(String(router.location().url), address)
			assert.deepStrictEqual(board.tables.get("t1")?.views[1], FIRST_VIEW)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("Move left puts the view first, everyone's first from then on, and the page stays on it", async () => {
		const { board, layer } = tasks()
		for (const [n, name] of ["Biggest", "Work"].entries()) {
			const as = { ...plain, name }
			board.tables.changeView("t1", { _tag: "Added", view: `v${n}`, as }, bea(20 + n), `a${n}`)
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(tableAt("v0"), {})
			const router = yield* Router.Router
			const root = page.root.container
			yield* TestHost.settle
			yield* page.click(button("Biggest view menu"))
			yield* page.click(item("Move left"))
			assert.deepStrictEqual(tabs(root), ["Biggest", "All rows", "Work"])
			assert.deepStrictEqual(
				board.tables.get("t1")?.views.map(({ id }) => id),
				["v0", "first", "v1"],
			)
			assert.notInclude(String(router.location().url), "view=")
			yield* page.click(button("Biggest view menu"))
			yield* page.expect(item("Move left")).toHaveAttributes({ "aria-disabled": "true" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
