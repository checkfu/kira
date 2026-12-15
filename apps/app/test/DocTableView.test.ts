import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocTable } from "../src/DocTable.ts"
import { listOf } from "../src/DocViews.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A table in a doc is the view its line names: the rows that view keeps, in its order, under the
// columns it shows. A row past the first page is found too.

const Doc = Html.component({
	name: "Doc",
	props: Schema.Struct({ href: Schema.String }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			DocTable(h, {
				key: "table",
				props: {
					block: "b1",
					label: "Tasks",
					href: h.props.href,
					table: listOf(h.props.href, "https://kira.test")?.table ?? "",
					view: listOf(h.props.href, "https://kira.test")?.tableView ?? null,
				},
			}),
		),
})

const bea = (at: number) => person(BEA, at)

/** `rows` rows sized by their place, and a view of those over 1, largest first, with no Note. */
const launch = (rows: number) =>
	world((board) => {
		board.tables.create({ id: "t1", title: "Launch" }, bea(2), "k-t1")
		board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, bea(3), "k-f1")
		board.tables.addField("t1", { id: "f_note", name: "Note", kind: "text" }, bea(4), "k-f2")
		board.tables.addField("t1", { id: "f_size", name: "Size", kind: "number" }, bea(5), "k-f3")
		for (let at = 1; at <= rows; at++) {
			board.tables.addRow(
				{ id: `r${at}`, table: "t1", cells: { f_name: `Row ${at}`, f_size: at } },
				bea(5 + at),
				`k-r${at}`,
			)
		}
		const after = 6 + rows
		board.tables.changeView(
			"t1",
			{
				_tag: "Added",
				view: "big",
				as: {
					name: "Big ones",
					layout: "grid",
					order: ["f_size", "f_note"],
					hidden: ["f_note"],
					widths: {},
					filters: [{ id: "one", field: "f_size", op: "gt", value: 1 }],
					sort: [{ field: "f_size", direction: "desc" }],
					group: null,
				},
			},
			bea(after),
			"k-v1",
		)
	})

const cells = HtmlLocator.role("cell", { name: /^Row /u })
const named = (root: TestHost.TestElement, locator: Locator.Locator) =>
	Locator.all(root, locator).map((each) => HtmlLocator.nameOf(root, each))

describe("a table in a doc", () => {
	it("shows the rows, order and columns of the view its line names", async () => {
		const { layer } = launch(3)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1?view=big" })
			yield* page.expect(HtmlLocator.role("region", { name: "Launch: Big ones" })).toExist()
			assert.deepStrictEqual(named(page.root.container, cells), ["Row 3", "Row 2"])
			assert.deepStrictEqual(named(page.root.container, HtmlLocator.role("columnheader")), [
				"Name",
				"Size",
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows the table's first view when the line names none", async () => {
		const { layer } = launch(3)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1" })
			yield* TestHost.settle
			assert.deepStrictEqual(named(page.root.container, cells), ["Row 1", "Row 2", "Row 3"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads every row before it says which come first", async () => {
		const { layer } = launch(230)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Doc, { href: "/table/t1?view=big" })
			yield* TestHost.settle
			yield* page.expect(cells).toHaveCount(10)
			yield* page.expect(HtmlLocator.role("cell", { name: "Row 230" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "219 more" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
