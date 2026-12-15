import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { LEFT_OUT, LEFT_OUT_COLUMNS } from "../src/Backup.ts"
import type { Backup } from "../src/Backup.ts"
import { isRefused } from "../src/Refused.ts"
import { rehearse } from "../src/Rehearse.ts"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { copiesOf } from "./sqlite.ts"

// Any run of commands on issues, projects, docs and tables keeps what the board promises of every
// record: a command sent again with its key changes nothing; undoing every change, the last one
// first, gives back what was there; and a backup put into an empty board is the same workspace.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINUTE = 60_000
const START = 100 * MINUTE

/** A small workspace, one of each record, that every case begins from. */
const fresh = copiesOf((sql) => {
	const board = makeBoard(sql)
	const ada = person(ADA, 1)
	board.people.join(ADA, "Ada", ada)
	board.people.invite(BEN, ada)
	board.people.join(BEN, "Ben", person(BEN, 2))
	board.projects.create({ id: "p0", title: "Launch" }, ada, "p0")
	board.issues.file({ id: "i0", title: "Write the plan", project: "p0" }, ada, "i0")
	board.issues.file({ id: "i1", title: "Ship it", parent: "i0" }, ada, "i1")
	board.docs.create({ id: "d0", title: "Notes", text: "One.\n\nTwo.\n\nThree.\n" }, ada, "d0")
	board.tables.create({ id: "t0", title: "Vendors" }, ada, "t0")
	board.tables.addField("t0", { id: "said", name: "Said", kind: "text" }, ada, "f0")
	board.tables.addField("t0", { id: "cost", name: "Cost", kind: "number" }, ada, "f1")
	board.tables.addRow({ id: "r0", table: "t0", cells: { said: "First" } }, ada, "r0")
})
/** A board with no one in it, for a backup to go into. */
const empty = copiesOf((sql) => {
	makeBoard(sql)
})

const Words = Schema.Literals(["", "Plan", "Ship it", "Launch", "*a* `b`", "é 🦊", " x "])
const Text = Schema.Array(Schema.Literals(["One.", "Two.", "Three.", "# Four", "- five"])).check(
	Schema.isMaxLength(5),
)
/** Which of the records made so far: the count is taken round again. */
const Which = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 }))
const Edit = Schema.Union([
	Schema.Struct({ field: Schema.Literals(["title", "description"]), to: Words }),
	Schema.Struct({
		field: Schema.Literal("status"),
		to: Schema.Literals(["backlog", "todo", "in_progress", "done", "canceled"]),
	}),
	Schema.Struct({ field: Schema.Literal("priority"), to: Schema.Literals(["none", "urgent"]) }),
	Schema.Struct({
		field: Schema.Literal("assignee"),
		to: Schema.NullOr(Schema.Literals([ADA, BEN])),
	}),
	Schema.Struct({
		field: Schema.Literal("project"),
		to: Schema.NullOr(Schema.Literals(["p0", "p1"])),
	}),
	Schema.Struct({
		field: Schema.Literal("parent"),
		to: Schema.NullOr(Schema.Literals(["i0", "i1", "i2"])),
	}),
	Schema.Struct({ field: Schema.Literal("archived"), to: Schema.Boolean }),
])
const Command = Schema.Union([
	Schema.TaggedStruct("FileIssue", {
		title: Words,
		project: Schema.NullOr(Schema.Literals(["p0", "p1"])),
	}),
	Schema.TaggedStruct("EditIssue", { which: Which, edit: Edit }),
	Schema.TaggedStruct("CreateProject", { title: Words }),
	Schema.TaggedStruct("EditProject", {
		which: Which,
		edit: Schema.Union([
			Schema.Struct({ field: Schema.Literals(["title", "description"]), to: Words }),
			Schema.Struct({ field: Schema.Literal("archived"), to: Schema.Boolean }),
		]),
	}),
	Schema.TaggedStruct("CreateDoc", { title: Words, text: Text }),
	Schema.TaggedStruct("EditDoc", {
		which: Which,
		edit: Schema.Union([
			Schema.Struct({ field: Schema.Literal("title"), to: Words }),
			Schema.Struct({ field: Schema.Literal("archived"), to: Schema.Boolean }),
		]),
	}),
	Schema.TaggedStruct("SaveDoc", { which: Which, text: Text }),
	Schema.TaggedStruct("EditTable", {
		edit: Schema.Union([
			Schema.Struct({ field: Schema.Literal("title"), to: Words }),
			Schema.Struct({ field: Schema.Literal("archived"), to: Schema.Boolean }),
		]),
	}),
	Schema.TaggedStruct("AddRow", { said: Words }),
	Schema.TaggedStruct("SetCells", {
		which: Which,
		cells: Schema.Union([
			Schema.Struct({ said: Schema.NullOr(Words) }),
			Schema.Struct({ cost: Schema.NullOr(Schema.Literals([0, -1.5])) }),
			Schema.Struct({ said: Words, cost: Schema.NullOr(Schema.Literals([7])) }),
		]),
	}),
	Schema.TaggedStruct("EditRow", {
		which: Which,
		edit: Schema.Union([
			Schema.Struct({
				field: Schema.Literal("assignee"),
				to: Schema.NullOr(Schema.Literals([ADA, BEN])),
			}),
			Schema.Struct({ field: Schema.Literal("archived"), to: Schema.Boolean }),
		]),
	}),
])
type Command = typeof Command.Type
/** A command, who sends it, and how long after the last one. */
const Step = Schema.Struct({
	command: Command,
	by: Schema.Literals([ADA, BEN]),
	minutes: Schema.Literals([0, 1, 30]),
})
const Steps = Schema.Array(Step).check(Schema.isMinLength(1), Schema.isMaxLength(8))

/** The records of a type there are, oldest first: their ids say their place. */
const idOf = (board: Board, table: string, letter: string, which: number): string => {
	const held = board.backup().tables[table]?.length ?? 0
	return `${letter}${which % Math.max(1, held)}`
}

/** What a step asks of the board, read once, so that sent again it is the same words. */
const asked = (board: Board, { command, by }: typeof Step.Type, at: number, key: string) => {
	const actor = person(by, at)
	const next = (table: string) => board.backup().tables[table]?.length ?? 0
	switch (command._tag) {
		case "FileIssue": {
			const id = `i${next("issues")}`
			return () =>
				void board.issues.file({ id, title: command.title, project: command.project }, actor, key)
		}
		case "EditIssue": {
			const id = idOf(board, "issues", "i", command.which)
			const { field, to } = command.edit
			const was = board.issues.get(id)?.[field] ?? null
			return () => void board.issues.edit(id, field, was, to, actor, key)
		}
		case "CreateProject": {
			const id = `p${next("projects")}`
			return () => void board.projects.create({ id, title: command.title }, actor, key)
		}
		case "EditProject": {
			const id = idOf(board, "projects", "p", command.which)
			const { field, to } = command.edit
			const was = board.projects.get(id)?.[field] ?? null
			return () => void board.projects.edit(id, field, was, to, actor, key)
		}
		case "CreateDoc": {
			const id = `d${next("docs")}`
			const text = command.text.join("\n\n")
			return () => void board.docs.create({ id, title: command.title, text }, actor, key)
		}
		case "EditDoc": {
			const id = idOf(board, "docs", "d", command.which)
			const { field, to } = command.edit
			const was = board.docs.get(id)?.[field] ?? null
			return () => void board.docs.edit(id, field, was, to, actor, key)
		}
		case "SaveDoc": {
			const id = idOf(board, "docs", "d", command.which)
			const was = board.docs.get(id)?.body ?? ""
			return () => void board.docs.save(id, was, command.text.join("\n\n"), actor, key)
		}
		case "EditTable": {
			const { field, to } = command.edit
			const was = board.tables.get("t0")?.[field] ?? null
			return () => void board.tables.edit("t0", field, was, to, actor, key)
		}
		case "AddRow": {
			const id = `r${next("data_rows")}`
			return () =>
				void board.tables.addRow({ id, table: "t0", cells: { said: command.said } }, actor, key)
		}
		case "SetCells": {
			const id = idOf(board, "data_rows", "r", command.which)
			const held = board.tables.row(id)?.cells ?? {}
			const was = Object.fromEntries(
				Object.keys(command.cells).map((field) => [field, held[field] ?? null]),
			)
			return () => void board.tables.setCells(id, was, command.cells, actor, key)
		}
		case "EditRow": {
			const id = idOf(board, "data_rows", "r", command.which)
			const { field, to } = command.edit
			const was = board.tables.row(id)?.[field] ?? null
			return () => void board.tables.editRow(id, field, was, to, actor, key)
		}
	}
}

/** Whether the board did it. A refusal is an answer; anything else thrown is a fault. */
const did = (work: () => void): boolean => {
	try {
		work()
		return true
	} catch (error) {
		if (isRefused(error)) {
			return false
		}
		throw error
	}
}

/** Runs the steps on a board of its own; `after` sees each command, done or refused. */
const run = (
	steps: ReadonlyArray<typeof Step.Type>,
	after: (board: Board, again: () => void, done: boolean) => void = () => undefined,
) => {
	const sql = fresh()
	const board = makeBoard(sql)
	const from = board.records.lastLine()
	let at = START
	for (const [index, step] of steps.entries()) {
		at += step.minutes * MINUTE
		const work = asked(board, step, at, `k${index}`)
		after(board, work, did(work))
	}
	return { board, sql, from, at }
}

const Named = Schema.Struct({ name: Schema.String })
const Held = Schema.Record(Schema.String, Schema.Unknown)
/**
 * Every row of every table the database has, read past the backup's own list of them: without the
 * tables and columns it names as left out.
 */
const everything = (sql: Sql) => {
	const out = new Set(LEFT_OUT.map((each) => each.table))
	const columnsOut = new Map(Object.entries(LEFT_OUT_COLUMNS))
	return Object.fromEntries(
		rows(sql, Named, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
			.filter(({ name }) => !out.has(name))
			.map(({ name }) => [
				name,
				rows(sql, Held, `SELECT * FROM "${name}"`).map((row) =>
					Object.fromEntries(
						Object.entries(row).filter(([column]) => !columnsOut.get(name)?.includes(column)),
					),
				),
			]),
	)
}

const RECORDS = ["issues", "projects", "docs", "data_tables", "data_rows"] as const
/** The records a backup holds, each without when it last changed. */
const recordsOf = (held: Backup, only: (id: string) => boolean) =>
	Object.fromEntries(
		RECORDS.map((table) => [
			table,
			(held.tables[table] ?? [])
				.filter((row) => only(String(row["id"])))
				.map(({ updated_at: _changed, ...row }) => row),
		]),
	)

describe("any run of commands", () => {
	it.prop(
		"changes nothing when one is sent again with its key, and nothing when one is refused",
		[Steps],
		([steps]) => {
			let before: Backup | undefined
			run(steps, (board, again, done) => {
				const now = board.backup()
				if (done) {
					assert.isTrue(did(again))
					assert.deepStrictEqual(board.backup(), now)
				} else if (before !== undefined) {
					assert.deepStrictEqual(now, before)
				}
				before = now
			})
		},
		{ arbitrary: { runs: 6000 } },
	)

	it("puts an issue back as it was once the parent it was given is taken off", () => {
		const start = makeBoard(fresh()).backup()
		const { board, from, at } = run([
			{ command: { _tag: "FileIssue", title: "Plan", project: null }, by: BEN, minutes: 30 },
			{
				command: { _tag: "EditIssue", which: 0, edit: { field: "parent", to: "i2" } },
				by: ADA,
				minutes: 1,
			},
		])
		const seqs = (board.backup().tables["changes"] ?? [])
			.filter((line) => Number(line["seq"]) > from)
			.toReversed()
		for (const line of seqs) {
			board.undo(Number(line["seq"]), person(ADA, at + MINUTE), `undo${String(line["seq"])}`)
		}
		const had = (id: string) => ["i0", "i1"].includes(id)
		// it left its project for the parent's, and history says so
		assert.deepInclude(seqs[1], { record: "i0", field: "project", was: '"p0"', now: "null" })
		assert.deepStrictEqual(
			recordsOf(board.backup(), had)["issues"],
			recordsOf(start, had)["issues"],
		)
	})

	it.prop(
		"is taken back by undoing every change, the last one first",
		[Steps],
		([steps]) => {
			const start = makeBoard(fresh()).backup()
			const { board, from, at } = run(steps)
			const lines = (board.backup().tables["changes"] ?? [])
				.map((line) => Number(line["seq"]))
				.filter((seq) => seq > from)
				.toReversed()
			for (const seq of lines) {
				board.undo(seq, person(ADA, at + MINUTE), `undo${seq}`)
			}
			const had = new Set(
				RECORDS.flatMap((table) => (start.tables[table] ?? []).map((row) => String(row["id"]))),
			)
			const end = board.backup()
			assert.deepStrictEqual(
				recordsOf(end, (id) => had.has(id)),
				recordsOf(start, () => true),
			)
			// what the commands made is put away: undoing a creation archives it
			for (const [table, made] of Object.entries(recordsOf(end, (id) => !had.has(id)))) {
				assert.isTrue(
					made.every((row) => row["archived"] === 1),
					table,
				)
			}
		},
		{ arbitrary: { runs: 6000 } },
	)

	it.effect.prop(
		"is the same workspace once its backup is restored, and every read of it answers",
		[Steps],
		([steps]) =>
			Effect.gen(function* () {
				const { board, sql } = run(steps)
				const held = board.backup()
				const copy = empty()
				makeBoard(copy).restore(held)
				assert.deepStrictEqual(everything(copy), everything(sql))
				const { findings } = yield* rehearse(empty(), held, START)
				assert.deepStrictEqual(findings, [])
			}),
		{ arbitrary: { runs: 6000 } },
	)
})
