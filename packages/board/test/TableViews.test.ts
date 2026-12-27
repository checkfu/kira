import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { DataTable } from "../src/DataTables.ts"
import { isRefused } from "../src/Refused.ts"
import { FILTERS_A_VIEW } from "../src/TableFilters.ts"
import type { ViewFilter } from "../src/TableFilters.ts"
import { FIRST_VIEW } from "../src/TableViews.ts"
import type { ViewChange } from "../src/TableViews.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"

const tasks = () => {
	const sql = memory()
	const made = { ...makeBoard(sql), sql }
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 2))
	made.people.join(BOB, "Bob", person(BOB, 3))
	made.tables.create({ id: "t1", title: "Launch tasks" }, person(ADA, 10), "k-t1")
	for (const [n, id] of ["name", "size", "due"].entries()) {
		made.tables.addField("t1", { id, name: id, kind: "text" }, person(ADA, 11 + n), `k-${id}`)
	}
	return made
}

const tagOf = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "answered"
}

describe("how a table is shown", () => {
	it("is the table's: each change moves one part, and two people's changes both stay", () => {
		const { tables } = tasks()
		const view = () => tables.get("t1")?.views[0]
		assert.deepStrictEqual(view(), FIRST_VIEW)
		const { schema } = tables.get("t1") ?? {}
		tables.changeView(
			"t1",
			{ _tag: "Widened", view: "first", field: "size", width: 240 },
			person(ADA, 20),
			"v1",
		)
		tables.changeView(
			"t1",
			{ _tag: "Ordered", view: "first", fields: ["due", "size"] },
			person(BOB, 21),
			"v2",
		)
		tables.changeView(
			"t1",
			{ _tag: "Shown", view: "first", field: "due", shown: false },
			person(ADA, 22),
			"v3",
		)
		// sent again it does nothing
		tables.changeView(
			"t1",
			{ _tag: "Widened", view: "first", field: "size", width: 240 },
			person(ADA, 23),
			"v1",
		)
		assert.deepStrictEqual(view(), {
			...FIRST_VIEW,
			order: ["due", "size"],
			hidden: ["due"],
			widths: { size: 240 },
		})
		// the fields and their version are as they were
		assert.strictEqual(tables.get("t1")?.schema, schema)
		tables.changeView(
			"t1",
			{ _tag: "Shown", view: "first", field: "due", shown: true },
			person(BOB, 24),
			"v4",
		)
		assert.deepStrictEqual(view()?.hidden, [])
	})

	it("an undo takes back the one part its line changed, and says Changed when that has moved on", () => {
		const made = tasks()
		const { tables } = made
		const view = () => tables.get("t1")?.views[0]
		/** widens a column, and answers the line of history that says so */
		const widen = (width: number, at: number): number => {
			tables.changeView(
				"t1",
				{ _tag: "Widened", view: "first", field: "size", width },
				person(ADA, at),
				`w${at}`,
			)
			return Math.max(...made.history("table", "t1").map((line) => line.seq))
		}
		const first = widen(240, 20)
		tables.changeView(
			"t1",
			{ _tag: "Shown", view: "first", field: "due", shown: false },
			person(BOB, 21),
			"h",
		)
		made.undo(first, person(ADA, 22), "u1")
		assert.deepStrictEqual(view(), { ...FIRST_VIEW, hidden: ["due"] })
		const second = widen(300, 23)
		widen(340, 24)
		assert.strictEqual(
			tagOf(() => made.undo(second, person(ADA, 25), "u2")),
			"Changed",
		)
		assert.deepStrictEqual(view()?.widths, { size: 340 })
	})

	it("a retired column drops out of the view as it is read, and is back where it was when restored", () => {
		const { tables } = tasks()
		const change = (retired: boolean, key: string) =>
			tables.editField("t1", "due", { retired }, person(ADA, 30), key)
		tables.changeView(
			"t1",
			{ _tag: "Ordered", view: "first", fields: ["due", "size"] },
			person(ADA, 20),
			"o",
		)
		tables.changeView(
			"t1",
			{ _tag: "Widened", view: "first", field: "due", width: 300 },
			person(ADA, 21),
			"w",
		)
		change(true, "r1")
		assert.deepStrictEqual(tables.get("t1")?.views, [{ ...FIRST_VIEW, order: ["size"] }])
		change(false, "r2")
		assert.deepStrictEqual(tables.get("t1")?.views[0].order, ["due", "size"])
	})

	it("a value that can't be read shows the table plain, and no read or change writes over it", () => {
		const { tables, sql } = tasks()
		const later = '[{"id":"first","order":7}]'
		sql.run("UPDATE data_tables SET views = ? WHERE id = 't1'", later)
		assert.deepStrictEqual(tables.get("t1")?.views, [FIRST_VIEW])
		assert.strictEqual(
			tagOf(() =>
				tables.changeView(
					"t1",
					{ _tag: "Shown", view: "first", field: "due", shown: false },
					person(ADA, 20),
					"v",
				),
			),
			"Unavailable",
		)
		assert.deepStrictEqual(
			rows(sql, Schema.Struct({ views: Schema.String }), "SELECT views FROM data_tables"),
			[{ views: later }],
		)
	})

	it("a table archived and restored, and one brought back from a backup, keeps its views", () => {
		const made = tasks()
		const { tables } = made
		tables.changeView(
			"t1",
			{ _tag: "Shown", view: "first", field: "due", shown: false },
			person(ADA, 20),
			"v",
		)
		tables.edit("t1", "archived", false, true, person(ADA, 21), "a1")
		tables.edit("t1", "archived", true, false, person(ADA, 22), "a2")
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		const kept = [{ ...FIRST_VIEW, hidden: ["due"] }]
		assert.deepStrictEqual([tables.get("t1")?.views, copy.tables.get("t1")?.views], [kept, kept])
	})

	it("a filter is kept by its id, changed in place, and undone alone", () => {
		const made = tasks()
		const { tables } = made
		const change = (what: ViewChange, at: number) =>
			tables.changeView("t1", what, person(ADA, at), `f${at}`)
		const filtered = (filter: ViewFilter): ViewChange => ({
			_tag: "Filtered",
			view: "first",
			filter,
		})
		const filters = () => tables.get("t1")?.views[0].filters
		const big: ViewFilter = { id: "a", field: "size", op: "contains", value: "big" }
		const due: ViewFilter = { id: "b", field: "due", op: "isEmpty", value: null }
		change(filtered(big), 20)
		const seq = Math.max(...made.history("table", "t1").map((line) => line.seq))
		change(filtered(due), 21)
		change(filtered({ ...due, op: "isNotEmpty" }), 22)
		assert.deepStrictEqual(filters(), [big, { ...due, op: "isNotEmpty" }])
		made.undo(seq, person(ADA, 23), "u1")
		assert.deepStrictEqual(filters(), [{ ...due, op: "isNotEmpty" }])
		change({ _tag: "Unfiltered", view: "first", filter: "b" }, 24)
		const off = Math.max(...made.history("table", "t1").map((line) => line.seq))
		assert.deepStrictEqual(filters(), [])
		made.undo(off, person(ADA, 25), "u2")
		assert.deepStrictEqual(filters(), [{ ...due, op: "isNotEmpty" }])
		// what the column can't be asked, or a test with nothing to compare with, is refused
		for (const bad of [
			{ ...big, op: "before" as const },
			{ ...big, value: " " },
			{ ...big, value: 3 },
			{ ...due, value: "x" },
		]) {
			assert.strictEqual(
				tagOf(() => change(filtered(bad), 30)),
				"BadInput",
			)
		}
		for (let n = 1; n < FILTERS_A_VIEW; n++) {
			change(filtered({ ...big, id: `n${n}` }), 30 + n)
		}
		assert.strictEqual(
			tagOf(() => change(filtered({ ...big, id: "over" }), 90)),
			"BadInput",
		)
		// its column retired, a filter is still answered, for the page to say it is not applied
		tables.editField("t1", "due", { retired: true }, person(ADA, 91), "r")
		assert.isTrue(filters()?.some((filter) => filter.field === "due"))
	})

	it("renames across a change of sort and undoes only the name even after a retry", () => {
		const made = tasks()
		const { tables } = made
		const view = FIRST_VIEW.id
		const sort = [{ field: "size", direction: "desc" }] as const
		tables.changeView("t1", { _tag: "Sorted", view, sort }, person(BOB, 20), "sort")
		const rename = { _tag: "Rename", view, was: "", name: "Planning" } as const
		tables.changeView("t1", rename, person(ADA, 21), "rename")
		const history = () => made.history("table", "t1")
		const seq = Math.max(...history().map((line) => line.seq))
		tables.changeView("t1", rename, person(ADA, 22), "retry")
		assert.strictEqual(Math.max(...history().map((line) => line.seq)), seq)
		assert.deepStrictEqual(tables.get("t1")?.views[0], { ...FIRST_VIEW, sort, name: "Planning" })
		made.undo(seq, person(ADA, 23), "undo")
		assert.deepStrictEqual(tables.get("t1")?.views[0], { ...FIRST_VIEW, sort })
	})

	it("views are added, named, sorted, grouped and removed, each undone alone; the last one stays", () => {
		const made = tasks()
		const { tables } = made
		const { id: _, ...plain } = FIRST_VIEW
		let at = 20
		/** makes a change, and answers the line of history that says so */
		const change = (what: ViewChange): number => {
			at += 1
			tables.changeView("t1", what, person(ADA, at), `v${at}`)
			return Math.max(...made.history("table", "t1").map((line) => line.seq))
		}
		const undo = (seq: number) => {
			at += 1
			made.undo(seq, person(ADA, at), `u${at}`)
		}
		const views = () => tables.get("t1")?.views
		const added = change({ _tag: "Added", view: "v2", as: { ...plain, name: "By size" } })
		const sorted = change({
			_tag: "Sorted",
			view: "v2",
			sort: [{ field: "size", direction: "desc" }],
		})
		change({ _tag: "Grouped", view: "v2", group: "due" })
		change({ _tag: "LaidOut", view: "v2", layout: "board" })
		const second = {
			...FIRST_VIEW,
			id: "v2",
			name: "By size",
			group: "due",
			layout: "board" as const,
		}
		assert.deepStrictEqual(views(), [
			FIRST_VIEW,
			{ ...second, sort: [{ field: "size", direction: "desc" }] },
		])
		undo(sorted)
		assert.deepStrictEqual(views(), [FIRST_VIEW, second])
		// its adding is not undone once it has changed: that would take what came after with it
		assert.strictEqual(
			tagOf(() => undo(added)),
			"Changed",
		)
		const removed = change({ _tag: "Removed", view: "v2" })
		assert.deepStrictEqual(views(), [FIRST_VIEW])
		undo(removed)
		assert.deepStrictEqual(views(), [FIRST_VIEW, second])
		const third = change({ _tag: "Added", view: "v3", as: plain })
		change({ _tag: "Removed", view: "first" })
		change({ _tag: "Removed", view: "v2" })
		assert.strictEqual(
			tagOf(() => change({ _tag: "Removed", view: "v3" })),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => undo(third)),
			"Changed",
		)
		assert.strictEqual(
			tagOf(() => change({ _tag: "Added", view: "v3", as: plain })),
			"BadInput",
		)
		assert.deepStrictEqual(
			views()?.map(({ id }) => id),
			["v3"],
		)
	})

	it("a view is put after another or first, and undone to where it was", () => {
		const made = tasks()
		const { tables } = made
		const { id: _, ...plain } = FIRST_VIEW
		let at = 20
		const change = (what: ViewChange): number => {
			at += 1
			tables.changeView("t1", what, person(ADA, at), `p${at}`)
			return Math.max(...made.history("table", "t1").map((line) => line.seq))
		}
		const order = () => tables.get("t1")?.views.map(({ id }) => id)
		change({ _tag: "Added", view: "b", as: plain })
		change({ _tag: "Added", view: "c", as: plain })
		const first = change({ _tag: "Placed", view: "c", after: null })
		assert.deepStrictEqual(order(), ["c", "first", "b"])
		made.undo(first, person(ADA, 90), "u1")
		assert.deepStrictEqual(order(), ["first", "b", "c"])
		const later = change({ _tag: "Placed", view: "first", after: "b" })
		assert.deepStrictEqual(order(), ["b", "first", "c"])
		assert.strictEqual(
			tagOf(() => change({ _tag: "Placed", view: "b", after: "gone" })),
			"NotFound",
		)
		// where it was is behind a view deleted since: there is no such place to go back to
		const back = change({ _tag: "Placed", view: "c", after: "b" })
		change({ _tag: "Removed", view: "first" })
		assert.strictEqual(
			tagOf(() => made.undo(back, person(ADA, 91), "u2")),
			"Changed",
		)
		assert.deepStrictEqual(order(), ["b", "c"])
		assert.isAbove(back, later)
	})

	it("an answer with a view this page can't read costs it the views, not the table", () => {
		const { tables } = tasks()
		const answer = { ...tables.get("t1"), views: [{ ...FIRST_VIEW, layout: "globe" }] }
		const read = Schema.decodeUnknownSync(DataTable)(answer)
		assert.deepStrictEqual([read.id, read.views], ["t1", [FIRST_VIEW]])
	})

	it("a filter this build can't read is kept and answered beside the rest, and can be taken off", () => {
		const { tables, sql } = tasks()
		const newer = { id: "n", field: "size", op: "soundsLike", value: { near: 2 } }
		sql.run(
			"UPDATE data_tables SET views = ? WHERE id = 't1'",
			JSON.stringify([{ ...FIRST_VIEW, order: ["due"], filters: [newer] }]),
		)
		const view = () => tables.get("t1")?.views[0]
		assert.deepStrictEqual(view(), { ...FIRST_VIEW, order: ["due"], filters: [newer] })
		const change = (what: ViewChange, at: number) =>
			tables.changeView("t1", what, person(ADA, at), `n${at}`)
		change({ _tag: "Shown", view: "first", field: "size", shown: false }, 20)
		assert.deepStrictEqual(view()?.filters, [newer], "another change leaves it as it is")
		assert.strictEqual(
			tagOf(() => change({ _tag: "Filtered", view: "first", filter: { ...newer, id: "m" } }, 21)),
			"BadInput",
		)
		change({ _tag: "Unfiltered", view: "first", filter: "n" }, 22)
		assert.deepStrictEqual(view()?.filters, [])
	})

	it("refuses a view or a field the table does not have, and a width past the grid's", () => {
		const { tables } = tasks()
		const change = (view: string, field: string, width: number) =>
			tagOf(() =>
				tables.changeView(
					"t1",
					{ _tag: "Widened", view, field, width },
					person(ADA, 20),
					`${view}${field}${width}`,
				),
			)
		assert.strictEqual(change("other", "size", 200), "NotFound")
		assert.strictEqual(change("first", "gone", 200), "BadInput")
		assert.strictEqual(change("first", "size", 5), "BadInput")
		assert.deepStrictEqual(tables.get("t1")?.views, [FIRST_VIEW])
	})

	it("a table from a board of before views were kept reads as the first view", () => {
		const { tables } = tasks()
		const { views: _, ...before } = tables.get("t1") ?? assert.fail("no table")
		assert.deepStrictEqual(Schema.decodeUnknownSync(DataTable)(before).views, [FIRST_VIEW])
	})
})
