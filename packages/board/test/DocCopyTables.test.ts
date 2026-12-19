import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"

// KIR-1094: a doc's Duplicate copied the docs inside it but not its tables: the copy's text still
// linked the first's table, so a row typed in the copy landed in the first.
describe("a copy of a doc with a table in it", () => {
	it("has a table of its own, with the same columns and rows, that its text links", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		const text = "Plan.\n\n[h1](/table/t)\n"
		made.docs.create({ id: "d", title: "Spec", text }, person(ADA, 2), "kd")
		made.tables.create({ id: "t", title: "h1", doc: "d" }, person(ADA, 3), "kt")
		made.tables.addField("t", { id: "said", name: "Said", kind: "text" }, person(ADA, 4), "kf")
		made.tables.addRow({ id: "r", table: "t", cells: { said: "First" } }, person(ADA, 5), "kr")
		made.docs.create(
			{ id: "c", title: "Spec copy", text, copyOf: "d", inside: true },
			person(ADA, 6),
			"kc",
		)
		const [copy, more] = made.tables.inDoc("c")
		assert.isUndefined(more)
		assert.isDefined(copy)
		assert.notStrictEqual(copy?.id, "t")
		assert.strictEqual(copy?.title, "h1")
		assert.deepStrictEqual(
			copy?.fields.map((field) => field.name),
			made.tables.get("t")?.fields.map((field) => field.name),
		)
		const cells = made.tables.rows(copy?.id ?? "", { take: 10 }).rows.map((row) => row.cells)
		assert.deepStrictEqual(cells, [{ said: "First" }])
		assert.strictEqual(made.docs.get("c")?.text, `Plan.\n\n[h1](/table/${copy?.id ?? ""})\n`)
		// the first is as it was
		assert.strictEqual(made.docs.get("d")?.text, text)
		assert.deepStrictEqual(
			made.tables.inDoc("d").map((table) => table.id),
			["t"],
		)
		assert.strictEqual(made.tables.rows("t", { take: 10 }).rows.length, 1)
	})

	it("copies the tables of the docs inside it too, each in its own copy", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.docs.create({ id: "d", title: "Spec" }, person(ADA, 2), "kd")
		made.docs.create(
			{ id: "u", title: "Notes", text: "[h2](/table/t2)\n", home: "doc:d" },
			person(ADA, 2),
			"ku",
		)
		made.tables.create({ id: "t2", title: "h2", doc: "u" }, person(ADA, 3), "kt")
		made.docs.create(
			{ id: "c", title: "Spec copy", copyOf: "d", inside: true },
			person(ADA, 6),
			"kc",
		)
		const [copy] = made.tables.inDoc("c-1")
		assert.isDefined(copy)
		assert.notStrictEqual(copy?.id, "t2")
		assert.strictEqual(made.docs.get("c-1")?.text, `[h2](/table/${copy?.id ?? ""})\n`)
	})
})
