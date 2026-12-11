import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { assert, it } from "@effect/vitest"
import { PRIORITY_RANK, STATUS_RANK } from "../src/CardDatabase.ts"

const DIR = new URL("../migrations/", import.meta.url)

/** A database with every migration applied in order, as a deploy leaves it. */
const migrated = () => {
	const db = new DatabaseSync(":memory:")
	for (const file of readdirSync(DIR).toSorted()) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	return db
}

/** How SQLite means to run a statement: which index, and whether it sorts. */
const planOf = (db: DatabaseSync, sql: string) =>
	db
		.prepare(`EXPLAIN QUERY PLAN ${sql}`)
		.all()
		.map((row) => String(row["detail"]))
		.join("; ")

it("the migrations run in order on an empty database, and again on one that has them", () => {
	const db = migrated()
	for (const file of readdirSync(DIR).toSorted()) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	const tables = db
		.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'trigger') ORDER BY name")
		.all()
		.map((row) => String(row["name"]))
	for (const name of [
		"project_cards",
		"project_search",
		"project_search_erased",
		"task_cards",
		"task_search",
		"task_search_erased",
		"text",
	]) {
		assert.include(tables, name)
	}
})

it("a page of the board is read in an index's order, without a sort", () => {
	const db = migrated()
	const board = `${STATUS_RANK}, ${PRIORITY_RANK}, number DESC`
	for (const [where, index] of [
		["archived = 0", "task_cards_board"],
		["archived = 0 AND project = 'p'", "task_cards_project_board"],
		[`archived = 0 AND ${STATUS_RANK} IN (1, 2, 3)`, "task_cards_board"],
	] as const) {
		const plan = planOf(
			db,
			`SELECT card FROM task_cards WHERE ${where} ORDER BY ${board} LIMIT 101`,
		)
		assert.include(plan, index)
		assert.notInclude(plan, "TEMP B-TREE", plan)
	}
})

it("counts and the newest page come from an index", () => {
	const db = migrated()
	const counts = planOf(
		db,
		"SELECT status, COUNT(*) FROM task_cards WHERE archived = 0 GROUP BY status",
	)
	assert.include(counts, "COVERING INDEX task_cards_counts")
	const newest = planOf(
		db,
		"SELECT card FROM task_cards WHERE archived = 0 ORDER BY number DESC LIMIT 101",
	)
	assert.include(newest, "task_cards_newest")
	assert.notInclude(newest, "TEMP B-TREE", newest)
})

it("a text erased leaves search", () => {
	const db = migrated()
	db.exec(`
		INSERT INTO text (record, digest, body) VALUES ('task_1', 'd', '"Fix the sidebar"');
		INSERT INTO task_cards (id, number, status, archived, seq, version, card) VALUES ('task_1', 7, 'todo', 0, 1, 0, '{}');
		INSERT INTO task_search (rowid, words) VALUES (7, 'KIR-7 Fix the sidebar');
	`)
	const found = () =>
		db.prepare(`SELECT rowid FROM task_search WHERE task_search MATCH '"sidebar"'`).all().length
	assert.strictEqual(found(), 1)
	db.exec("DELETE FROM text WHERE record = 'task_1'")
	assert.strictEqual(found(), 0)
})

it("a project is found by its name through an index, and its name erased leaves search", () => {
	const db = migrated()
	db.exec(`
		INSERT INTO text (record, digest, body) VALUES ('project_1', 'd', '"Search"');
		INSERT INTO project_search (id, name) VALUES ('project_1', 'search');
	`)
	const plan = planOf(db, "SELECT id FROM project_search WHERE name = 'search'")
	assert.include(plan, "project_search_name")
	db.exec("DELETE FROM text WHERE record = 'project_1'")
	assert.strictEqual(db.prepare("SELECT id FROM project_search").all().length, 0)
})

it("projects written before the search table are found by the names they hold", () => {
	const db = new DatabaseSync(":memory:")
	const files = readdirSync(DIR).toSorted()
	for (const file of files.filter((name) => name < "0005")) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	db.exec(`
		INSERT INTO text (record, digest, body) VALUES ('project_1', 'd', '" Search "');
		INSERT INTO project_cards (id, cursor, archived, seq, version, card) VALUES ('project_1', 'c', 0, 1, 0, '{"title":{"subject":"project_1","box":"text.d"}}');
	`)
	for (const file of files.filter((name) => name >= "0005")) {
		db.exec(readFileSync(new URL(file, DIR), "utf8"))
	}
	assert.deepStrictEqual(
		db
			.prepare("SELECT id, name FROM project_search")
			.all()
			.map((row) => ({ ...row })),
		[{ id: "project_1", name: "search" }],
	)
})
