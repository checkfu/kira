import { makeDoor } from "@kira/board/Door"
import type { DoorCall, RowsWanted } from "@kira/board/DoorSchemas"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import type { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A person at a table's page and an agent connected to the workspace ask the same of the same rows:
// each case here is kept on the table's view and sent through the door, and both answer the same
// rows in the same order (packages/board/src/RowsAsked.ts).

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

const SAM = "sam@example.com"
const bea = (at: number) => person(BEA, at)
const asBea: DoorCall = { actor: bea(900), link: (path) => path, newId: (type) => `${type}_1` }

const COLUMNS = [
	{ name: "Name", kind: "text" },
	{ name: "Size", kind: "number" },
	{ name: "Due", kind: "date" },
	{ name: "Stage", kind: "status", choices: ["Idea", "Doing", "Done"] },
	{ name: "Owner", kind: "person" },
	{ name: "Paid", kind: "checkbox" },
	{ name: "Tags", kind: "multi", choices: ["Red", "Green", "Blue"] },
	{ name: "Site", kind: "url" },
	{ name: "Issue", kind: "link" },
]
const ROWS = [
	{
		Name: "item 10",
		Size: 3,
		Due: "2026-12-20",
		Stage: "Doing",
		Owner: SAM,
		Paid: true,
		Tags: ["Blue"],
	},
	{ Name: "Item 2", Size: 10, Due: "2026-12-02", Stage: "Done", Owner: BEA, Tags: ["Red", "Blue"] },
	{ Name: "émile", Size: 3, Stage: "Doing", Owner: SAM, Site: "https://b.example" },
	{ Name: "Ernest", Due: "2026-12-20", Stage: "Idea", Tags: ["Green"], Site: "https://a.example" },
	{ Name: "Zed", Size: -1, Owner: BEA, Paid: true, Issue: "one" },
	{ Name: "alike", Size: 3, Stage: "Doing", Owner: SAM, Issue: "two" },
]

interface Case {
	readonly says: string
	readonly ask: RowsWanted
}
const CASES: ReadonlyArray<Case> = [
	{ says: "nothing asked", ask: {} },
	...COLUMNS.flatMap(({ name }) =>
		(["asc", "desc"] as const).map((direction) => ({
			says: `${name} ${direction}`,
			ask: { sort: [{ column: name, direction }] },
		})),
	),
	{
		says: "two sorts",
		ask: { sort: [{ column: "Stage" }, { column: "Name", direction: "desc" }] },
	},
	{
		says: "words, in any case",
		ask: { filter: [{ column: "Name", op: "contains", value: "ITEM" }] },
	},
	{
		says: "words that aren't there",
		ask: { filter: [{ column: "Site", op: "notContains", value: "a." }] },
	},
	{ says: "not a number", ask: { filter: [{ column: "Size", op: "isNot", value: 3 }] } },
	{ says: "a number at most", ask: { filter: [{ column: "Size", op: "lte", value: 3 }] } },
	{ says: "before a day", ask: { filter: [{ column: "Due", op: "before", value: "2026-12-20" }] } },
	{ says: "no day", ask: { filter: [{ column: "Due", op: "isEmpty" }] } },
	{
		says: "one of two choices",
		ask: { filter: [{ column: "Stage", op: "is", value: ["Idea", "Done"] }] },
	},
	{
		says: "none of a choice",
		ask: { filter: [{ column: "Stage", op: "isNot", value: ["Doing"] }] },
	},
	{ says: "a person", ask: { filter: [{ column: "Owner", op: "is", value: [BEA] }] } },
	{ says: "checked", ask: { filter: [{ column: "Paid", op: "isNotEmpty" }] } },
	{ says: "not checked", ask: { filter: [{ column: "Paid", op: "isEmpty" }] } },
	{
		says: "all of two tags",
		ask: { filter: [{ column: "Tags", op: "hasAll", value: ["Red", "Blue"] }] },
	},
	{ says: "none of a tag", ask: { filter: [{ column: "Tags", op: "hasNone", value: ["Blue"] }] } },
	{ says: "a link", ask: { filter: [{ column: "Issue", op: "isNotEmpty" }] } },
	{
		says: "two filters and a sort",
		ask: {
			filter: [
				{ column: "Stage", op: "is", value: ["Doing"] },
				{ column: "Size", op: "is", value: 3 },
			],
			sort: [{ column: "Name" }],
		},
	},
]

/** The table, with what is asked kept on its view. */
const asked = ({ ask }: Case) =>
	world((board) => {
		board.people.invite(SAM, bea(2))
		board.people.join(SAM, "Sam", person(SAM, 2))
		const { act } = makeDoor(board)
		const ids = new Map<string, string>()
		const call = (n: number): DoorCall => ({
			...asBea,
			actor: bea(100 + n),
			newId: (type) => (type === "table" ? "t1" : `${type}_${n}`),
		})
		act({ command: "TableCreate", input: { title: "Work", columns: COLUMNS } }, call(1))
		const issues = new Map(
			["two", "one"].map((title, n) => [
				title,
				act({ command: "IssueFile", input: { title } }, call(2 + n)).issue?.key ?? "",
			]),
		)
		for (const [n, row] of ROWS.entries()) {
			const cells = "Issue" in row ? { ...row, Issue: issues.get(row.Issue ?? "") } : row
			act({ command: "RowAdd", input: { table: "t1", rows: [cells] } }, call(10 + n))
		}
		for (const field of board.tables.get("t1")?.fields ?? []) {
			ids.set(field.name, field.id)
		}
		const sort = (ask.sort ?? []).map(({ column, direction }) => ({
			field: ids.get(column) ?? "",
			direction: direction ?? ("asc" as const),
		}))
		board.tables.changeView("t1", { _tag: "Sorted", view: "first", sort }, bea(800), "sort")
		for (const [n, { column, op, value }] of (ask.filter ?? []).entries()) {
			board.tables.changeView(
				"t1",
				{
					_tag: "Filtered",
					view: "first",
					filter: { id: `f${n}`, field: ids.get(column) ?? "", op, value: value ?? null },
				},
				bea(801 + n),
				`filter${n}`,
			)
		}
	})

const ROW_PICKS = HtmlLocator.role("checkbox", { name: /^Select(?! all rows$)/u })
/** The rows' names, top to bottom, as the grid shows them. */
const shownRows = (root: TestHost.TestElement) =>
	Locator.all(root, ROW_PICKS).map((pick) =>
		(HtmlLocator.nameOf(root, pick) ?? "").replace(/^Select ?/u, ""),
	)

describe("the same rows, for a person and for an agent", () => {
	for (const each of CASES) {
		it(each.says, async () => {
			const { board, layer } = asked(each)
			const answered = makeDoor(board).get({ table: "t1", ...each.ask }, asBea).table
			const names = (answered?.rows ?? []).map((row) => row.cells["Name"])
			// a case that finds no rows would prove nothing
			assert.isAbove(names.length, 0)
			const shown = await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheTable, {})
				return shownRows(page.root.container)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(shown, names)
		})
	}
})
