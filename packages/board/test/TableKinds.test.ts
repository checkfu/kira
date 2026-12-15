import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import {
	CHECKED,
	choicesIn,
	DataRow,
	DataTable,
	linkedCell,
	linkedHref,
	TableField,
} from "../src/DataTables.ts"
import type { CellValue } from "../src/DataTables.ts"
import { isRefused } from "../src/Refused.ts"
import { cellFields, columnsInWords } from "../src/RowEvents.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The kinds a column came to have after the first: each kept and sent as text that says what it
// is, so a page or a board from before it reads the column's words and never fails on the table.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

/** A table as a page from before these kinds reads it. */
const BEFORE = Schema.Struct({
	fields: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			kind: Schema.Literals(["text", "number", "date", "choice", "status", "person", "link"]),
		}),
	),
})

const made = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.tables.create({ id: "t1", title: "Launch" }, ada(2), "k-t")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, ada(3), "k-n")
	board.tables.addField("t1", { id: "f_done", name: "Done", kind: "checkbox" }, ada(4), "k-d")
	board.tables.addRow({ id: "r1", table: "t1", cells: { f_name: "Post" } }, ada(5), "k-r")
	return { ...board, sql }
}

const why = (work: () => unknown): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.message : String(error)
	}
	return "taken"
}

describe("a checkbox column", () => {
	it("holds Yes when checked and nothing when not, and refuses anything else", () => {
		const { tables } = made()
		const set = (was: CellValue, now: CellValue, key: string) =>
			tables.setCells("r1", { f_done: was }, { f_done: now }, ada(6), key)
		assert.strictEqual(set(null, CHECKED, "k-1").cells["f_done"], "Yes")
		assert.strictEqual(set(CHECKED, null, "k-2").cells["f_done"], undefined)
		assert.strictEqual(
			why(() => set(null, "maybe", "k-3")),
			"Done is a checkbox: Yes when checked, nothing when not.",
		)
	})

	it("is read as text by a page from before it, and as itself by this one", () => {
		const { tables } = made()
		const table = tables.get("t1")
		assert.isDefined(table)
		assert.deepStrictEqual(
			table?.fields.map((field) => field.kind),
			["text", "checkbox"],
		)
		const sent = table === undefined ? null : Schema.encodeSync(DataTable)(table)
		assert.deepStrictEqual(
			Schema.decodeUnknownSync(BEFORE)(sent).fields.map((field) => field.kind),
			["text", "text"],
		)
		assert.deepStrictEqual(Schema.decodeUnknownSync(DataTable)(sent), table)
	})

	it("of a kind this code does not know yet is text too", () => {
		const field = { id: "f", name: "F", kind: "text", choices: [], retired: false, as: "stars" }
		assert.strictEqual(Schema.decodeUnknownSync(TableField)(field).kind, "text")
	})

	it("keeps its kind through a rename, and its check comes back with Undo", () => {
		const { tables, history, undo } = made()
		tables.editField("t1", "f_done", { name: "Shipped" }, ada(6), "k-e")
		assert.deepInclude(tables.get("t1")?.fields[1], { name: "Shipped", kind: "checkbox" })
		tables.setCells("r1", { f_done: null }, { f_done: CHECKED }, ada(7), "k-1")
		tables.setCells("r1", { f_done: CHECKED }, { f_done: null }, ada(8), "k-2")
		undo(history("row", "r1").at(-1)?.seq ?? 0, ada(9), "k-3")
		assert.strictEqual(tables.row("r1")?.cells["f_done"], CHECKED)
	})

	it("is asked about by an automation as Yes, or empty", () => {
		const { tables } = made()
		const fields = tables.get("t1")?.fields ?? []
		assert.deepInclude(columnsInWords(fields)[1], {
			holds: { _tag: "Choice", words: { Yes: "Yes" } },
			offered: true,
		})
		assert.deepStrictEqual(cellFields('{"f_done":"Yes"}', fields), {
			"cells.f_name": null,
			"cells.f_done": "Yes",
		})
	})
})

describe("a column of several choices", () => {
	const tagged = () => {
		const board = made()
		board.tables.addField(
			"t1",
			{ id: "f_tags", name: "Tags", kind: "multi", choices: [{ name: "Web" }, { name: "Phone" }] },
			ada(6),
			"k-tags",
		)
		return board
	}
	const set = (board: ReturnType<typeof tagged>, was: CellValue, now: CellValue, key: string) =>
		board.tables.setCells("r1", { f_tags: was }, { f_tags: now }, ada(7), key).cells["f_tags"]

	it("holds its choices a line each, and refuses one it does not offer or one twice", () => {
		const board = tagged()
		assert.strictEqual(set(board, null, "Phone\nWeb", "k-1"), "Phone\nWeb")
		assert.deepStrictEqual(choicesIn("Phone\nWeb"), ["Phone", "Web"])
		for (const [at, bad] of ["Desk", "Web\nWeb", "Web, Phone"].entries()) {
			assert.include(
				why(() => set(board, "Phone\nWeb", bad, `k-bad${at}`)),
				"Tags takes some of its choices",
			)
		}
	})

	it("keeps one the column no longer offers while the others change", () => {
		const board = tagged()
		set(board, null, "Web", "k-1")
		board.tables.editField("t1", "f_tags", { choices: [{ name: "Phone" }] }, ada(8), "k-2")
		assert.strictEqual(set(board, "Web", "Web\nPhone", "k-3"), "Web\nPhone")
	})
})

describe("a column of web addresses, emails or phone numbers", () => {
	it("holds only what opens as one, never a script", () => {
		const board = made()
		const takes = (kind: "url" | "email" | "phone", value: string) => {
			const id = `f_${kind}`
			if (board.tables.get("t1")?.fields.every((field) => field.id !== id) === true) {
				board.tables.addField("t1", { id, name: kind, kind }, ada(6), `k-${kind}`)
			}
			const was = board.tables.row("r1")?.cells[id] ?? null
			return why(() =>
				board.tables.setCells("r1", { [id]: was }, { [id]: value }, ada(7), `k-${kind}-${value}`),
			)
		}
		assert.strictEqual(takes("url", "https://example.com/a?b=1"), "taken")
		for (const bad of ["javascript:alert(1)", "example.com", "https://a b.com", "https://x"]) {
			assert.strictEqual(takes("url", bad), "url takes a web address, like https://example.com.")
		}
		assert.strictEqual(takes("email", "bea@example.com"), "taken")
		assert.strictEqual(takes("email", "bea"), "email takes an email address.")
		assert.strictEqual(takes("phone", "+1 (555) 010-0100"), "taken")
		assert.strictEqual(takes("phone", "call me"), "phone takes a phone number.")
	})

	it("reads words typed without https as a page, and nothing that is not one", () => {
		assert.strictEqual(linkedCell("url", " example.com/a "), "https://example.com/a")
		assert.isUndefined(linkedCell("url", "javascript:alert(1)"))
		assert.isUndefined(linkedCell("url", "later"))
		assert.strictEqual(linkedHref("phone", "+1 (555) 010-0100"), "tel:+15550100100")
	})
})

describe("a link column", () => {
	const linked = () => {
		const board = made()
		board.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, ada(6), "k-d1")
		board.issues.file({ id: "issue_a", title: "Fix the door" }, ada(7), "k-i1")
		board.tables.addField("t1", { id: "f_about", name: "About", kind: "link" }, ada(8), "k-l")
		return board
	}

	it("keeps an issue named by its key by its id, and answers its number and title as they are now", () => {
		const board = linked()
		const number = board.issues.get("issue_a")?.number ?? null
		board.tables.setCells(
			"r1",
			{},
			{ f_about: { type: "issue", id: `KIR-${number}` } },
			ada(9),
			"k-c",
		)
		const row = board.tables.row("r1")
		assert.deepStrictEqual(row?.cells["f_about"], { type: "issue", id: "issue_a" })
		assert.deepStrictEqual(row?.links, [
			{ type: "issue", id: "issue_a", title: "Fix the door", number },
		])
		assert.deepStrictEqual(
			board.tables.rows("t1", { take: 10 }).rows.map((each) => each.links),
			[row?.links],
		)
	})

	it("names a row by its first words, and a doc with what kind it is", () => {
		const board = linked()
		board.tables.addRow(
			{ id: "r2", table: "t1", cells: { f_about: { type: "row", id: "r1" } } },
			ada(9),
			"k-r2",
		)
		board.tables.setCells("r1", {}, { f_about: { type: "doc", id: "doc_a" } }, ada(10), "k-c")
		assert.deepStrictEqual(board.tables.row("r2")?.links, [
			{ type: "row", id: "r1", title: "Post", number: null },
		])
		assert.deepStrictEqual(board.tables.row("r1")?.links, [
			{ type: "doc", id: "doc_a", title: "Plan", number: null, kind: "doc" },
		])
	})

	it("refuses an issue that is not there", () => {
		const board = linked()
		const said = why(() =>
			board.tables.setCells("r1", {}, { f_about: { type: "issue", id: "KIR-999" } }, ada(9), "k"),
		)
		assert.notStrictEqual(said, "taken")
		assert.isUndefined(board.tables.row("r1")?.cells["f_about"])
	})

	it("is read with no names from a board from before they were answered", () => {
		const { links: _, ...before } = linked().tables.row("r1") ?? { links: [] }
		assert.deepStrictEqual(Schema.decodeUnknownSync(DataRow)(before).links, [])
	})
})
