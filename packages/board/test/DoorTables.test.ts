import { parseInline } from "../src/Blocks.ts"
import { Result, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ActLine, RowFilters, TableInFull, TableSummary } from "../src/DoorSchemas.ts"
import type { CellsGiven, RowsWanted } from "../src/DoorSchemas.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

/** A door on a new board with two people, one issue and Ada's agent. */
const door = (sql = memory()) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	let ids = 0
	let at = 1_800_000_000_000
	const call = (): DoorCall => {
		ids += 1
		at += 1
		const seed = ids
		return {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${seed}`,
		}
	}
	const made = makeDoor(board)
	const act = (command: Parameters<typeof made.act>[0]["command"], input: unknown, key?: string) =>
		made.act({ command, input, key }, call())
	const read = (table: string, wanted: RowsWanted = {}) => {
		const { table: found } = made.get({ table, ...wanted }, call())
		assert.isTrue(Schema.is(TableInFull)(found))
		return found ?? assert.fail("no table")
	}
	return {
		board,
		call,
		act,
		read,
		search: made.search,
		actMany: made.actMany,
		activity: made.activity,
	}
}
type Made = ReturnType<typeof door>

/** The refusal a call answered with: its tag and its words. */
const refusedBy = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result)
		? { tag: result.failure.refused, message: result.failure.reason }
		: assert.fail("it was not refused")
}

const COLUMNS = [
	{ name: "Name", kind: "text" },
	{ name: "Amount", kind: "number" },
	{ name: "Stage", kind: "status", choices: ["Lead", "Talks", "Won"] },
	{ name: "Owner", kind: "person" },
	{ name: "Signed", kind: "checkbox" },
]
const leads = ({ act }: Made) =>
	act("TableCreate", { title: "Leads", columns: COLUMNS }).table?.id ?? assert.fail("no table")
/** Ten rows: the amounts 0 to 4 twice over, every third one won. */
const TEN = Array.from({ length: 10 }, (_, at) => ({
	Name: `Deal ${at}`,
	Amount: at % 5,
	Stage: at % 3 === 0 ? "Won" : "Lead",
	Owner: at % 2 === 0 ? "me" : "Bea",
	Signed: at === 4,
}))
/** The tag a write was refused with. */
const tagOf = (work: () => void) => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.refused : "answered"
}
const namesOf = (table: ReturnType<Made["read"]>) => table.rows.map((row) => row.cells["Name"])

const withdraw = ({ board }: Made, table: string, column: string, name: string) => {
	const field =
		board.tables.get(table)?.fields.find((each) => each.name === column) ?? assert.fail("no column")
	const choices = field.choices.filter((choice) => choice.name !== name)
	board.tables.editField(table, field.id, { choices }, person(BEA, 1_800_000_001_000), "withdraw")
}

describe("a connected agent and tables", () => {
	it("replays a same-value row edit with the row id and leaves the next edit alone", () => {
		const made = door()
		const table = leads(made)
		const row =
			made.act("RowAdd", { table, rows: [{ Name: "Original" }] }).rows?.[0] ??
			assert.fail("missing row")
		const same = { row, set: { Name: "Original" } }
		assert.throws(() => made.act("RowSet", { row, set: { Missing: "refused" } }, "same"))
		made.act("RowSet", same, "same")
		made.act("RowSet", { row, set: { Name: "Later" } })
		const after = made.board.lastLine()
		assert.deepStrictEqual(made.act("RowSet", same, "same").rows, [row])
		assert.strictEqual(made.board.lastLine(), after)
		made.act("RowArchive", { row })
		made.act("RowArchive", { row }, "away")
		made.act("RowRestore", { row })
		assert.deepStrictEqual(made.act("RowArchive", { row }, "away").rows, [row])
		assert.strictEqual(made.read(table).total, 1)
	})

	it("keeps later changes to the first and a named view on retry after reopening", () => {
		const sql = memory()
		const made = door(sql)
		const table = leads(made)
		made.act("TableAddView", { table, name: "Open" })
		const same = { table, filter: [], hidden: [], group: null, layout: "grid", sort: [] }
		const commands = [
			{ command: "TableSetView", input: same, key: "grid" },
			{ command: "TableSetView", input: { ...same, view: "Open" }, key: "open" },
		] as const
		const before = made.board.lastLine()
		assert.throws(() => made.act("TableSetView", { table, hidden: ["Missing"] }, "grid"))
		for (const { command, input, key } of commands) {
			made.act(command, input, key)
		}
		assert.strictEqual(made.board.lastLine(), before)
		const change = {
			table,
			filter: [{ column: "Amount", op: "gt", value: 10 }],
			hidden: ["Owner"],
			sort: [{ column: "Name" }],
			group: "Stage",
			layout: "board",
		}
		const doorForBea = makeDoor(made.board)
		for (const input of [change, { ...change, view: "Open" }]) {
			doorForBea.act(
				{ command: "TableSetView", input },
				{
					...made.call(),
					actor: person(BEA, 1_800_000_001_000),
				},
			)
		}
		const changed = made.read(table).views
		assert.deepStrictEqual(
			changed.map((view) => view.layout),
			["board", "board"],
		)
		const after = made.board.lastLine()
		const reopened = makeDoor(makeBoard(sql))
		const retried = reopened.actMany({ commands }, made.call())
		assert.deepStrictEqual(made.read(table).views, changed)
		assert.strictEqual(made.board.lastLine(), after)
		assert.deepStrictEqual(
			retried.map((line) => "table" in line && line.table),
			[table, table],
		)
		assert.strictEqual(
			tagOf(() => made.act("TableSetView", { ...same, view: "Open" }, "grid")),
			"IdTaken",
		)
	})

	it("keeps later column names and choices when unchanged values are retried", () => {
		const made = door()
		const table = leads(made)
		const name = made.board.tables.get(table)?.fields[0]?.id ?? assert.fail("no column")
		const same = { table, column: name, name: "Name" }
		const choices = { table, column: "Stage", choices: ["Lead", "Talks", "Won"] }
		const before = made.board.lastLine()
		made.act("TableChangeColumn", same, "name")
		made.act("TableChangeColumn", choices, "choices")
		assert.strictEqual(made.board.lastLine(), before)
		made.act("TableChangeColumn", { ...same, name: "Company" })
		made.act("TableChangeColumn", { ...choices, choices: [...choices.choices, "Lost"] })
		const changed = made.read(table).columns
		const after = made.board.lastLine()
		made.act("TableChangeColumn", same, "name")
		made.act("TableChangeColumn", choices, "choices")
		assert.deepStrictEqual(made.read(table).columns, changed)
		assert.strictEqual(made.board.lastLine(), after)
		assert.strictEqual(
			tagOf(() => made.act("TableChangeColumn", { table, column: "Owner", name: "New" }, "name")),
			"IdTaken",
		)
	})

	it("answers with the first actual change when a compound view edit starts unchanged", () => {
		const made = door()
		const table = leads(made)
		made.act("TableAddView", { table, name: "Open" })
		const before = made.read(table).views
		const edit = { table, view: "Open", name: "Open", hidden: ["Owner"], layout: "board" }
		const { change } = made.act("TableSetView", edit, "move")
		assert.isNumber(change)
		made.act("Undo", { change })
		assert.deepStrictEqual(made.read(table).views, before)
		assert.strictEqual(made.act("TableSetView", edit, "move").change, change)
		assert.deepStrictEqual(made.read(table).views, before)
	})

	it("makes a table with five columns, adds ten rows, finds some, changes a cell and undoes it", () => {
		const made = door()
		const answered = made.act("TableCreate", { title: "Leads", columns: COLUMNS })
		assert.isTrue(Schema.is(TableSummary)(answered.table))
		assert.deepStrictEqual(
			answered.table?.columns.map(({ name, kind }) => ({ name, kind })),
			COLUMNS.map(({ name, kind }) => ({ name, kind })),
		)
		const table = answered.table?.id ?? ""
		const added = made.act("RowAdd", { table, rows: TEN })
		assert.strictEqual(added.rows?.length, 10)

		const found = made.read(table, {
			filter: [
				{ column: "stage", op: "is", value: "Won" },
				{ column: "Amount", op: "lt", value: 4 },
			],
			sort: [{ column: "Amount", direction: "desc" }],
		})
		assert.deepStrictEqual(namesOf(found), ["Deal 3", "Deal 6", "Deal 0"])
		assert.strictEqual(found.total, 3)
		assert.deepStrictEqual(found.rows[0]?.cells, {
			Name: "Deal 3",
			Amount: 3,
			Stage: "Won",
			Owner: BEA,
			Signed: false,
		})

		const row = found.rows[0]?.id ?? ""
		const set = made.act("RowSet", { row, set: { Stage: "Talks" }, was: { Stage: "Won" } })
		assert.strictEqual(set.done, "Set Stage of Deal 3 in Leads")
		assert.strictEqual(made.board.tables.row(row)?.archived, false)
		assert.strictEqual(made.read(table).rows[3]?.cells["Stage"], "Talks")
		made.act("Undo", { change: set.change })
		assert.strictEqual(made.read(table).rows[3]?.cells["Stage"], "Won")
		// every line of it is the agent's, for its person
		assert.isTrue(
			made.board.records
				.history("row", row)
				.every((line) => line.by === CLAUDE && line.for === ADA && line.kind === "agent"),
		)
	})

	it("takes back every row one RowAdd added with one undo, and puts them back with another", () => {
		const made = door()
		const table = leads(made)
		const first = made.act("RowAdd", { table, rows: [{ Name: "Kept" }] })
		const added = made.act("RowAdd", { table, rows: TEN })
		// any of its lines names it, as activity shows them
		const last = made.activity({ mine: true }, made.call()).lines.at(-1)
		assert.strictEqual(last?.on, "Leads")
		const undone = made.act("Undo", { change: last?.change })
		assert.include(undone.done, "on 10 rows")
		assert.deepStrictEqual(namesOf(made.read(table)), ["Kept"])
		assert.strictEqual(refusedBy(() => made.act("Undo", { change: added.change })).tag, "Changed")
		made.act("Undo", { change: undone.change })
		assert.strictEqual(made.read(table).total, 11)
		// a row added alone is its own undo
		made.act("Undo", { change: first.change })
		assert.strictEqual(made.read(table).total, 10)
	})

	// SEEN 2026-12-19 (KIR-1346): 1e400 reads as Infinity, which the number check took, and the cell
	// was emptied (a stored Infinity is null): the answer said it was set
	it("refuses a number too big to keep, and leaves the cell as it was", () => {
		const made = door()
		const table = leads(made)
		const added = made.act("RowAdd", { table, rows: TEN.slice(1, 2) })
		for (const big of [Infinity, -Infinity, Number.NaN]) {
			const refused = refusedBy(() =>
				made.act("RowSet", { row: added.rows?.[0], set: { Amount: big } }),
			)
			assert.strictEqual(refused.tag, "BadInput")
			assert.include(refused.message, "set.Amount")
		}
		assert.strictEqual(made.read(table).rows[0]?.cells["Amount"], 1)
		// and the board itself takes none, whoever asks
		const row = made.read(table).rows[0]?.id ?? ""
		const field =
			made.board.tables.get(table)?.fields.find((each) => each.name === "Amount")?.id ?? ""
		assert.strictEqual(
			tagOf(() =>
				made.board.tables.setCells(
					row,
					{ [field]: 1 },
					{ [field]: Infinity },
					person(ADA, 2),
					"k-inf",
				),
			),
			"BadInput",
		)
	})

	it("leaves a row someone changed since, and says so", () => {
		const made = door()
		const table = leads(made)
		const added = made.act("RowAdd", { table, rows: TEN.slice(0, 3) })
		made.act("RowSet", { row: added.rows?.[1], set: { Amount: 99 } })
		assert.include(
			made.act("Undo", { change: added.change }).done,
			"on 2 rows; 1 changed since was left",
		)
		assert.deepStrictEqual(namesOf(made.read(table)), ["Deal 1"])
	})

	it("takes back a row whose change was undone, and leaves one whose change was put back again", () => {
		const made = door()
		const table = leads(made)
		const added = made.act("RowAdd", { table, rows: TEN.slice(0, 2) })
		const sets = (added.rows ?? []).map((row) => made.act("RowSet", { row, set: { Amount: 99 } }))
		const undos = sets.map(({ change }) => made.act("Undo", { change }))
		made.act("Undo", { change: undos[1]?.change })
		assert.include(
			made.act("Undo", { change: added.change }).done,
			"on 1 row; 1 changed since was left",
		)
		assert.deepStrictEqual(namesOf(made.read(table)), ["Deal 1"])
	})

	it("runs once when its key is sent again, and answers with the same rows", () => {
		const made = door()
		const table = leads(made)
		const first = made.act("RowAdd", { table, rows: TEN }, "ten")
		const again = made.act("RowAdd", { table, rows: TEN }, "ten")
		assert.deepStrictEqual(again.rows, first.rows)
		assert.strictEqual(again.change, first.change)
		assert.strictEqual(made.read(table).total, 10)
	})

	it("adds none when one row doesn't fit, and names the row, the column and what it takes", () => {
		const made = door()
		const table = leads(made)
		const wrong = (cells: CellsGiven) =>
			refusedBy(() => made.act("RowAdd", { table, rows: [{ Name: "Fine" }, cells] })).message
		assert.include(wrong({ Amount: "12" }), "Row 2: Amount takes a number.")
		assert.include(
			wrong({ Stage: "Lost" }),
			"Row 2: Stage takes one of its choices: Lead, Talks, Won.",
		)
		assert.include(wrong({ Signed: "Yes" }), "Row 2: Signed takes true or false.")
		assert.include(wrong({ Owner: "Zed" }), "Row 2: Owner takes")
		assert.include(
			wrong({ Price: 1 }),
			'Row 2: Leads has no column "Price". Its columns: Name, Amount, Stage, Owner, Signed.',
		)
		assert.strictEqual(made.read(table).total, 0)
	})

	it("refuses a person's name that two people have", () => {
		const made = door()
		const table = leads(made)
		made.board.people.invite("bea2@example.com", person(ADA, 1))
		made.board.people.join("bea2@example.com", "Bea", person("bea2@example.com", 1))
		assert.strictEqual(
			refusedBy(() => made.act("RowAdd", { table, rows: [{ Owner: "Bea" }] })).tag,
			"Ambiguous",
		)
	})

	it("reads each kind of cell back as it would be written", () => {
		const made = door()
		const issue = made.act("IssueFile", { title: "Call them" }).issue?.key ?? ""
		const table =
			made.act("TableCreate", {
				title: "Kinds",
				columns: [
					{ name: "Name", kind: "text" },
					{ name: "Day", kind: "date" },
					{ name: "Tags", kind: "multi", choices: ["Red", "Blue"] },
					{ name: "Site", kind: "url" },
					{ name: "Issue", kind: "link" },
				],
			}).table?.id ?? ""
		const cells = { Name: "One", Day: "2026-12-31", Tags: ["Blue", "Red"], Site: "example.com" }
		const row = made.act("RowAdd", { table, rows: [{ ...cells, Issue: issue }] }).rows?.[0]
		const shown = made.read(table).rows[0]?.cells ?? {}
		assert.deepStrictEqual(shown, {
			...cells,
			Site: "https://example.com",
			Issue: { type: "issue", id: issue, title: "Call them" },
		})
		// what was read is what `was` takes
		made.act("RowSet", {
			row,
			set: { Issue: null, Tags: ["Red"] },
			was: { Issue: shown["Issue"], Tags: shown["Tags"] },
		})
		assert.deepStrictEqual(made.read(table).rows[0]?.cells["Tags"], ["Red"])
		assert.strictEqual(
			refusedBy(() => made.act("RowSet", { row, set: { Tags: [] }, was: { Tags: ["Blue"] } })).tag,
			"Changed",
		)
	})

	it("keeps a withdrawn tag only while the row still holds it", () => {
		const made = door()
		const table = leads(made)
		made.act("TableAddColumn", {
			table,
			name: "Tags",
			kind: "multi",
			choices: ["Red", "Blue", "Gold"],
		})
		const rows = [
			{ Name: "One", Tags: ["Red", "Blue"] },
			{ Name: "Two", Tags: ["Blue"] },
		]
		const [row, other] = made.act("RowAdd", { table, rows }).rows ?? []
		withdraw(made, table, "Tags", "Red")
		const tags = () => made.read(table).rows[0]?.cells["Tags"]
		const was = { Tags: tags() }
		const set = { Tags: ["Red", "Blue", "Gold"] }
		made.act("RowSet", { row, was, set })
		assert.deepStrictEqual(tags(), set.Tags)
		const after = made.board.lastLine()
		made.act("RowSet", { row, was: set, set })
		const stale = { row, was, set: { Name: "Stale", Tags: ["Red", "Gold"] } }
		assert.strictEqual(
			tagOf(() => made.act("RowSet", stale)),
			"Changed",
		)
		assert.strictEqual(
			tagOf(() => made.act("RowSet", { row: other, set })),
			"BadInput",
		)
		const batch = refusedBy(() => made.act("RowAdd", { table, rows: [...rows].reverse() }))
		assert.include(batch.message, "Row 2: Tags")
		for (const Tags of [["Red", "Unknown"], ["Red\nBlue"], [""]]) {
			assert.strictEqual(
				tagOf(() => made.act("RowSet", { row, set: { Tags } })),
				"BadInput",
			)
		}
		assert.strictEqual(made.board.lastLine(), after)
		assert.deepStrictEqual(namesOf(made.read(table)), ["One", "Two"])
		made.act("RowSet", { row, was: set, set: { Tags: ["Blue"] } })
		assert.strictEqual(
			tagOf(() => made.act("RowSet", { row, set })),
			"BadInput",
		)
		assert.deepStrictEqual(tags(), ["Blue"])
	})

	it("keeps insertion order for a pasted batch, including filtered pages and archived boundaries", () => {
		const made = door()
		const table = leads(made)
		const names = Array.from({ length: 12 }, (_, index) => `Row ${index}`)
		const rows = made.act("RowAdd", { table, rows: names.map((Name) => ({ Name })) }).rows
		assert.deepStrictEqual(namesOf(made.read(table)), names)
		for (const options of [
			{ limit: 1 },
			{ limit: 3, filter: [{ column: "Name", op: "isNotEmpty" as const }] },
		]) {
			let after: string | undefined
			const seen: Array<unknown> = []
			do {
				const page = made.read(table, { ...options, after })
				assert.strictEqual(page.total, names.length)
				seen.push(...namesOf(page))
				after = page.cursor ?? undefined
			} while (after !== undefined)
			assert.deepStrictEqual(seen, names)
		}
		const after = made.read(table, { limit: 3 }).cursor ?? assert.fail("missing cursor")
		made.act("RowArchive", { row: rows?.[2] })
		const page = made.read(table, { limit: 3, after })
		assert.strictEqual(page.total, 11)
		assert.deepStrictEqual(namesOf(page), names.slice(3, 6))
		assert.strictEqual(
			refusedBy(() => made.read(table, { after, filter: [{ column: "Name", op: "isNotEmpty" }] }))
				.tag,
			"BadInput",
		)
		const other =
			made.act("TableCreate", { title: "Other", columns: COLUMNS }).table?.id ??
			assert.fail("missing table")
		assert.strictEqual(refusedBy(() => made.read(other, { after })).tag, "BadInput")
		assert.strictEqual(
			refusedBy(() => made.read(table, { after: '{"at":1,"id":"old","by":[],"cells":[]}' })).tag,
			"BadInput",
		)
	})
	it("materializes only one extra row to detect another unfiltered page", () => {
		const sql = memory()
		let fetched = 0
		const made = door({
			...sql,
			all: (query, ...binds) => {
				const rows = sql.all(query, ...binds)
				fetched += rows.filter(
					(row) => typeof row === "object" && row !== null && "cells" in row,
				).length
				return rows
			},
		})
		const table = leads(made)
		made.act("RowAdd", {
			table,
			rows: Array.from({ length: 100 }, (_, at) => ({ Name: String(at) })),
		})
		fetched = 0
		const first = made.read(table, { limit: 1 })
		assert.strictEqual(first.total, 100)
		assert.strictEqual(fetched, 2)
		fetched = 0
		assert.strictEqual(made.read(table, { limit: 1, after: first.cursor ?? "" }).total, 100)
		assert.strictEqual(fetched, 2)
	})
	it("keeps a linked project's original place when it is renamed between sorted pages", () => {
		const made = door()
		const table =
			made.act("TableCreate", {
				title: "Launches",
				columns: [
					{ name: "Name", kind: "text" },
					{ name: "Project", kind: "link" },
				],
			}).table?.id ?? assert.fail("missing table")
		const rows = ["Alpha", "Bravo", "Charlie"].map((Name, at) => {
			const id = `p${at}`
			made.board.projects.create({ id, title: Name }, person(ADA, 10 + at), id)
			return { Name, Project: { type: "project", id } }
		})
		made.act("RowAdd", { table, rows: [...rows, { Name: "Empty" }] })
		const sort = [{ column: "Project" }, { column: "Name" }]
		const first = made.read(table, { limit: 1, sort })
		assert.deepStrictEqual(namesOf(first), ["Alpha"])
		made.board.projects.edit("p0", "title", "Alpha", "Zulu", person(ADA, 20), "rename")
		const next = made.read(table, { sort, after: first.cursor ?? "" })
		assert.strictEqual(next.total, 4)
		assert.deepStrictEqual(namesOf(next), ["Bravo", "Charlie", "Alpha", "Empty"])
	})
	it("preserves the original person name when descending and keeps empty cells last", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", {
			table,
			rows: [{ Name: "First", Owner: "Bea" }, { Name: "Second", Owner: "Ada" }, { Name: "Empty" }],
		})
		const sort = [{ column: "Owner", direction: "desc" as const }]
		const first = made.read(table, { limit: 1, sort })
		assert.deepStrictEqual(namesOf(first), ["First"])
		made.board.people.rename(BEA, "Aaron", person(BEA, 30))
		const next = made.read(table, { sort, after: first.cursor ?? "" })
		assert.deepStrictEqual(namesOf(next), ["Second", "First", "Empty"])
	})
	it.each(["choice", "status", "multi"])(
		"requires a restart when a %s column's sort positions change",
		(kind) => {
			const made = door()
			const table =
				made.act("TableCreate", {
					title: "Leads",
					columns: [
						{ name: "Name", kind: "text" },
						{ name: "Amount", kind: "number" },
						{ name: "Stage", kind, choices: ["Unused", "Lead", "Talks", "Won"] },
					],
				}).table?.id ?? assert.fail("missing table")
			const row = (Name: string, stage: string) => ({
				Name,
				Amount: 1,
				Stage: kind === "multi" ? [stage] : stage,
			})
			made.act("RowAdd", {
				table,
				rows: [row("Charlie", "Won"), row("Bravo", "Talks"), row("Alpha", "Lead")],
			})
			const sort = [{ column: "Amount" }, { column: "Stage" }]
			const first = made.read(table, { sort, limit: 1 })
			assert.deepStrictEqual(namesOf(first), ["Alpha"])
			const byName = [{ column: "Name" }]
			const other = made.read(table, { sort: byName, limit: 1 })
			made.act("TableChangeColumn", { table, column: "Stage", without: ["Unused"] })
			assert.strictEqual(
				refusedBy(() => made.read(table, { sort, after: first.cursor ?? "" })).tag,
				"BadInput",
			)
			assert.deepStrictEqual(namesOf(made.read(table, { sort })), ["Alpha", "Bravo", "Charlie"])
			assert.deepStrictEqual(
				namesOf(made.read(table, { sort: byName, after: other.cursor ?? "" })),
				["Bravo", "Charlie"],
			)

			const next = made.read(table, { sort, limit: 1 })
			made.act("TableChangeColumn", { table, column: "Stage", choices: ["Won", "Talks", "Lead"] })
			assert.include(
				refusedBy(() => made.read(table, { sort, after: next.cursor ?? "" })).message,
				"restart",
			)
			assert.deepStrictEqual(namesOf(made.read(table, { sort })), ["Charlie", "Bravo", "Alpha"])
		},
	)
	it("rejects invalid sort positions and can continue after an archived boundary", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const sort = [{ column: "Amount" }]
		const first = made.read(table, { limit: 1, sort })
		const after = first.cursor ?? assert.fail("missing cursor")
		for (const values of [[], [0, 1], ["not a number"]]) {
			const bad = JSON.stringify({ ...JSON.parse(after), values })
			assert.strictEqual(refusedBy(() => made.read(table, { sort, after: bad })).tag, "BadInput")
		}
		made.act("RowArchive", { row: first.rows[0]?.id })
		assert.deepStrictEqual(namesOf(made.read(table, { sort, limit: 2, after })), [
			"Deal 5",
			"Deal 1",
		])
	})
	it("pages rows alike in what they are sorted by, skipping none and repeating none", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const sort = [{ column: "Amount" }]
		const seen: Array<unknown> = []
		let after: string | undefined
		do {
			const page = made.read(table, { sort, limit: 3, ...(after === undefined ? {} : { after }) })
			assert.strictEqual(page.total, seen.length === 0 ? 10 : page.total)
			seen.push(...namesOf(page))
			after = page.cursor ?? undefined
			// the last row it held moves to the end meanwhile: the next page still starts after its place
			if (seen.length === 3) {
				made.act("RowSet", { row: page.rows[2]?.id, set: { Amount: null } })
			}
		} while (after !== undefined)
		const sorted = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9].map((at) => `Deal ${at}`)
		assert.deepStrictEqual(seen, [...sorted, "Deal 1"])
		const { cursor } = made.read(table, { sort, limit: 3 })
		assert.strictEqual(refusedBy(() => made.read(table, { after: cursor ?? "" })).tag, "BadInput")
	})

	it.each(["choice", "status", "multi"])(
		"reads and exports a saved %s filter after its choice leaves the column",
		(kind) => {
			const made = door()
			const table =
				made.act("TableCreate", {
					title: "Leads",
					columns: [
						{ name: "Name", kind: "text" },
						{ name: "Stage", kind, choices: ["Lead", "Talks", "Won"] },
					],
				}).table?.id ?? assert.fail("no table")
			const stage = (name: string) => (kind === "multi" ? [name] : name)
			made.act("RowAdd", {
				table,
				rows: [
					{ Name: "One", Stage: stage("Talks") },
					{ Name: "Two", Stage: stage("Lead") },
				],
			})
			const op = kind === "multi" ? "hasAny" : "is"
			const filter = [{ column: "Stage", op, value: ["Talks"] }] as const
			made.act("TableAddView", { table, name: "Open", filter })
			withdraw(made, table, "Stage", "Talks")
			const saved = made.read(table).views.find((view) => view.name === "Open")?.filter
			assert.deepStrictEqual(saved, filter)
			const replay = Schema.decodeUnknownSync(RowFilters)(saved)
			const found = made.read(table, { filter: replay })
			assert.deepStrictEqual(namesOf(found), ["One"])
			assert.deepStrictEqual(found.rows[0]?.cells["Stage"], stage("Talks"))
			const csv = made.read(table, { filter: replay, format: "csv" }).csv
			assert.strictEqual(csv?.text, "\uFEFFName,Stage\r\nOne,Talks\r\n")
			const mixed = [{ column: "Stage", op, value: ["Talks", "Invented"] }] as const
			assert.strictEqual(
				tagOf(() => made.read(table, { filter: mixed })),
				"BadInput",
			)
		},
	)

	it("keeps a saved exclusion even when no row holds its choice", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const filter = [{ column: "Stage", op: "isNot", value: ["Talks"] }] as const
		made.act("TableSetView", { table, filter })
		made.act("TableChangeColumn", { table, column: "Stage", without: ["Talks"] })
		assert.strictEqual(made.read(table, { filter }).total, TEN.length)
		const other = [{ column: "Stage", op: "is", value: ["Talks"] }] as const
		assert.strictEqual(
			tagOf(() => made.read(table, { filter: other })),
			"BadInput",
		)
		made.act("TableAddColumn", { table, name: "Next", kind: "status" })
		const next = [{ ...filter[0], column: "Next" }]
		assert.strictEqual(
			tagOf(() => made.read(table, { filter: next })),
			"BadInput",
		)
	})

	it("asks each kind what its column can be asked, and says which when it can't", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const ask = (filter: NonNullable<RowsWanted["filter"]>[number]) =>
			made.read(table, { filter: [filter] }).total
		assert.strictEqual(ask({ column: "Owner", op: "is", value: "me" }), 5)
		assert.strictEqual(ask({ column: "Signed", op: "isNotEmpty" }), 1)
		assert.strictEqual(ask({ column: "Name", op: "contains", value: "DEAL 9" }), 1)
		assert.include(
			refusedBy(() => ask({ column: "Amount", op: "contains", value: "1" })).message,
			"Amount is asked one of: is, isNot, gt, gte, lt, lte, isEmpty, isNotEmpty.",
		)
		assert.include(
			refusedBy(() => ask({ column: "Stage", op: "is", value: "Lost" })).message,
			"Stage is takes one or a list of its choices: Lead, Talks, Won.",
		)
	})

	it("puts a table away and back, leaving it out of a search while it is away", () => {
		const made = door()
		const table = leads(made)
		const found = () => made.search({ text: "lead" }, made.call()).tables.map(({ id }) => id)
		assert.deepStrictEqual(found(), [table])
		const away = made.act("TableArchive", { table })
		assert.strictEqual(away.table?.id, table)
		assert.include(away.done, "Archived")
		assert.isTrue(made.board.tables.get(table)?.archived)
		assert.deepStrictEqual(found(), [])
		const back = made.act("TableRestore", { table })
		assert.include(back.done, "Restored")
		assert.isFalse(made.board.tables.get(table)?.archived)
		assert.deepStrictEqual(found(), [table])
	})

	it("says so, and changes nothing, when a table is archived twice or restored twice", () => {
		const made = door()
		const table = leads(made)
		// restoring one that was never archived
		assert.include(made.act("TableRestore", { table }).done, "not archived")
		made.act("TableArchive", { table })
		const history = () => made.activity({ mine: true }, made.call()).lines
		const before = JSON.stringify(history())
		const again = made.act("TableArchive", { table })
		assert.include(again.done, "already archived")
		assert.strictEqual(again.table?.id, table)
		assert.strictEqual(JSON.stringify(history()), before)
		assert.isTrue(made.board.tables.get(table)?.archived)
		made.act("TableRestore", { table })
		assert.include(made.act("TableRestore", { table }).done, "not archived")
		assert.isFalse(made.board.tables.get(table)?.archived)
	})

	it("adds a column, puts a row away and back, and finds the table by its name", () => {
		const made = door()
		const table = leads(made)
		made.act("TableAddColumn", { table, name: "Next call", kind: "date" })
		const row = made.act("RowAdd", { table, rows: [{ "Next call": "2026-12-31" }] }).rows?.[0]
		made.act("RowArchive", { row })
		assert.strictEqual(made.read(table).total, 0)
		made.act("RowRestore", { row })
		assert.strictEqual(made.read(table).total, 1)
		assert.deepStrictEqual(
			made.search({ text: "lead" }, made.call()).tables.map(({ id, rows }) => ({ id, rows })),
			[{ id: table, rows: 1 }],
		)
		const [line] = made.actMany(
			{ commands: [{ command: "RowAdd", input: { table, rows: [{}, {}] } }] },
			made.call(),
		)
		assert.isTrue(Schema.is(ActLine)(line))
		assert.strictEqual(line !== undefined && "rows" in line ? line.rows?.length : 0, 2)
	})
})

// KIR-1059: the door's search finds what the page's search finds, rows and automations among them
describe("a table read as a sheet", () => {
	it("requires a new CSV header after a column is added, renamed, retired or replaced", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const first = () =>
			made.read(table, { format: "csv", limit: 1 }).cursor ?? assert.fail("one page")
		const stale = (after: string) =>
			assert.include(refusedBy(() => made.read(table, { format: "csv", after })).message, "restart")
		const original = first()
		made.act("TableAddColumn", { table, name: "Margin", kind: "number" })
		stale(original)
		const added = first()
		made.act("TableChangeColumn", { table, column: "Margin", name: "Profit" })
		stale(added)
		const renamed = first()
		made.act("TableRemoveColumn", { table, column: "Profit" })
		stale(renamed)
		made.act("TableAddColumn", { table, name: "Profit", kind: "number" })
		stale(renamed)
	})

	it("keeps CSV pages separate from row pages while allowing unrelated edits", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: TEN })
		const sort = [{ column: "Name" }]
		const first = made.read(table, { format: "csv", sort, limit: 2 })
		const csv = first.cursor ?? assert.fail("one sheet page")
		const rows = made.read(table, { sort, limit: 2 }).cursor ?? assert.fail("one row page")
		assert.strictEqual(refusedBy(() => made.read(table, { sort, after: csv })).tag, "BadInput")
		assert.strictEqual(
			refusedBy(() => made.read(table, { format: "csv", sort, after: rows })).tag,
			"BadInput",
		)

		made.act("TableSetView", { table, hidden: ["Signed"], columns: ["Owner", "Stage"] })
		made.act("TableChangeColumn", {
			table,
			column: "Stage",
			choices: ["Lead", "Talks", "Won", "Lost"],
		})
		const rest = made.read(table, { format: "csv", sort, after: csv })
		assert.strictEqual(
			`${first.csv?.text}${rest.csv?.text}`,
			made.read(table, { format: "csv", sort }).csv?.text,
		)
		made.act("TableAddColumn", { table, name: "Margin", kind: "number" })
		assert.deepStrictEqual(
			namesOf(made.read(table, { sort, after: rows })),
			TEN.slice(2).map((row) => row.Name),
		)
	})

	it("distinguishes a tag with a comma from a pair of tags in CSV", () => {
		const made = door()
		const table =
			made.act("TableCreate", {
				title: "Teams",
				columns: [
					{ name: "Name", kind: "text" },
					{ name: "Tags", kind: "multi", choices: ["North, East", "North", "East"] },
				],
			}).table?.id ?? assert.fail("no table")
		made.act("RowAdd", {
			table,
			rows: [
				{ Name: "Single", Tags: ["North, East"] },
				{ Name: "Pair", Tags: ["North", "East"] },
			],
		})
		assert.strictEqual(
			made.read(table, { format: "csv" }).csv?.text,
			'\uFEFFName,Tags\r\nSingle,"[""North, East""]"\r\nPair,"North, East"\r\n',
		)
	})

	it("answers the rows asked for as CSV, whose pages put together are one file", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: [...TEN, { Name: "=1+1, please" }] })
		const asked = { format: "csv", sort: [{ column: "Name" }], limit: 6 } as const
		const first = made.read(table, asked)
		assert.deepStrictEqual(first.rows, [])
		const last = made.read(table, { ...asked, after: first.cursor ?? assert.fail("one page") })
		assert.isNull(last.cursor)
		const file = `${first.csv?.text}${last.csv?.text}`
		assert.strictEqual(
			file,
			`\uFEFF${[
				"Name,Amount,Stage,Owner,Signed",
				'"\'=1+1, please",,,,false',
				...TEN.map(
					(row) =>
						`${row.Name},${row.Amount},${row.Stage},${row.Owner === "me" ? "Ada" : "Bea"},${row.Signed}`,
				),
			].join("\r\n")}\r\n`,
		)
		const won = made.read(table, {
			format: "csv",
			filter: [{ column: "Stage", op: "is", value: "Won" }],
		})
		assert.notInclude(won.csv?.text, "Lead")
		assert.strictEqual(won.csv?.text.trim().split("\r\n").length, 5)
	})

	it("says when a row in it was written from outside, and marks the agent that read it", () => {
		const made = door()
		const table = leads(made)
		const { actor } = made.call()
		const rowBy = (id: string, given: { readonly outside?: true }) =>
			made.board.tables.addRow({ id, table, cells: {} }, { ...actor, ...given }, `k-${id}`)
		rowBy("row_ours", {})
		assert.isUndefined(made.read(table, { format: "csv" }).csv?.outside)
		assert.isUndefined(made.board.bots.marked(CLAUDE, made.call().actor.at))
		rowBy("row_theirs", { outside: true })
		assert.isTrue(made.read(table, { format: "csv" }).csv?.outside)
		assert.strictEqual(made.board.bots.marked(CLAUDE, made.call().actor.at), "Leads")
	})

	it("is only for a table", () => {
		const made = door()
		assert.strictEqual(refusedBy(() => made.read("", { format: "csv" })).tag, "NotFound")
		assert.strictEqual(
			refusedBy(() => makeDoor(made.board).get({ mentions: true, format: "csv" }, made.call())).tag,
			"BadInput",
		)
	})
})

describe("issues found as a sheet", () => {
	it("requires a new header if the Cycle column appears or disappears between pages", () => {
		const { act, board, search, call } = door()
		act("IssueFile", { title: "First", due: "2027-01-12", estimate: 3 })
		act("IssueFile", { title: "Second" })
		const page = (after?: string) => search({ format: "csv", limit: 1, after }, call())
		const stale = (after: string) => assert.include(refusedBy(() => page(after)).message, "restart")
		const original = page()
		assert.notInclude(original.csv?.text ?? "", ",Cycle,")
		const bea = person(BEA, 1_800_000_000_010)
		board.cycles.create({ id: "c", name: "One", start: 20_270_101, end: 20_270_107 }, bea, "cycle")
		stale(original.cursor ?? assert.fail("one page"))
		const first = page()
		assert.include(first.csv?.text ?? "", ",Cycle,")
		const next = first.cursor ?? assert.fail("one page")
		board.cycles.edit("c", "name", "One", "Launch", bea, "rename")
		assert.strictEqual(
			`${first.csv?.text}${page(next).csv?.text}`,
			search({ format: "csv" }, call()).csv?.text,
		)
		board.cycles.edit("c", "archived", false, true, bea, "archive")
		stale(next)
	})

	it("keeps issue CSV cursors separate from ordinary and legacy issue cursors", () => {
		const { act, search, call } = door()
		act("IssueFile", { title: "First" })
		act("IssueFile", { title: "Second" })
		const rows = search({ limit: 1 }, call()).cursor ?? assert.fail("one issue page")
		const csv = search({ format: "csv", limit: 1 }, call()).cursor ?? assert.fail("one sheet page")
		for (const after of [rows, "0:0:2"]) {
			assert.strictEqual(search({ after }, call()).issues[0]?.title, "First")
			assert.include(refusedBy(() => search({ format: "csv", after }, call())).message, "restart")
		}
		assert.strictEqual(refusedBy(() => search({ after: csv }, call())).tag, "BadInput")
		assert.strictEqual(
			refusedBy(() => search({ format: "csv", after: `${csv}?` }, call())).tag,
			"BadInput",
		)
	})

	it("answers the issues alone, a page at a time, by name, and only those asked for", () => {
		const made = door()
		for (let n = 0; n < 5; n += 1) {
			made.act("IssueFile", {
				title: `Fix ${n}`,
				status: n === 4 ? "done" : "todo",
				assignee: "Bea",
			})
		}
		const first = made.search({ text: "Fix", status: "open", format: "csv", limit: 3 }, made.call())
		assert.deepStrictEqual(first.issues, [])
		const last = made.search(
			{
				text: "Fix",
				status: "open",
				format: "csv",
				limit: 3,
				after: first.cursor ?? assert.fail("one page"),
			},
			made.call(),
		)
		assert.isNull(last.cursor)
		const lines = `${first.csv?.text}${last.csv?.text}`.trim().split("\r\n")
		assert.lengthOf(lines, 5)
		assert.match(lines[0] ?? "", /Key,Title,Status,Priority,Assignee/u)
		assert.isTrue(lines.slice(1).every((line) => /^KIR-\d+,Fix [0-3],Todo,.*,Bea,/u.test(line)))
		// words alone find everything else too; a sheet is of issues
		leads(made)
		assert.deepStrictEqual(made.search({ text: "Leads", format: "csv" }, made.call()).tables, [])
	})

	it("says when an issue in it was written from outside, and marks the agent that read it", () => {
		const made = door()
		const { actor } = made.call()
		made.board.issues.file({ id: "theirs", title: "Theirs" }, { ...actor, outside: true }, "k-1")
		assert.isUndefined(made.board.bots.marked(CLAUDE, made.call().actor.at))
		assert.isTrue(made.search({ format: "csv" }, made.call()).csv?.outside)
		assert.isDefined(made.board.bots.marked(CLAUDE, made.call().actor.at))
	})
})

describe("archive filters before search limits", () => {
	it("finds a live comment behind fifty newer comments in an archived folder", () => {
		const { board, search, call } = door()
		board.issues.file({ id: "open", title: "Ready" }, person(ADA, 2), "issue")
		board.messages.post(
			{ id: "m", homeType: "issue", home: "open", body: "Acme" },
			person(BEA, 3),
			"post",
		)
		board.docs.create({ id: "folder", title: "Folder" }, person(ADA, 4), "folder")
		board.docs.create({ id: "doc", title: "Plan", home: "doc:folder" }, person(ADA, 5), "doc")
		for (let n = 0; n < 50; n += 1) {
			const id = `comment${n}`
			board.messages.post(
				{ id, homeType: "doc", home: "doc", body: "Acme" },
				person(BEA, 6 + n),
				id,
			)
		}
		board.docs.edit("folder", "archived", false, true, person(ADA, 60), "away")
		for (const reader of [call(), { ...call(), actor: person(BEA, 61, "mcp") }]) {
			assert.deepStrictEqual(
				search({ text: "Acme" }, reader).messages.map((hit) => hit.id),
				["m"],
			)
		}
		assert.isTrue(board.search("Acme", 1, ADA).messages[0]?.homeArchived)
		board.docs.edit("folder", "archived", true, false, person(ADA, 62), "back")
		assert.lengthOf(search({ text: "Acme" }, call()).messages, 50)
	})

	it("finds an active row behind an archived table that fills the candidate list", () => {
		const { board, search, call } = door()
		const fields = [{ id: "name", name: "Name", kind: "text" }] as const
		for (const id of ["active", "old"]) {
			board.tables.create({ id, title: id }, person(ADA, 2), id, fields)
		}
		board.tables.addRow(
			{ id: "current", table: "active", cells: { name: "Acme London" } },
			person(ADA, 3),
			"current",
		)
		board.tables.addRows(
			"old",
			Array.from({ length: 200 }, (_, n) => ({ id: `r${n}`, cells: { name: `Acme ${n}` } })),
			person(BEA, 4),
			"older",
		)
		board.tables.edit("old", "archived", false, true, person(BEA, 5), "archive")
		assert.deepStrictEqual(
			search({ text: "Acme" }, call()).rows.map((hit) => hit.id),
			["current"],
		)
		assert.lengthOf(search({ text: "Acme", archived: true }, call()).rows, 20)
	})

	it("keeps active rows and automations when twenty archived names match exactly", () => {
		const { board, search, call } = door()
		board.tables.create({ id: "t", title: "Contacts" }, person(ADA, 2), "table", [
			{ id: "name", name: "Name", kind: "text" },
		])
		for (let n = 0; n <= 20; n += 1) {
			const actor = person(BEA, n + 3)
			const title = n === 0 ? "Acme London" : "Acme"
			board.tables.addRow({ id: `r${n}`, table: "t", cells: { name: title } }, actor, `row${n}`)
			board.automations.create({ id: `a${n}`, title }, actor, `make${n}`)
			if (n > 0) {
				board.tables.editRow(`r${n}`, "archived", false, true, actor, `hide${n}`)
				board.automations.edit(`a${n}`, "archived", false, true, actor, `stop${n}`)
			}
		}
		const live = search({ text: "Acme" }, call())
		assert.deepStrictEqual(
			live.rows.map((hit) => hit.id),
			["r0"],
		)
		assert.deepStrictEqual(
			live.automations.map((hit) => hit.id),
			["a0"],
		)
		const all = search({ text: "Acme", archived: true }, call())
		assert.lengthOf(all.rows, 20)
		assert.lengthOf(all.automations, 20)
		const app = board.search("Acme", 1, BEA)
		assert.isTrue(app.rows[0]?.archived)
		assert.isTrue(app.automations[0]?.archived)
	})
})

describe("the door's search and a table's rows", () => {
	it("finds a row by its words with its table, and an automation by its name", () => {
		const made = door()
		const table = leads(made)
		made.act("RowAdd", { table, rows: [{ Name: "Acme deal" }] })
		made.board.automations.create({ id: "a1", title: "Tell a channel" }, person(ADA, 5), "a1")
		const found = made.search({ text: "acme" }, made.call())
		assert.deepStrictEqual(
			found.rows.map((row) => [row.title, row.table, row.tableTitle]),
			[["Acme deal", table, "Leads"]],
		)
		assert.include(found.rows[0]?.url ?? "", "/row/")
		const named = made.search({ text: "tell a channel" }, made.call())
		assert.deepStrictEqual(
			named.automations.map((automation) => [automation.id, automation.title, automation.url]),
			[["a1", "Tell a channel", "https://app.example/automation/a1"]],
		)
	})
})

// KIR-1074: a table made in a doc kept "Untitled table" in the doc's text after it was renamed
describe("a table a doc links", () => {
	it("preserves bracketed prose around table links on a read and write back", () => {
		const made = door()
		const table = leads(made)
		const link = `[Leads](/table/${table})`
		const lines = [
			`Decision [approved 2027 launch with ${link} as our source].`,
			`Keep \\[ as a literal before ${link}.`,
			`[Compare ${link} and ${link} before publishing].`,
		]
		const markdown = lines.join("\n\n") + "\n"
		const doc = made.act("DocCreate", { title: "Plan", markdown }).doc?.id ?? assert.fail("no doc")
		const read = makeDoor(made.board).get({ doc }, made.call()).doc ?? assert.fail("no read")
		const whole = lines.map((line) => line.replaceAll("](/", "](https://app.example/"))
		assert.strictEqual(read.markdown, whole.join("\n\n") + "\n")
		assert.deepStrictEqual(
			read.blocks.map((block) => block.markdown),
			whole,
		)
		const before = made.board.records.lastLine()
		made.act("DocWrite", { doc, base: read.base, markdown: read.markdown })
		assert.strictEqual(made.board.records.lastLine(), before)
		assert.strictEqual(made.board.docs.get(doc)?.text, markdown)
	})

	it("renames only the label, including nested and escaped brackets", () => {
		const made = door()
		const table = leads(made)
		const path = `/table/${table}?view=active#row`
		const markdown = `[Plan [Leads [US]](${path}) and [Leads \\[UK\\]](${path}) today].`
		const doc = made.act("DocCreate", { title: "Plan", markdown }).doc?.id ?? assert.fail("no doc")
		made.board.tables.edit(table, "title", "Leads", "Sales [2027]", person(ADA, 9), "rename")
		const read = makeDoor(made.board).get({ doc }, made.call()).doc
		const link = `[Sales \\[2027\\]](https://app.example${path})`
		assert.strictEqual(read?.markdown, `[Plan ${link} and ${link} today].`)
	})

	it("is named in the doc as it is called now, not as it was made", () => {
		const made = door()
		const table =
			made.act("TableCreate", { title: "Untitled table" }).table?.id ?? assert.fail("no table")
		const doc =
			made.act("DocCreate", {
				title: "Spec",
				markdown: `Leads below\n\n[Untitled table](/table/${table})`,
			}).doc?.id ?? assert.fail("no doc")
		made.board.tables.edit(table, "title", "Untitled table", "Leads", person(ADA, 9), "t1")
		const got = makeDoor(made.board).get({ doc }, made.call()).doc
		assert.include(got?.markdown, `[Leads](https://app.example/table/${table})`)
		assert.notInclude(got?.markdown, "Untitled table")
		assert.isTrue(got?.blocks.some((block) => block.markdown.startsWith("[Leads](")))
	})
	it("gives a pasteable link for table titles with Markdown punctuation", () => {
		const made = door()
		const doc = made.act("DocCreate", { title: "Report" }).doc ?? assert.fail("no doc")
		const title = "Q1 ] **actuals** [USD `net` \\ costs"
		const answer = made.act("TableCreate", { title, under: doc.id })
		const link = answer.done.split("links it: ")[1] ?? assert.fail("no link")
		const href = `https://app.example/table/${answer.table?.id}`
		assert.deepStrictEqual(parseInline(link), [{ text: title, href }])
		made.act("DocWrite", { doc: doc.id, base: doc.base, markdown: link })
		const read = makeDoor(made.board).get({ doc: doc.id }, made.call()).doc
		assert.strictEqual(read?.markdown.trim(), link)
	})
})

// SEEN (KIR-1296): a text cell emptied with "" was kept apart from an empty one, and the row's history
// read "cleared Name (was )" and "set Name to " with nothing after them
describe("an emptied text cell", () => {
	it("is an empty one: kept as none, and not a line of its own when it is none already", () => {
		const made = door()
		const table = leads(made)
		const row = made.act("RowAdd", { table, rows: [{ Name: "Row three" }] }).rows?.[0] ?? ""
		const cell = () => made.board.tables.row(row)?.cells
		const lines = () => made.board.records.history("row", row).length
		made.act("RowSet", { row, set: { Name: "" } })
		assert.deepStrictEqual(Object.values(cell() ?? { x: "?" }), [])
		const before = lines()
		made.act("RowSet", { row, set: { Name: null } })
		assert.strictEqual(lines(), before)
		made.act("RowSet", { row, set: { Name: "" } })
		assert.strictEqual(lines(), before)
		made.act("RowSet", { row, set: { Name: "Row three" } })
		assert.deepStrictEqual(Object.values(cell() ?? {}), ["Row three"])
	})
})

describe("a command refused part way", () => {
	it("leaves nothing of a table one of whose columns is refused, and makes it when sent again corrected", () => {
		const { act, board } = door()
		const sent = (key: string | undefined, choices?: ReadonlyArray<string>) =>
			act(
				"TableCreate",
				{
					title: "Leads",
					columns: [
						{ name: "Name", kind: "text" },
						{ name: "Stage", kind: "choice", ...(choices === undefined ? {} : { choices }) },
					],
				},
				key,
			)
		const before = board.records.lastLine()
		for (const key of [undefined, "leads"]) {
			assert.strictEqual(refusedBy(() => sent(key)).tag, "BadInput")
			assert.deepStrictEqual(board.tables.list(), [])
			assert.strictEqual(board.records.lastLine(), before)
		}
		const { done, table } = sent("leads", ["Won"])
		assert.strictEqual(done, "Made the table Leads")
		assert.deepStrictEqual(
			table?.columns.map((column) => column.name),
			["Name", "Stage"],
		)
	})
})
