import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { Schema } from "effect"
import { FIELDS_A_TABLE, GRID_PASTE_BYTES, GridPaste, ROWS_A_BATCH } from "../src/DataTables.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Tables: fields kept on the table, rows whose cells are checked against them when written.

const ADA = "ada@example.com"
const BOB = "bob@example.com"

const refused = (tag: RefusalTag, work: () => void, words?: string) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		if (words !== undefined && isRefused(error)) {
			assert.include(error.message, words)
		}
		return
	}
	assert.fail(`expected ${tag}`)
}

const board = () => {
	const sql = memory()
	const made = { ...makeBoard(sql), sql }
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 2))
	made.people.join(BOB, "Bob", person(BOB, 3))
	return made
}

/** A table of tasks: a name, a size, a status with its groups, and an owner. */
const tasks = (nested = false) => {
	const made = board()
	const { tables } = made
	if (nested) {
		made.docs.create({ id: "top", title: "Top" }, person(ADA, 8), "k-top")
		made.docs.create({ id: "plan", title: "Plan", home: "doc:top" }, person(ADA, 9), "k-plan")
	}
	tables.create(
		{ id: "t1", title: "Launch tasks", ...(nested ? { doc: "plan" } : {}) },
		person(ADA, 10),
		"k-t1",
	)
	tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(ADA, 11), "k-f1")
	tables.addField("t1", { id: "f_size", name: "Size", kind: "number" }, person(ADA, 12), "k-f2")
	tables.addField(
		"t1",
		{
			id: "f_state",
			name: "State",
			kind: "status",
			choices: [
				{ name: "Not yet", group: "todo" },
				{ name: "On it", group: "doing" },
				{ name: "Shipped", group: "done" },
			],
		},
		person(ADA, 13),
		"k-f3",
	)
	tables.addField("t1", { id: "f_who", name: "Owner", kind: "person" }, person(ADA, 14), "k-f4")
	tables.addRow(
		{ id: "r1", table: "t1", cells: { f_name: "Write the post", f_size: 3 } },
		person(ADA, 20),
		"k-r1",
	)
	return made
}

it("refuses a numeric cell outside the safe range and keeps its previous value", () => {
	const { tables } = tasks()
	for (const value of [Number.MIN_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER + 1]) {
		refused(
			"BadInput",
			() => tables.setCells("r1", { f_size: 3 }, { f_size: value }, person(ADA, 21), "large"),
			"too large",
		)
		assert.strictEqual(tables.row("r1")?.cells["f_size"], 3)
	}
	tables.setCells("r1", { f_size: 3 }, { f_size: Number.MAX_SAFE_INTEGER }, person(ADA, 22), "safe")
	assert.strictEqual(tables.row("r1")?.cells["f_size"], Number.MAX_SAFE_INTEGER)
})

it("commits one ordered grid paste and returns its original ids after a lost reply", () => {
	const made = tasks()
	const rows = [
		{ id: "a", cells: { f_name: "A" } },
		{ id: "b", cells: { f_name: "B" } },
	]
	const paste = { table: "t1", key: "paste", rows }
	const before = made.lastLine()
	refused("BadInput", () =>
		made.tables.pasteRows(
			{
				...paste,
				rows: [...rows.slice(0, 1), { id: "x", cells: { f_size: "bad" } }, ...rows.slice(1)],
			},
			person(ADA, 30),
		),
	)
	assert.strictEqual(made.lastLine(), before)
	assert.deepStrictEqual(made.tables.pasteRows(paste, person(ADA, 31)), ["a", "b"])
	made.tables.setCells("a", { f_name: "A" }, { f_name: "Later" }, person(ADA, 32), "later")
	const reopened = makeBoard(made.sql)
	const after = reopened.lastLine()
	assert.deepStrictEqual(reopened.tables.pasteRows(paste, person(ADA, 33)), ["a", "b"])
	refused("IdTaken", () => reopened.tables.pasteRows({ ...paste, table: "t2" }, person(ADA, 34)))
	for (const changed of [
		rows.map((row) => ({ ...row, id: row.id + "3" })),
		rows.toReversed(),
		rows.slice(0, 1),
		[...rows.slice(0, 1), { id: "b", cells: { f_name: "Changed" } }],
	]) {
		refused("IdTaken", () =>
			reopened.tables.pasteRows({ ...paste, rows: changed }, person(ADA, 34)),
		)
	}
	assert.strictEqual(reopened.lastLine(), after)
	assert.strictEqual(reopened.tables.row("a")?.cells["f_name"], "Later")
	assert.deepStrictEqual(
		reopened.tables.pasteRows(
			{ ...paste, key: "new", rows: rows.map((row) => ({ ...row, id: row.id + "2" })) },
			person(ADA, 35),
		),
		["a2", "b2"],
	)
})
it("replays only unchanged rows of the caller's paste, even across retries and later edits", () => {
	const made = tasks()
	const paste = {
		table: "t1",
		key: "paste",
		rows: ["a", "b", "c"].map((id) => ({ id, cells: { f_name: id } })),
	}
	made.tables.pasteRows(paste, person(ADA, 30))
	made.tables.setCells("a", {}, { f_size: 10 }, person(BOB, 31), "resize")
	refused("NotFound", () => made.tables.undoPaste("t1", "paste", person(BOB, 32), "undo"))
	refused("NotFound", () => made.tables.undoPaste("other", "paste", person(ADA, 32), "undo"))
	assert.deepStrictEqual(made.tables.undoPaste("t1", "paste", person(ADA, 33), "undo"), ["b", "c"])
	const { tables } = makeBoard(made.sql)
	const before = made.lastLine()
	assert.deepStrictEqual(tables.undoPaste("t1", "paste", person(ADA, 34), "undo"), ["b", "c"])
	assert.strictEqual(made.lastLine(), before)
	tables.editRow("a", "archived", false, true, person(BOB, 35), "manual")
	assert.deepStrictEqual(tables.undoPaste("t1", "undo", person(ADA, 36), "redo"), ["b", "c"])
	assert.isTrue(tables.row("a")?.archived)
	tables.editRow("b", "assignee", null, BOB, person(BOB, 37), "assign")
	assert.deepStrictEqual(tables.undoPaste("t1", "redo", person(ADA, 38), "again"), ["c"])
	assert.isFalse(tables.row("b")?.archived)
	assert.isTrue(tables.row("c")?.archived)
	assert.deepStrictEqual(tables.undoPaste("t1", "paste", person(ADA, 39), "old"), [])
	refused("IdTaken", () => tables.undoPaste("t1", "undo", person(ADA, 40), "again"))
})
it("checks the row and UTF-8 budgets before writing any of the paste", () => {
	const { tables } = tasks()
	const paste = {
		table: "t1",
		key: "many",
		rows: Array.from({ length: ROWS_A_BATCH }, (_, i) => ({
			id: String(i),
			cells: { f_name: "A" },
		})),
	}
	assert.isTrue(Schema.is(GridPaste)(paste))
	const spare = GRID_PASTE_BYTES - JSON.stringify({ paste }).length
	const width = Math.floor(spare / paste.rows.length)
	const exact = {
		...paste,
		rows: paste.rows.map((row, at) => ({
			...row,
			cells: { f_name: "A".repeat(1 + width + (at < spare % paste.rows.length ? 1 : 0)) },
		})),
	}
	assert.isTrue(Schema.is(GridPaste)(exact))
	assert.isFalse(Schema.is(GridPaste)({ ...exact, key: "many!" }))
	refused("BadInput", () =>
		tables.pasteRows(
			{ ...paste, rows: [...paste.rows, ...paste.rows.slice(0, 1)] },
			person(ADA, 30),
		),
	)
	refused("BadInput", () =>
		tables.pasteRows(
			{
				...paste,
				rows: paste.rows.map((row) => ({ ...row, cells: { f_name: "😎".repeat(300) } })),
			},
			person(ADA, 30),
		),
	)
	assert.strictEqual(tables.get("t1")?.rows, 1)
})

describe("undo inside a table, and on a row's page", () => {
	const inTable = { type: "table", id: "t1" } as const
	const nothing = "Nothing of yours to undo here."

	it("walks the person's changes to its rows, columns and views, and no others", () => {
		const made = tasks()
		const { tables } = made
		const row = () => tables.row("r1")
		tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(ADA, 30), "k-size")
		tables.edit("t1", "title", "Launch tasks", "Launch", person(ADA, 31), "k-title")
		// someone else's, then their own elsewhere: an issue, and a row of another table
		tables.setCells(
			"r1",
			{ f_name: "Write the post" },
			{ f_name: "Bob's words" },
			person(BOB, 32),
			"k-bob",
		)
		made.issues.file({ id: "a", title: "A" }, person(ADA, 33), "k-issue")
		tables.create({ id: "t2", title: "Other" }, person(ADA, 34), "k-t2")
		tables.addField("t2", { id: "g", name: "Name", kind: "text" }, person(ADA, 35), "k-g")
		tables.addRow({ id: "r2", table: "t2", cells: { g: "Two" } }, person(ADA, 36), "k-r2")
		tables.changeView(
			"t1",
			{ _tag: "Widened", view: "first", field: "f_size", width: 240 },
			person(ADA, 37),
			"k-view",
		)
		const undo = (n: number) => made.undoLast(person(ADA, 40 + n), 0, `u${n}`, inTable)
		const width = () => tables.get("t1")?.views?.[0]?.widths["f_size"]
		assert.strictEqual(width(), 240)
		undo(0)
		assert.isUndefined(width())
		undo(1)
		assert.strictEqual(tables.get("t1")?.title, "Launch tasks")
		undo(2)
		assert.strictEqual(row()?.cells["f_size"], 3)
		assert.strictEqual(row()?.cells["f_name"], "Bob's words")
		// the row they added goes with the table's own steps
		undo(3)
		assert.strictEqual(row()?.archived, true)
		assert.strictEqual(tables.row("r2")?.archived, false)
		assert.strictEqual(made.issues.get("a")?.archived, false)
	})

	// SEEN in a walk (KIR-1251): ⌘Z after Paste rows said "Put back your new row." and took back
	// one row of three. A paste is one step, as its Undo paste button takes it.
	it("takes back a whole paste, its batches together, and stops the import still bringing rows", () => {
		const made = tasks()
		const { tables, imports } = made
		imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
		imports.confirm("i1", {}, [], person(ADA, 50))
		tables.addBatch("i1", "t1", 0, [{ f_name: "One" }, { f_name: "Two" }], person(ADA, 51))
		tables.addBatch("i1", "t1", 1, [{ f_name: "Three" }], person(ADA, 52))
		const done = made.undoLast(person(ADA, 60), 0, "u1", inTable)
		assert.strictEqual(done.what, "your 3 new rows")
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
			["r1"],
		)
		assert.strictEqual(imports.get("i1")?.state, "stopped")
		// the same key again is the same undo, and the next press walks on to the row before
		made.undoLast(person(ADA, 61), 0, "u1", inTable)
		assert.strictEqual(tables.row("r1")?.archived, false)
		made.undoLast(person(ADA, 62), 0, "u2", inTable)
		assert.strictEqual(tables.row("r1")?.archived, true)
	})

	it("takes back the rows one command added together, leaving a row changed since and saying so", () => {
		const made = tasks()
		const { tables } = made
		tables.addRows(
			"t1",
			[
				{ id: "a1", cells: { f_name: "One" } },
				{ id: "a2", cells: { f_name: "Two" } },
				{ id: "a3", cells: { f_name: "Three" } },
			],
			person(ADA, 50),
			"k-add",
		)
		tables.setCells("a1", { f_name: "One" }, { f_name: "One, edited" }, person(BOB, 51), "k-bob")
		const done = made.undoLast(person(ADA, 60), 0, "u1", inTable)
		assert.strictEqual(done.what, "2 of your 3 new rows; 1 changed since, so it stays")
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
			["r1", "a1"],
		)
	})

	for (const first of ["page", "grid", "import"]) {
		it(`keeps the last edited row through repeated undo and redo after a partial ${first} undo`, () => {
			const made = tasks()
			const { tables, imports } = made
			const rows = [{ f_name: "One" }, { f_name: "Two" }]
			const prefix = first === "import" ? "i1-r" : "a"
			const edited = prefix + "2"
			const other = prefix + "1"
			if (first === "import") {
				imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
				imports.confirm("i1", {}, [], person(ADA, 50))
				tables.addBatch("i1", "t1", 0, rows, person(ADA, 51))
			} else {
				tables.pasteRows(
					{
						table: "t1",
						key: "paste",
						rows: rows.map((cells, at) => ({ id: prefix + (at + 1), cells })),
					},
					person(ADA, 51),
				)
			}
			tables.setCells(edited, { f_name: "Two" }, { f_name: "Revised" }, person(BOB, 52), "k-bob")
			const edit = made.lastLine()
			const partial = "1 of your 2 new rows; 1 changed since, so it stays"
			if (first === "grid") {
				assert.deepStrictEqual(tables.undoPaste("t1", "paste", person(ADA, 60), "u1"), [other])
			} else {
				assert.strictEqual(made.undoLast(person(ADA, 60), 0, "u1", inTable).what, partial)
			}
			const check = (key: string, at: number) => {
				assert.isTrue(tables.row(other)?.archived)
				const before = made.lastLine()
				refused("Changed", () => made.undoLast(person(ADA, at), 0, key, inTable), "changed since")
				assert.strictEqual(made.lastLine(), before)
				assert.isFalse(tables.row(edited)?.archived)
				assert.strictEqual(tables.row(edited)?.cells["f_name"], "Revised")
			}
			check("u2", 61)
			if (first === "grid") {
				assert.deepStrictEqual(tables.undoPaste("t1", "u1", person(ADA, 62), "redo"), [other])
			} else {
				made.undo(made.lastLine(), person(ADA, 62), "redo")
			}
			assert.isFalse(tables.row(other)?.archived)
			assert.strictEqual(made.undoLast(person(ADA, 63), 0, "u3", inTable).what, partial)
			check("u4", 64)
			made.undo(edit, person(BOB, 65), "revert-edit")
			assert.strictEqual(made.undoLast(person(ADA, 66), 0, "u5", inTable).what, "your new row")
			assert.isTrue(tables.row(edited)?.archived)
			assert.isFalse(tables.row("r1")?.archived)
		})
	}

	it("keeps an edited row when it was the only row appended by a grid paste", () => {
		const made = tasks()
		const { tables } = made
		tables.pasteRows(
			{ table: "t1", key: "paste:added-with:1", rows: [{ id: "b", cells: { f_name: "Before" } }] },
			person(ADA, 49),
		)
		const key = "paste:added-with:2"
		tables.pasteRows(
			{ table: "t1", key, rows: [{ id: "a", cells: { f_name: "One" } }] },
			person(ADA, 50),
		)
		tables.setCells("a", { f_name: "One" }, { f_name: "Revised" }, person(BOB, 51), "k-bob")
		assert.deepStrictEqual(tables.undoPaste("t1", key, person(ADA, 52), "u1"), [])
		refused("Changed", () => made.undoLast(person(ADA, 53), 0, "u2", inTable), "changed since")
		assert.isFalse(tables.row("a")?.archived)
		assert.isFalse(tables.row("b")?.archived)
	})

	for (const route of ["grid", "page", "import"]) {
		it(`keeps pasted rows with a live doc or discussion during ${route} undo`, () => {
			const made = tasks()
			const { tables, imports, docs, messages, undoGroups } = made
			const rows = ["Notes", "Discussion", "Cleared"].map((f_name) => ({ f_name }))
			if (route === "import") {
				imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
				tables.addBatch("i1", "t1", 0, rows, person(ADA, 51))
				imports.stop("i1", person(ADA, 52))
			} else {
				tables.pasteRows(
					{
						table: "t1",
						key: "paste",
						rows: rows.map((cells, at) => ({ id: "i1-r" + (at + 1), cells })),
					},
					person(ADA, 51),
				)
			}
			const bob = person(BOB, 53)
			docs.create({ id: "notes", title: "Notes", home: "row:i1-r1" }, bob, "notes")
			messages.post({ id: "m", homeType: "row", home: "i1-r2", body: "Ready?" }, bob, "post")
			docs.create({ id: "old", title: "Old", home: "row:i1-r3" }, bob, "old")
			docs.edit("old", "archived", false, true, bob, "archive")
			docs.create({ id: "moved", title: "Moved", home: "row:i1-r3" }, bob, "moved")
			docs.edit("moved", "home", "row:i1-r3", null, bob, "detach")
			messages.post({ id: "gone", homeType: "row", home: "i1-r3", body: "Gone" }, bob, "gone")
			messages.edit("gone", "archived", false, true, bob, "retract")
			const undo = person(ADA, 54)
			if (route === "grid") {
				assert.deepStrictEqual(tables.undoPaste("t1", "paste", undo, "back"), ["i1-r3"])
			} else if (route === "page") {
				assert.strictEqual(
					made.undoLast(undo, 0, "back", inTable).what,
					"1 of your 3 new rows; 2 changed since, so they stay",
				)
			} else {
				const run = undoGroups.run({ rows: "i1" }, undo, "back")
				assert.deepStrictEqual([run.undone, run.left], [1, 2])
			}
			assert.deepStrictEqual(
				docs.onRows().map(({ doc }) => doc.id),
				["notes"],
			)
			assert.isFalse(tables.row("i1-r2")?.archived)
			assert.isTrue(tables.row("i1-r3")?.archived)
			const redo = person(ADA, 55)
			if (route === "grid") {
				assert.deepStrictEqual(tables.undoPaste("t1", "back", redo, "redo"), ["i1-r3"])
			} else if (route === "page") {
				made.undo(made.lastLine(), redo, "redo")
			} else {
				assert.strictEqual(undoGroups.run({ undo: "back" }, redo, "redo").undone, 1)
			}
			assert.isFalse(tables.row("i1-r3")?.archived)
			docs.create({ id: "more", title: "More", home: "row:i1-r3" }, person(BOB, 56), "more")
			const again = person(ADA, 57)
			if (route === "grid") {
				assert.deepStrictEqual(tables.undoPaste("t1", "redo", again, "again"), [])
			} else if (route === "page") {
				refused("Changed", () => made.undoLast(again, 0, "again", inTable))
			} else {
				assert.strictEqual(undoGroups.run({ undo: "redo" }, again, "again").undone, 0)
			}
			assert.isFalse(tables.row("i1-r3")?.archived)
		})
	}

	it("takes back a row and the content the same import put on it together", () => {
		const { tables, imports, docs, messages, undoGroups } = tasks()
		imports.start("i1", "tracker", person(ADA, 50))
		imports.confirm("i1", {}, [], person(ADA, 51))
		const actor = { ...person(ADA, 52), door: "import" } as const
		tables.addRow({ id: "x", table: "t1", cells: { f_name: "Imported" } }, actor, "import:i1:row")
		docs.create({ id: "notes", title: "Notes", home: "row:x" }, actor, "import:i1:notes")
		messages.post({ id: "m", homeType: "row", home: "x", body: "Ready?" }, actor, "import:i1:m")
		imports.stop("i1", person(ADA, 53))
		const undo = person(ADA, 54)
		const plan = undoGroups.plan({ import: "i1" }, undo)
		assert.strictEqual(undoGroups.run(plan, undo, "back").undone, 3)
		assert.isTrue(tables.row("x")?.archived)
		assert.strictEqual(undoGroups.run({ undo: "back" }, person(ADA, 55), "redo").undone, 3)
		assert.isFalse(tables.row("x")?.archived)
		assert.isFalse(docs.get("notes")?.archived)
		assert.isFalse(messages.get("m")?.archived)
	})

	it("walks back a new table's columns to the one it was made with, and stops there", () => {
		const made = board()
		const { tables } = made
		tables.create({ id: "t1", title: "Untitled table" }, person(ADA, 10), "k1")
		tables.addField("t1", { id: "f1", name: "Name", kind: "text" }, person(ADA, 11), "k2")
		tables.addField("t1", { id: "f2", name: "Size", kind: "number" }, person(ADA, 12), "k3")
		made.undoLast(person(ADA, 20), 0, "u1", inTable)
		const live = () => tables.get("t1")?.fields.filter((field) => !field.retired)
		assert.deepStrictEqual(
			live()?.map((field) => field.id),
			["f1"],
		)
		assert.throws(() => made.undoLast(person(ADA, 21), 0, "u2", inTable), nothing)
		assert.strictEqual(tables.get("t1")?.archived, false)
	})

	it("on a row's page keeps to that row, and never takes the row itself away", () => {
		const made = tasks()
		const { tables } = made
		tables.addRow({ id: "r2", table: "t1", cells: { f_name: "Two" } }, person(ADA, 21), "k-r2")
		tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(ADA, 30), "k-one")
		tables.setCells("r2", { f_size: null }, { f_size: 8 }, person(ADA, 31), "k-two")
		const inRow = { type: "row", id: "r1" } as const
		made.undoLast(person(ADA, 40), 0, "u1", inRow)
		assert.strictEqual(tables.row("r1")?.cells["f_size"], 3)
		assert.strictEqual(tables.row("r2")?.cells["f_size"], 8)
		assert.throws(() => made.undoLast(person(ADA, 41), 0, "u2", inRow), nothing)
		assert.strictEqual(tables.row("r1")?.archived, false)
	})

	it("brings back what its person archived on its own page, and never puts it away again", () => {
		const made = tasks()
		const { tables } = made
		const inRow = { type: "row", id: "r1" } as const
		tables.editRow("r1", "archived", false, true, person(ADA, 30), "k-away")
		// later, elsewhere
		tables.edit("t1", "title", "Launch tasks", "Launch", person(ADA, 31), "k-title")
		made.undoLast(person(ADA, 40), 0, "u1", inRow)
		assert.strictEqual(tables.row("r1")?.archived, false)
		assert.strictEqual(tables.get("t1")?.title, "Launch")
		// restored by its button instead: that is not taken back, as it would put the row away
		tables.editRow("r1", "archived", false, true, person(ADA, 41), "k-away-2")
		tables.editRow("r1", "archived", true, false, person(ADA, 42), "k-back")
		assert.throws(() => made.undoLast(person(ADA, 43), 0, "u2", inRow), nothing)
		assert.strictEqual(tables.row("r1")?.archived, false)
	})
})

// SEEN: every New table pressed and left stayed in the sidebar as "Untitled table"
/** The ids of a list of tables, in one order. */
const idsOf = (list: ReadonlyArray<{ readonly id: string }>) =>
	list.map((table) => table.id).toSorted()

describe("a table left as it was made", () => {
	let at = 100
	const key = () => `k${at++}`
	const fresh = (made: ReturnType<typeof board>, id: string, by = ADA) => {
		made.tables.create({ id, title: "Untitled table" }, person(by, at++), key())
		made.tables.addField(
			id,
			{ id: `${id}_name`, name: "Name", kind: "text" },
			person(by, at++),
			key(),
		)
	}

	it("is removed by its maker on leaving it", () => {
		const made = board()
		fresh(made, "a")
		made.tables.discard("a", person(ADA, at++), key())
		assert.isUndefined(made.tables.get("a"))
		// never named is a fact of its history, not of the words it was made with
		made.tables.create({ id: "b", title: "Sans titre" }, person(ADA, at++), key())
		made.tables.discard("b", person(ADA, at++), key())
		assert.isUndefined(made.tables.get("b"))
	})

	it("is kept when anything was done with it, by anyone but its maker, or when a doc holds it", () => {
		const made = board()
		const { tables } = made
		fresh(made, "row")
		tables.addRow({ id: "r1", table: "row", cells: {} }, person(ADA, at++), key())
		fresh(made, "named")
		tables.edit("named", "title", "Untitled table", "Leads", person(ADA, at++), key())
		tables.edit("named", "title", "Leads", "Untitled table", person(ADA, at++), key())
		fresh(made, "field")
		tables.addField(
			"field",
			{ id: "f_size", name: "Size", kind: "number" },
			person(ADA, at++),
			key(),
		)
		fresh(made, "bob", BOB)
		made.docs.create({ id: "d", title: "Plan", text: "" }, person(ADA, at++), key())
		tables.create({ id: "indoc", title: "Untitled table", doc: "d" }, person(ADA, at++), key())
		for (const id of ["row", "named", "field", "bob", "indoc"]) {
			refused("Changed", () => tables.discard(id, person(ADA, at++), key()))
			assert.isDefined(tables.get(id), id)
		}
	})
})

describe("a table's fields", () => {
	it("checks only the renamed column and never reapplies a replayed rename", () => {
		const { tables } = tasks()
		const rename = () =>
			tables.editField("t1", "f_size", { rename: "Points", was: "Size" }, person(ADA, 31), "rename")
		tables.editField("t1", "f_name", { name: "Title" }, person(BOB, 30), "independent")
		rename()
		assert.strictEqual(tables.get("t1")?.fields[1]?.name, "Points")
		tables.editField("t1", "f_size", { name: "Hours" }, person(BOB, 32), "hours")
		rename()
		refused("Changed", () =>
			tables.editField("t1", "f_size", { rename: "Weight", was: "Size" }, person(ADA, 33), "stale"),
		)
		assert.deepStrictEqual(
			tables
				.get("t1")
				?.fields.slice(0, 2)
				.map((field) => field.name),
			["Title", "Hours"],
		)
	})

	it("keeps each color pick as one change, including on retry and Undo", () => {
		const { tables, records } = tasks()
		const colors = () => tables.get("t1")?.fields[2]?.choices.map((choice) => choice.color)
		const first = () =>
			tables.editField(
				"t1",
				"f_state",
				{ choice: "On it", color: "purple" },
				person(ADA, 30),
				"first",
			)
		first()
		tables.editField(
			"t1",
			"f_state",
			{ choice: "Shipped", color: "red" },
			person(BOB, 31),
			"second",
		)
		const latest = () => records.history("table", "t1").at(-1)?.seq ?? 0
		const second = latest()
		first()
		assert.strictEqual(latest(), second)
		assert.deepStrictEqual(colors(), ["gray", "purple", "red"])
		records.undo(second, person(BOB, 32), "undo")
		assert.deepStrictEqual(colors(), ["gray", "purple", "green"])
	})

	it("grow the schema with each change, and keep each change as a line of the table's history", () => {
		const { tables, records } = tasks()
		const table = tables.get("t1")
		assert.deepStrictEqual(
			table?.fields.map((field) => [field.id, field.kind]),
			[
				["f_name", "text"],
				["f_size", "number"],
				["f_state", "status"],
				["f_who", "person"],
			],
		)
		assert.strictEqual(table?.schema, 4)
		tables.editField("t1", "f_size", { name: "Points" }, person(BOB, 30), "k-e1")
		assert.strictEqual(tables.get("t1")?.schema, 5)
		const lines = records.history("table", "t1").filter((line) => line.field === "fields")
		assert.strictEqual(lines.length, 5)
		assert.strictEqual(lines.at(-1)?.by, BOB)
		// undoing a change is a change too: the version still grows
		records.undo(lines.at(-1)?.seq ?? 0, person(BOB, 31), "k-u1")
		assert.deepStrictEqual(
			[tables.get("t1")?.fields[1]?.name, tables.get("t1")?.schema],
			["Size", 6],
		)
	})

	it("refuse a status choice with no group, a shared name, a reused id, and more than a table holds", () => {
		const { tables } = tasks()
		refused(
			"BadInput",
			() =>
				tables.addField(
					"t1",
					{ id: "f_s2", name: "Stage", kind: "status", choices: [{ name: "Open" }] },
					person(ADA, 30),
					"k1",
				),
			"says where it stands",
		)
		refused("NameTaken", () =>
			tables.addField("t1", { id: "f_x", name: "name", kind: "text" }, person(ADA, 31), "k2"),
		)
		refused("IdTaken", () =>
			tables.addField("t1", { id: "f_size", name: "Other", kind: "text" }, person(ADA, 32), "k3"),
		)
		for (let index = 4; index < FIELDS_A_TABLE; index += 1) {
			tables.addField(
				"t1",
				{ id: `g${index}`, name: `Field ${index}`, kind: "text" },
				person(ADA, 40 + index),
				`k-g${index}`,
			)
		}
		refused(
			"BadInput",
			() =>
				tables.addField(
					"t1",
					{ id: "g_last", name: "One too many", kind: "text" },
					person(ADA, 999),
					"k-last",
				),
			"at most",
		)
	})

	it("never take back a field a row holds a value for, nor reuse its id once taken back", () => {
		const { tables, records } = tasks()
		const lastFieldsLine = () =>
			records
				.history("table", "t1")
				.filter((line) => line.field === "fields")
				.at(-1)
		tables.addField("t1", { id: "f_note", name: "Note", kind: "text" }, person(ADA, 30), "k-note")
		tables.setCells("r1", { f_note: null }, { f_note: "kept" }, person(ADA, 31), "k-w")
		// Note holds a value: undoing its add is refused, so the row's value stays
		refused(
			"BadInput",
			() => records.undo(lastFieldsLine()?.seq ?? 0, person(ADA, 32), "k-u0"),
			"retire it instead",
		)
		tables.setCells("r1", { f_note: "kept" }, { f_note: null }, person(ADA, 33), "k-w2")
		// it holds none now: its add can be taken back, and its id is never used again
		records.undo(lastFieldsLine()?.seq ?? 0, person(ADA, 34), "k-u1")
		assert.isUndefined(tables.get("t1")?.fields.find((field) => field.id === "f_note"))
		refused("IdTaken", () =>
			tables.addField(
				"t1",
				{ id: "f_note", name: "Note again", kind: "text" },
				person(ADA, 35),
				"k-again",
			),
		)
	})

	it("retire and come back, keeping their values, which can't be written while retired", () => {
		const { tables } = tasks()
		tables.editField("t1", "f_size", { retired: true }, person(ADA, 30), "k-r")
		assert.strictEqual(tables.row("r1")?.cells["f_size"], 3)
		refused(
			"Archived",
			() => tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(ADA, 31), "k-w"),
			"retired",
		)
		tables.editField("t1", "f_size", { retired: false }, person(ADA, 32), "k-back")
		tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(ADA, 33), "k-w2")
		assert.strictEqual(tables.row("r1")?.cells["f_size"], 5)
	})
})

describe("a table's rows", () => {
	it("take only values of their fields' kinds", () => {
		const { tables, docs } = tasks()
		const write = (
			cells: Record<string, string | number | null | { type: "doc"; id: string }>,
			key: string,
		) =>
			tables.setCells(
				"r1",
				Object.fromEntries(
					Object.keys(cells).map((field) => [field, tables.row("r1")?.cells[field] ?? null]),
				),
				cells,
				person(ADA, 40),
				key,
			)
		refused("BadInput", () => write({ f_size: "three" }, "k1"), "Size takes a number")
		refused("BadInput", () => write({ f_state: "Done-ish" }, "k2"), "one of its choices")
		refused("BadInput", () => write({ f_who: "eve@example.com" }, "k3"), "a member")
		refused("BadInput", () => write({ f_nope: "x" }, "k4"), "no field like that")
		refused("BadInput", () => write({ f_name: 7 }, "k5"))
		write({ f_state: "On it", f_who: BOB }, "k6")
		assert.deepStrictEqual(tables.row("r1")?.cells, {
			f_name: "Write the post",
			f_size: 3,
			f_state: "On it",
			f_who: BOB,
		})
		// a link is checked when written; once its record is gone it reads as gone, never an error
		tables.addField("t1", { id: "f_doc", name: "Brief", kind: "link" }, person(ADA, 41), "k-link")
		refused("BadInput", () => write({ f_doc: { type: "doc", id: "doc_missing" } }, "k7"), "a link")
		docs.create({ id: "doc_brief", title: "Brief" }, person(ADA, 42), "k-doc")
		write({ f_doc: { type: "doc", id: "doc_brief" } }, "k8")
		assert.deepStrictEqual(tables.row("r1")?.cells["f_doc"], { type: "doc", id: "doc_brief" })
	})

	it("let two people write different cells of one row, and refuse a write over a cell that moved", () => {
		const { tables } = tasks()
		const seen = tables.row("r1")?.cells ?? {}
		tables.setCells(
			"r1",
			{ f_size: seen["f_size"] ?? null },
			{ f_size: 8 },
			person(ADA, 40),
			"k-ada",
		)
		// Bob saw the row before Ada wrote: his write of another cell still goes in
		tables.setCells(
			"r1",
			{ f_state: seen["f_state"] ?? null },
			{ f_state: "Shipped" },
			person(BOB, 41),
			"k-bob",
		)
		assert.deepStrictEqual(
			[tables.row("r1")?.cells["f_size"], tables.row("r1")?.cells["f_state"]],
			[8, "Shipped"],
		)
		// but not over the cell Ada moved
		refused("Changed", () =>
			tables.setCells("r1", { f_size: 3 }, { f_size: 4 }, person(BOB, 42), "k-bob2"),
		)
	})

	it("come back from an undo with their mark, also when it is another cell that was put back", () => {
		const { tables, records } = tasks()
		const stranger = { ...person(BOB, 40), outside: true }
		tables.setCells("r1", { f_name: "Write the post" }, { f_name: "Do this" }, stranger, "k1")
		tables.setCells("r1", { f_name: "Do this" }, { f_name: "Write it" }, person(ADA, 41), "k2")
		assert.deepStrictEqual(records.outside("row", "r1"), [])
		const last = () => records.history("row", "r1").at(-1)?.seq ?? 0
		records.undo(last(), person(ADA, 42), "k3")
		assert.deepStrictEqual(records.outside("row", "r1"), ["cells"])
		// what the stranger wrote undone: the row's words are the team's again
		records.undo(last(), person(ADA, 43), "k4")
		assert.deepStrictEqual(records.outside("row", "r1"), [])
		const size = { ...person(BOB, 44), outside: true }
		tables.setCells("r1", { f_size: 3 }, { f_size: 5 }, person(ADA, 44), "k5")
		const ours = last()
		tables.setCells("r1", { f_name: "Write it" }, { f_name: "Do that" }, size, "k6")
		records.undo(ours, person(ADA, 45), "k7")
		assert.deepStrictEqual(records.outside("row", "r1"), ["cells"])
	})

	it("keep the same cells written again by someone else after an undo", () => {
		const { tables, records, undo, lastLine } = tasks()
		const before = { f_size: 3, f_name: "Write the post" }
		const after = { f_size: 5, f_name: "Write it" }
		tables.setCells("r1", before, after, person(ADA, 40), "first")
		const change = lastLine()
		undo(change, person(ADA, 41), "undo")
		tables.setCells("r1", before, after, person(BOB, 42), "later")
		const latest = lastLine()
		refused("Changed", () => records.undo(change, person(ADA, 43), "again"), "undone already")
		assert.deepStrictEqual(tables.row("r1")?.cells, after)
		assert.strictEqual(lastLine(), latest)
	})

	it("keep only the written cells in each line, and refuse an undo when one of them moved since", () => {
		const { tables, records } = tasks()
		tables.setCells(
			"r1",
			{ f_name: "Write the post", f_size: 3 },
			{ f_name: "Write it", f_size: 5 },
			person(ADA, 40),
			"k1",
		)
		const [first] = records.history("row", "r1").filter((line) => line.field === "cells")
		assert.deepStrictEqual(
			[first?.was, first?.now],
			[
				JSON.stringify({ f_name: "Write the post", f_size: 3 }),
				JSON.stringify({ f_name: "Write it", f_size: 5 }),
			],
		)
		// Bob moves the size: undoing Ada's write is refused, as any undo over a later change is
		tables.setCells("r1", { f_size: 5 }, { f_size: 8 }, person(BOB, 41), "k2")
		refused("Changed", () => records.undo(first?.seq ?? 0, person(ADA, 42), "k-undo"))
		assert.deepStrictEqual(
			[tables.row("r1")?.cells["f_name"], tables.row("r1")?.cells["f_size"]],
			["Write it", 8],
		)
		// Bob's write undoes, then Ada's, leaving her later write of another cell alone
		tables.setCells("r1", { f_state: null }, { f_state: "On it" }, person(ADA, 43), "k3")
		const lines = records.history("row", "r1").filter((line) => line.field === "cells")
		records.undo(lines[1]?.seq ?? 0, person(BOB, 44), "k-undo-bob")
		records.undo(first?.seq ?? 0, person(ADA, 45), "k-undo-ada")
		assert.deepStrictEqual(tables.row("r1")?.cells, {
			f_name: "Write the post",
			f_size: 3,
			f_state: "On it",
		})
		// and an undo of that undo puts both forward again
		const undone = records.history("row", "r1").at(-1)
		records.undo(undone?.seq ?? 0, person(ADA, 46), "k-redo")
		assert.deepStrictEqual(
			[tables.row("r1")?.cells["f_name"], tables.row("r1")?.cells["f_size"]],
			["Write it", 5],
		)
	})

	it("read only the cells of fields their table has, and nothing from cells that can't be read", () => {
		const { tables, sql } = tasks()
		tables.setCells("r1", { f_name: "Write the post" }, { f_name: "Kept" }, person(ADA, 50), "k1")
		sql.run(
			"UPDATE data_rows SET cells = ? WHERE id = 'r1'",
			JSON.stringify({ f_name: "Kept", f_gone: "never a field here" }),
		)
		assert.deepStrictEqual(tables.row("r1")?.cells, { f_name: "Kept" })
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.find((row) => row.id === "r1")?.cells,
			{ f_name: "Kept" },
		)
		sql.run("UPDATE data_rows SET cells = 'not json' WHERE id = 'r1'")
		assert.deepStrictEqual(tables.row("r1")?.cells, {})
	})

	// SEEN: a paste of three lines made three rows in the same moment, and they came back in the
	// order of their random ids: Third before Second one time in three
	it("made together in one moment keep the order they were given, whatever their ids, across pages", () => {
		const { tables } = tasks()
		const ids = ["r_z", "r_m", "r_a", "r_q", "r_b"]
		tables.addRows(
			"t1",
			ids.map((id) => ({ id, cells: {} })),
			person(ADA, 20),
			"k-many",
		)
		const first = tables.rows("t1", { take: 3 })
		const second = tables.rows("t1", { take: 3, after: first.next ?? "" })
		assert.deepStrictEqual(
			[...first.rows, ...second.rows].map((row) => row.id),
			["r1", ...ids],
		)
		// archived and restored, a row is where it was
		for (const id of ["r_m", "r_a"]) {
			tables.editRow(id, "archived", false, true, person(ADA, 30), `k-away-${id}`)
		}
		for (const id of ["r_a", "r_m"]) {
			tables.editRow(id, "archived", true, false, person(ADA, 31), `k-back-${id}`)
		}
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
			["r1", ...ids],
		)
	})

	it("stay in their table, page in the order they came, and follow the schema they were written to", () => {
		const { tables } = tasks()
		for (let index = 2; index <= 5; index += 1) {
			tables.addRow(
				{ id: `r${index}`, table: "t1", cells: {} },
				person(ADA, 20 + index),
				`k-r${index}`,
			)
		}
		tables.create({ id: "t2", title: "Other" }, person(ADA, 30), "k-t2")
		tables.addRow({ id: "r9", table: "t2", cells: {} }, person(ADA, 31), "k-r9")
		const first = tables.rows("t1", { take: 3 })
		const second = tables.rows("t1", { take: 3, after: first.next ?? "" })
		assert.deepStrictEqual(
			[...first.rows, ...second.rows].map((row) => row.id),
			["r1", "r2", "r3", "r4", "r5"],
		)
		assert.isNull(second.next)
		assert.strictEqual(tables.get("t1")?.rows, 5)
		refused("BadInput", () => tables.rows("t1", { take: 3, after: "nonsense" }))
		refused("BadInput", () => tables.rows("t1", { take: 3, after: "31:r9" }))
		refused("BadInput", () => tables.rows("t1", { take: 3, after: "99:r1" }))
		// a row written after a field changed carries the schema it was written to
		tables.addField("t1", { id: "f_more", name: "More", kind: "text" }, person(ADA, 40), "k-more")
		tables.setCells("r2", { f_more: null }, { f_more: "yes" }, person(ADA, 41), "k-w")
		assert.deepStrictEqual([tables.row("r1")?.schema, tables.row("r2")?.schema], [4, 5])
	})

	it("sit at the top, where a table names a project, or in a doc, which names none", () => {
		const made = tasks()
		const { tables, docs } = made
		docs.create({ id: "doc_plan", title: "Plan" }, person(ADA, 30), "k-doc")
		tables.create({ id: "t_in", title: "In the doc", doc: "doc_plan" }, person(ADA, 31), "k-tin")
		assert.deepStrictEqual(
			tables.inDoc("doc_plan").map((table) => table.id),
			["t_in"],
		)
		assert.deepStrictEqual(
			tables.list().map((table) => table.id),
			["t1"],
		)
		made.projects.create({ id: "p1", title: "Launch" }, person(ADA, 32), "k-p1")
		refused(
			"BadInput",
			() => tables.edit("t_in", "project", null, "p1", person(ADA, 33), "k-p"),
			"at the top",
		)
		tables.edit("t1", "project", null, "p1", person(ADA, 34), "k-p2")
		assert.deepStrictEqual(
			tables.list("p1").map((table) => table.id),
			["t1"],
		)
	})

	it("are listed archived too only when asked, and never those in a doc", () => {
		const made = tasks()
		const { tables, docs } = made
		docs.create({ id: "doc_plan", title: "Plan" }, person(ADA, 30), "k-doc")
		tables.create({ id: "t_in", title: "In the doc", doc: "doc_plan" }, person(ADA, 31), "k-tin")
		made.projects.create({ id: "p1", title: "Launch" }, person(ADA, 32), "k-p1")
		tables.create({ id: "t_old", title: "Old", project: "p1" }, person(ADA, 33), "k-old")
		tables.edit("t_old", "archived", false, true, person(ADA, 34), "k-arch")
		// left out, the live ones alone, as before
		assert.deepStrictEqual(idsOf(tables.list()), ["t1"])
		assert.deepStrictEqual(idsOf(tables.list(undefined, false)), ["t1"])
		assert.deepStrictEqual(idsOf(tables.list(undefined, true)), ["t1", "t_old"])
		assert.deepStrictEqual(idsOf(tables.list("p1")), [])
		assert.deepStrictEqual(idsOf(tables.list("p1", true)), ["t_old"])
	})

	it("are listed with those in a doc when asked, each naming its doc", () => {
		const { tables, docs } = tasks()
		docs.create({ id: "doc_plan", title: "Plan" }, person(ADA, 30), "k-doc")
		tables.create({ id: "t_in", title: "In the doc", doc: "doc_plan" }, person(ADA, 31), "k-tin")
		assert.deepStrictEqual(
			tables.list(undefined, false, true).map((table) => [table.id, table.home]),
			[
				["t_in", "doc:doc_plan"],
				["t1", null],
			],
		)
	})
})

// SEEN (KIR-1241): archiving a doc put the docs inside it away with it, but left its table live:
// rows went in, and the table showed in no list. A table goes away and comes back with its doc.
// SEEN 2026-12-19 (KIR-1327): a date cell took 2026-02-30, a day the calendar doesn't have
describe("a date cell", () => {
	it("takes a day the calendar has, and refuses one it doesn't", () => {
		const made = tasks()
		const { tables } = made
		tables.addField("t1", { id: "f_due", name: "Due", kind: "date" }, person(ADA, 15), "k-f5")
		refused(
			"BadInput",
			() => tables.setCells("r1", {}, { f_due: "2026-02-30" }, person(ADA, 30), "k-bad"),
			"Due takes a date, like 2026-12-31.",
		)
		tables.setCells("r1", {}, { f_due: "2028-02-29" }, person(ADA, 31), "k-leap")
		assert.strictEqual(tables.row("r1")?.cells["f_due"], "2028-02-29")
	})
})

describe("a table in a doc", () => {
	it("is put away with its doc, or a doc above it, and comes back when that one is restored", () => {
		const made = board()
		const { docs, tables } = made
		docs.create({ id: "top", title: "Top" }, person(ADA, 10), "k-top")
		docs.create({ id: "plan", title: "Plan", home: "doc:top" }, person(ADA, 11), "k-plan")
		tables.create({ id: "t1", title: "Budget lines", doc: "plan" }, person(ADA, 12), "k-t1")
		tables.addField("t1", { id: "f1", name: "Name", kind: "text" }, person(ADA, 13), "k-f1")
		tables.addRow({ id: "r1", table: "t1", cells: { f1: "Water" } }, person(ADA, 14), "k-r1")
		const away = "Budget lines came with the archived doc Top: restore that one to bring it back."
		docs.edit("top", "archived", false, true, person(ADA, 20), "k-away")
		assert.isTrue(tables.get("t1")?.archived)
		assert.strictEqual(tables.get("t1")?.archivedWith, "Top")
		refused(
			"Archived",
			() =>
				tables.addRow({ id: "r2", table: "t1", cells: { f1: "Power" } }, person(ADA, 21), "k-r2"),
			away,
		)
		refused("Archived", () => tables.checkRows("t1", [{ f1: "Gas" }]), away)
		refused(
			"Archived",
			() => tables.setCells("r1", { f1: "Water" }, { f1: "Wet" }, person(ADA, 22), "k-c"),
			"came with the archived doc Top",
		)
		refused(
			"Archived",
			() => tables.edit("t1", "title", "Budget lines", "Costs", person(ADA, 23), "k-t"),
			away,
		)
		docs.edit("top", "archived", true, false, person(ADA, 30), "k-back")
		assert.isFalse(tables.get("t1")?.archived)
		assert.isNull(tables.get("t1")?.archivedWith ?? null)
		tables.addRow({ id: "r2", table: "t1", cells: { f1: "Power" } }, person(ADA, 31), "k-r2")
		assert.strictEqual(tables.rows("t1", { take: 10 }).rows.length, 2)
	})
})

for (const home of ["t1", "plan", "top"] as const) {
	it(`freezes assigned rows and their conversations with ${home}, leaving direct archives alone`, () => {
		const { tables, docs, messages } = tasks(true)
		const who = person(ADA, 31)
		tables.addRow(
			{ id: "r2", table: "t1", cells: { f_name: "Older draft", f_state: "On it" } },
			who,
			"k-r2",
		)
		tables.editRow("r2", "assignee", null, ADA, who, "k-a2")
		tables.editRow("r2", "archived", false, true, who, "k-hide")
		tables.editRow("r1", "assignee", null, ADA, who, "k-a1")
		tables.setCells("r1", { f_state: null }, { f_state: "On it" }, who, "k-open")
		const first = { id: "m1", homeType: "row", home: "r1", body: "Ready for review" } as const
		messages.post(first, who, "k-m")
		const away = (to: boolean) =>
			home === "t1"
				? tables.edit(home, "archived", !to, to, who, `t-${to}`)
				: docs.edit(home, "archived", !to, to, who, `d-${to}`)
		assert.deepStrictEqual(
			tables.openFor(ADA).map((r) => r.id),
			["r1"],
		)
		away(true)
		assert.deepStrictEqual(tables.openFor(ADA), [])
		assert.isTrue(tables.found("Write", 5)[0]?.archived)
		assert.isTrue(tables.cardsOf(["r1"])[0]?.archived)
		assert.isTrue(messages.find("review", 5, ADA)[0]?.homeArchived)
		refused("Archived", () => messages.post({ ...first, id: "m2", body: "Late" }, who, "k-late"))
		refused("Archived", () => messages.edit("m1", "body", first.body, "Edited", who, "k-edit"))
		assert.strictEqual(messages.thread("row", "r1")[0]?.body, first.body)
		assert.isFalse(tables.row("r1")?.archived)
		away(false)
		assert.deepStrictEqual(
			tables.openFor(ADA).map((r) => r.id),
			["r1"],
		)
		assert.isFalse(tables.found("Write", 5)[0]?.archived)
		assert.isTrue(tables.row("r2")?.archived)
		messages.edit("m1", "body", first.body, "Edited", who, "k-after")
		assert.strictEqual(messages.get("m1")?.body, "Edited")
	})
}

describe("a row's thread", () => {
	it("is posted in like an issue's, frozen while the row is archived, and goes when the row is purged", () => {
		const { messages, tables, records } = tasks()
		messages.post(
			{ id: "m1", homeType: "row", home: "r1", body: "Who writes this?" },
			person(ADA, 40),
			"k-m1",
		)
		assert.deepStrictEqual(
			messages.thread("row", "r1").map((message) => message.body),
			["Who writes this?"],
		)
		refused("NotFound", () =>
			messages.post(
				{ id: "m2", homeType: "row", home: "r_nope", body: "Lost" },
				person(ADA, 41),
				"k-m2",
			),
		)
		tables.editRow("r1", "archived", false, true, person(ADA, 42), "k-arch")
		refused("Archived", () =>
			messages.post(
				{ id: "m3", homeType: "row", home: "r1", body: "Late" },
				person(ADA, 43),
				"k-m3",
			),
		)
		// still there to read on the row, while it is archived
		assert.strictEqual(messages.get("m1")?.body, "Who writes this?")
		records.purge("row", "r1", person(ADA, 44), "k-purge")
		assert.isUndefined(messages.get("m1"))
	})
})

describe("a person's open rows", () => {
	it("are their rows still to do or doing, doing first, and leave out done, others' and archived ones", () => {
		const { tables } = tasks()
		const add = (id: string, cells: Record<string, string>, at: number) =>
			tables.addRow({ id, table: "t1", cells }, person(ADA, at), `k-${id}`)
		add("r2", { f_name: "Draw the chart", f_state: "On it" }, 30)
		add("r3", { f_name: "Book the room", f_state: "Not yet" }, 31)
		add("r4", { f_name: "Ship it", f_state: "Shipped" }, 32)
		add("r5", { f_name: "Bob's own", f_state: "On it" }, 33)
		add("r6", { f_name: "Put away", f_state: "Not yet" }, 34)
		for (const [id, who, at] of [
			["r1", ADA, 40],
			["r2", ADA, 41],
			["r3", ADA, 42],
			["r4", ADA, 43],
			["r5", BOB, 44],
			["r6", ADA, 45],
		] as const) {
			tables.editRow(id, "assignee", null, who, person(ADA, at), `k-as-${id}`)
		}
		tables.editRow("r6", "archived", false, true, person(ADA, 46), "k-arch-r6")
		assert.deepStrictEqual(
			tables.openFor(ADA).map((row) => [row.id, row.name, row.status, row.group, row.tableTitle]),
			[
				["r2", "Draw the chart", "On it", "doing", "Launch tasks"],
				["r3", "Book the room", "Not yet", "todo", "Launch tasks"],
			],
		)
		assert.deepStrictEqual(
			tables.openFor(BOB).map((row) => row.id),
			["r5"],
		)
	})
})

describe("rows brought in from an upload", () => {
	it("are checked whole before any is written, the first bad row named", () => {
		const { tables } = tasks()
		refused(
			"BadInput",
			() => tables.checkRows("t1", [{ f_name: "Fine" }, { f_size: "three" }, { f_size: "four" }]),
			"Row 2:",
		)
		refused(
			"BadInput",
			() => tables.checkRows("t1", [{ f_name: "Fine" }, "not a row"]),
			"Row 2 isn't",
		)
		refused("BadInput", () => tables.checkRows("t1", []))
		refused("NotFound", () => tables.checkRows("nope", [{}]))
		assert.strictEqual(tables.checkRows("t1", [{ f_name: "A" }, { f_size: 2 }]).length, 2)
	})

	it("are written a batch at a time, a batch written again adds nothing, and a batch undoes as one", () => {
		const { tables, imports, undoGroups } = tasks()
		imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
		const batch = [{ f_name: "One" }, { f_name: "Two" }]
		assert.strictEqual(tables.addBatch("i1", "t1", 0, batch, person(ADA, 51)), 2)
		assert.strictEqual(tables.addBatch("i1", "t1", 0, batch, person(ADA, 52)), 0)
		assert.strictEqual(tables.addBatch("i1", "t1", 1, [{ f_name: "Three" }], person(ADA, 53)), 1)
		assert.strictEqual(tables.row("i1-r1001")?.cells["f_name"], "Three")
		assert.strictEqual(tables.rows("t1", { take: 10 }).rows.length, 4)
		undoGroups.run(
			undoGroups.plan({ import: "i1", batch: 0 }, person(ADA, 60)),
			person(ADA, 60),
			"k-undo-b0",
		)
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
			["r1", "i1-r1001"],
		)
	})

	it("are taken back by one undo, except a row changed since, which is left as it is and counted", () => {
		const { tables, imports, undoGroups } = tasks()
		imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
		tables.addBatch("i1", "t1", 0, [{ f_name: "One" }, { f_name: "Two" }], person(ADA, 51))
		tables.setCells(
			"i1-r1",
			{ f_name: "One" },
			{ f_name: "One, edited" },
			person(ADA, 52),
			"k-edit",
		)
		refused("NotAllowedHere", () => undoGroups.run({ rows: "i1" }, person(ADA, 58), "k-undo-all"))
		imports.stop("i1", person(ADA, 59))
		const run = undoGroups.run({ rows: "i1" }, person(ADA, 60), "k-undo-all")
		assert.deepStrictEqual(undoGroups.run({ rows: "i1" }, person(ADA, 61), "k-undo-all"), run)
		assert.strictEqual(run.undone, 1)
		assert.strictEqual(run.left, 1)
		assert.deepStrictEqual(
			tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
			["r1", "i1-r1"],
		)
		assert.strictEqual(tables.row("i1-r1")?.cells["f_name"], "One, edited")
	})

	it("go only into a table, named at the start", () => {
		const { imports } = tasks()
		refused("BadInput", () => imports.start("i2", "table-rows", person(ADA, 50)))
		refused("BadInput", () => imports.start("i3", "tracker", person(ADA, 50), undefined, "t1"))
		refused("NotFound", () => imports.start("i4", "table-rows", person(ADA, 50), undefined, "gone"))
		assert.strictEqual(
			imports.start("i5", "table-rows", person(ADA, 50), undefined, "t1").target,
			"t1",
		)
	})
})

describe("rows as cards in a doc", () => {
	it("say each row's name, table and status, leaving out one that is gone", () => {
		const { tables } = tasks()
		tables.addRow({ id: "r2", table: "t1", cells: { f_state: "On it" } }, person(ADA, 30), "k-r2")
		assert.deepStrictEqual(tables.cardsOf(["r1", "r2", "gone"]), [
			{
				id: "r1",
				name: "Write the post",
				tableTitle: "Launch tasks",
				status: null,
				archived: false,
			},
			{ id: "r2", name: "", tableTitle: "Launch tasks", status: "On it", archived: false },
		])
	})
})

it("lists and takes back every row of a large paste", () => {
	const { tables, imports, undoGroups } = tasks()
	imports.start("i1", "table-rows", person(ADA, 50), undefined, "t1")
	imports.confirm("i1", {}, [], person(ADA, 50))
	for (let i = 0; i < 11; i++) {
		tables.addBatch(
			"i1",
			"t1",
			i,
			Array.from({ length: 100 }, (_, j) => ({ f_name: String(i * 100 + j) })),
			person(ADA, 51),
		)
	}
	assert.strictEqual(
		undoGroups.changes({ by: ADA, from: 51, until: 52 }, person(ADA, 60)).length,
		1100,
	)
	undoGroups.run(undoGroups.plan({ import: "i1" }, person(ADA, 60)), person(ADA, 60), "u1")
	assert.deepStrictEqual(
		tables.rows("t1", { take: 10 }).rows.map((row) => row.id),
		["r1"],
	)
})
