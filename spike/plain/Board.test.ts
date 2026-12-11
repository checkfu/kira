import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"
import { makeBoard, Refused, SCHEMA } from "./Board.ts"
import type { Sql } from "./Board.ts"

/** The database in memory, as a Durable Object's SQLite would be given. */
const database = (): Sql => {
	const db = new DatabaseSync(":memory:")
	db.exec(SCHEMA)
	return {
		all: (query, ...binds) => db.prepare(query).all(...(binds as Array<null>)) as never,
		run: (query, ...binds) => void db.prepare(query).run(...(binds as Array<null>)),
		atomically: (work) => {
			db.exec("BEGIN")
			try {
				const done = work()
				db.exec("COMMIT")
				return done
			} catch (error) {
				db.exec("ROLLBACK")
				throw error
			}
		},
	}
}

const ada = { by: "ada@example.com", agent: null, at: 1000 }
const agent = { by: "ada@example.com", agent: "claude", at: 2000 }
const refusal = (work: () => unknown) => {
	try {
		work()
	} catch (error) {
		if (error instanceof Refused) return error.tag
		throw error
	}
	return "ran"
}

test("a task is filed with the next number, and a resend files nothing new", () => {
	const board = makeBoard(database())
	assert.equal(board.file({ id: "a", title: "First" }, ada, "k1").number, 1)
	assert.equal(board.file({ id: "b", title: "Second" }, ada, "k2").number, 2)
	assert.equal(board.file({ id: "c", title: "Second" }, ada, "k2").id, "b")
	assert.equal(board.list({}, { take: 10 }).entries.length, 2)
	assert.equal(
		refusal(() => board.file({ id: "d", title: " " }, ada, "k3")),
		"BadInput",
	)
})

test("an edit changes one field, and is refused when the field moved on, the task is archived, or there is none", () => {
	const board = makeBoard(database())
	board.file({ id: "a", title: "First" }, ada, "k1")
	assert.equal(board.edit("a", "status", "backlog", "todo", ada, "k2").status, "todo")
	assert.equal(
		refusal(() => board.edit("a", "status", "backlog", "done", ada, "k3")),
		"Changed",
	)
	assert.equal(
		refusal(() => board.edit("nope", "status", "backlog", "done", ada, "k4")),
		"NotFound",
	)
	assert.equal(
		refusal(() => board.edit("a", "status", "todo", "soon" as never, ada, "k5")),
		"BadInput",
	)
	board.edit("a", "archived", false, true, ada, "k6")
	assert.equal(
		refusal(() => board.edit("a", "title", "First", "Renamed", ada, "k7")),
		"Archived",
	)
	assert.equal(board.edit("a", "archived", true, false, ada, "k8").archived, false)
})

test("a refused edit leaves nothing behind", () => {
	const board = makeBoard(database())
	board.file({ id: "a", title: "First" }, ada, "k1")
	const before = board.pulse()
	assert.equal(
		refusal(() => board.edit("a", "priority", "high", "low", ada, "k2")),
		"Changed",
	)
	assert.equal(board.pulse(), before)
})

test("a task's history says who changed what, and undo puts one change back as a new change", () => {
	const board = makeBoard(database())
	board.file({ id: "a", title: "First" }, ada, "k1")
	board.edit("a", "status", "backlog", "in_progress", agent, "k2")
	board.edit("a", "assignee", null, "ada@example.com", ada, "k3")
	const { history } = board.get(1) ?? { history: [] }
	assert.deepEqual(
		history.map(({ field, was, now, agent: by }) => [field, was, now, by]),
		[
			["filed", null, "First", null],
			["status", "backlog", "in_progress", "claude"],
			["assignee", null, "ada@example.com", null],
		],
	)
	const undone = board.undo(history[1]?.seq ?? 0, ada, "k4")
	assert.equal(undone.status, "backlog")
	assert.equal(board.get(1)?.history.at(-1)?.undoes, history[1]?.seq)
	// the status moved on since that undo's change: undoing the first edit again is refused
	assert.equal(
		refusal(() => board.undo(history[1]?.seq ?? 0, ada, "k5")),
		"Changed",
	)
	assert.equal(
		refusal(() => board.undo(history[0]?.seq ?? 0, ada, "k6")),
		"NothingToUndo",
	)
})

test("a list is paged in the board's order, by filter, and counted by status", () => {
	const board = makeBoard(database())
	for (let n = 1; n <= 7; n++) {
		board.file(
			{ id: `t${n}`, title: `Task ${n}`, project: n % 2 === 0 ? "p1" : null },
			ada,
			`f${n}`,
		)
	}
	board.edit("t2", "status", "backlog", "in_progress", ada, "e1")
	board.edit("t5", "priority", "none", "urgent", ada, "e2")
	board.edit("t7", "archived", false, true, ada, "e3")
	const walk = (after?: string): Array<number> => {
		const page = board.list(
			{},
			{ order: "board", take: 2, ...(after === undefined ? {} : { after }) },
		)
		const numbers = page.entries.map((task) => task.number)
		return page.cursor === null ? numbers : [...numbers, ...walk(page.cursor)]
	}
	assert.deepEqual(walk(), [2, 5, 6, 4, 3, 1])
	assert.deepEqual(
		board.list({ project: "p1" }, { take: 10 }).entries.map((t) => t.number),
		[6, 4, 2],
	)
	assert.deepEqual(
		board.list({ project: null, archived: true }, { take: 10 }).entries.map((t) => t.number),
		[7, 5, 3, 1],
	)
	assert.deepEqual(board.counts({}), { backlog: 5, in_progress: 1 })
})

test("search finds a task by words in its title or by its key, and follows a rename", () => {
	const board = makeBoard(database())
	board.file({ id: "a", title: "Sign in does nothing on Safari" }, ada, "k1")
	board.file({ id: "b", title: "Export to CSV" }, ada, "k2")
	assert.deepEqual(
		board.list({ text: "safari sign" }, { take: 10 }).entries.map((t) => t.number),
		[1],
	)
	assert.deepEqual(
		board.list({ text: "KIR-2" }, { take: 10 }).entries.map((t) => t.number),
		[2],
	)
	board.edit("b", "title", "Export to CSV", "Download a spreadsheet", ada, "k3")
	assert.deepEqual(board.list({ text: "export" }, { take: 10 }).entries, [])
	assert.deepEqual(
		board.list({ text: "spreadsheet" }, { take: 10 }).entries.map((t) => t.number),
		[2],
	)
})

test("100,000 tasks: a board page and a count stay quick", () => {
	const sql = database()
	const board = makeBoard(sql)
	sql.atomically(() => {
		for (let n = 1; n <= 100_000; n++) {
			sql.run(
				"INSERT INTO tasks (id, number, title, status, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, 0)",
				`t${n}`,
				n,
				`Task ${n}`,
				["backlog", "todo", "in_progress", "done"][n % 4],
				["none", "low", "high"][n % 3],
			)
		}
	})
	const timed = (work: () => unknown) => {
		const started = performance.now()
		work()
		return performance.now() - started
	}
	const first = board.list({}, { order: "board", take: 100 })
	const page = timed(() => board.list({}, { order: "board", take: 100, after: first.cursor ?? "" }))
	const count = timed(() => board.counts({}))
	const edit = timed(() => board.edit("t500", "priority", "high", "urgent", ada, "big"))
	console.log(
		`board page ${page.toFixed(1)} ms, counts ${count.toFixed(1)} ms, edit ${edit.toFixed(1)} ms`,
	)
	assert.ok(page < 50 && count < 200 && edit < 50)
})
