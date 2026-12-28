import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { filledInput } from "../src/AutomationActWire.ts"
import { acted } from "../src/ActRun.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An automation's steps that write a table's rows: what a run fills in is text, each cell is read
// as its column takes it, and a column taken away is a problem of the step as it is saved.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.tables.create({ id: "t1", title: "Orders" }, ada(3), "t1")
	const field = (
		id: string,
		name: string,
		kind: Parameters<typeof made.tables.addField>[1]["kind"],
		choices?: ReadonlyArray<string>,
	) =>
		made.tables.addField(
			"t1",
			{
				id,
				name,
				kind,
				...(choices === undefined ? {} : { choices: choices.map((each) => ({ name: each })) }),
			},
			ada(4),
			id,
		)
	field("f_name", "Name", "text")
	field("f_size", "Amount", "number")
	field("f_paid", "Paid", "checkbox")
	field("f_tags", "Tags", "multi", ["new", "big, really"])
	field("f_day", "Day", "date")
	made.automations.create({ id: "a1", title: "Orders in" }, ada(5), "a1")
	return made
}
type Board = ReturnType<typeof board>
type Input = Extract<Definition["steps"][string], { kind: "act" }>["input"]

const step = (command: string, input: Input): Definition => ({
	trigger: { kind: "webhook" },
	start: "do",
	steps: { do: { kind: "act", command, input, next: null } },
	bot: BOT,
	budget: 100,
})
let saves = 0
const saved = (made: Board, command: string, input: Input) => {
	saves += 1
	const latest = made.automations.get("a1")?.latest ?? 0
	return made.automations.saveDraft("a1", latest, step(command, input), ada(6), `d${saves}`)
}
const problems = (made: Board, command: string, input: Input) =>
	saved(made, command, input).problems.map(({ why }) => why)

/** Saves the step, turns it on and runs it with each templated string filled in by these texts. */
const ran = (made: Board, command: string, input: Input, pieces: ReadonlyArray<string>) => {
	const draft = saved(made, command, input)
	assert.deepStrictEqual(draft.problems, [])
	const latest = made.automations.get("a1")?.latest ?? 0
	made.automations.turnOn("a1", latest, draft.digest, {}, ada(7), `on${saves}`)
	const admitted = made.automations.admit(
		"a1",
		{ key: `hook:${saves}`, cause: { kind: "webhook" }, outside: true, input: "{}" },
		8,
	)
	const run = admitted.outcome === "admitted" ? admitted.run : ""
	made.automations.started(run, `service_${run}`, 8)
	const acting = made.automations.actingFor(run, "a1", "do")
	assert.isDefined(acting)
	const came =
		acting === undefined
			? undefined
			: acted(
					made,
					makeDoor(made),
					run,
					acting,
					filledInput(input, pieces) ?? null,
					run,
					9,
					`s${saves}`,
				)
	made.automations.ended(run, "done", 0, 10)
	return came
}
const cells = (made: Board) => made.tables.row("row_1")?.cells

describe("an automation's row steps", () => {
	it("add a row, each text read as its column takes it", () => {
		const made = board()
		const came = ran(
			made,
			"RowAdd",
			{
				table: "t1",
				rows: [
					{
						f_name: "{{trigger.body.name}}",
						f_size: "{{trigger.body.amount}}",
						f_paid: "{{trigger.body.paid}}",
						f_tags: ["{{trigger.body.tags}}", "big, really"],
						f_day: "{{trigger.body.day}}",
					},
				],
			},
			["Chairs", "1,250.5", "true", '["new"]', ""],
		)
		assert.strictEqual(came?._tag, "Done", JSON.stringify(came))
		const [row] = made.tables.rows("t1", { take: 5 }).rows
		assert.deepStrictEqual(row?.cells, {
			f_name: "Chairs",
			f_size: 1250.5,
			f_paid: "Yes",
			f_tags: "new\nbig, really",
		})
	})

	it("set cells of the row the run names, and refuse a text the column can't read", () => {
		const made = board()
		made.tables.addRow({ id: "row_1", table: "t1", cells: { f_name: "Desk" } }, ada(5), "r1")
		const input = { row: "{{trigger.body.id}}", set: { Amount: "{{trigger.body.n}}" } }
		assert.strictEqual(ran(made, "RowSet", input, ["row_1", "7"])?._tag, "Done")
		assert.deepStrictEqual(cells(made), { f_name: "Desk", f_size: 7 })
		const refused = ran(made, "RowSet", input, ["row_1", "seven"])
		assert.include(JSON.stringify(refused), "Amount takes a number")
		assert.deepStrictEqual(cells(made), { f_name: "Desk", f_size: 7 })
	})

	it("leaves the row untouched when a numeric placeholder would lose digits", () => {
		const made = board()
		made.tables.addRow({ id: "row_1", table: "t1", cells: { f_size: 7 } }, ada(5), "r1")
		const input = { row: "{{trigger.body.id}}", set: { Amount: "{{trigger.body.n}}" } }
		for (const words of ["9,007,199,254,740,993", "-9007199254740993"]) {
			const refused = ran(made, "RowSet", input, ["row_1", words])
			assert.include(JSON.stringify(refused), "Amount takes a number")
			assert.deepStrictEqual(cells(made), { f_size: 7 })
		}
	})

	it("flags unsafe fixed amounts at save and accepts numbers within range", () => {
		const made = board()
		made.tables.addRow({ id: "row_1", table: "t1", cells: { f_size: 7 } }, ada(5), "r1")
		for (const Amount of [
			Number.MAX_SAFE_INTEGER + 1,
			"-9007199254740993",
			"9,007,199,254,740,993",
		]) {
			for (const why of [
				problems(made, "RowAdd", { table: "t1", rows: [{ Amount }] }),
				problems(made, "RowSet", { row: "row_1", set: { Amount } }),
			]) {
				assert.match(why[0] ?? "", /Amount.*too large.*text column/u)
			}
		}
		assert.deepStrictEqual(
			problems(made, "RowAdd", {
				table: "t1",
				rows: [{ Amount: Number.MAX_SAFE_INTEGER, Name: "9007199254740993" }, { Amount: -1.25 }],
			}),
			[],
		)
	})

	it("refuses unsafe numeric literals when only the run knows the table", () => {
		const made = board()
		made.tables.addRow({ id: "row_1", table: "t1", cells: { f_size: 7 } }, ada(5), "r1")
		const Amount = Number.MIN_SAFE_INTEGER - 1
		const add = { table: "{{trigger.body.table}}", rows: [{ Amount: 2 }, { Amount }] }
		const set = { row: "{{trigger.body.id}}", set: { Amount } }
		assert.strictEqual(ran(made, "RowAdd", add, ["t1"])?._tag, "Refused")
		assert.strictEqual(ran(made, "RowSet", set, ["row_1"])?._tag, "Refused")
		assert.lengthOf(made.tables.rows("t1", { take: 10 }).rows, 1)
		assert.deepStrictEqual(cells(made), { f_size: 7 })
	})

	it("name a column taken away since the step was saved", () => {
		const made = board()
		const door = makeDoor(made)
		made.tables.editField("t1", "f_size", { retired: true }, ada(6), "e3")
		assert.throws(
			() =>
				door.act(
					{ command: "RowAdd", input: { table: "t1", rows: [{ f_size: 2 }] } },
					{ actor: ada(7), link: (where: string) => where, newId: (type: string) => `${type}_x` },
				),
			/Orders has no column "Amount"/u,
		)
	})

	it("say at save what the tables no longer have", () => {
		const made = board()
		const add = (row: Record<string, string | number>, table = "t1") =>
			problems(made, "RowAdd", { table, rows: [row] })
		assert.deepStrictEqual(add({ f_name: "A", Amount: 2 }), [])
		assert.deepStrictEqual(add({ f_name: "A" }, "t9"), [
			"Its table isn't here any more. Pick another.",
		])
		assert.deepStrictEqual(add({ Amount: "lots" }), [
			"Amount can't hold lots: it is a number column.",
		])
		assert.deepStrictEqual(problems(made, "RowAdd", {}), ["Fill in its table and cells."])
		// a rename keeps a column named by its id, and is a named problem for one named by its name
		made.tables.editField("t1", "f_size", { name: "Total" }, ada(6), "e1")
		assert.deepStrictEqual(add({ f_size: 2 }), [])
		assert.deepStrictEqual(add({ Amount: 2 }), [
			"Orders has no column Amount. Pick another, or take it out.",
		])
		assert.deepStrictEqual(
			problems(made, "RowSet", { row: "{{trigger.body.id}}", set: { Amount: 2 } }),
			["No table has a column Amount. Pick another, or take it out."],
		)
		made.tables.editField("t1", "f_size", { retired: true }, ada(6), "e2")
		assert.deepStrictEqual(add({ f_size: 2 }), [
			"Orders has no column Total. Pick another, or take it out.",
		])
		assert.deepStrictEqual(problems(made, "RowArchive", { row: "gone" }), [
			"The row it names isn't here any more. Name another.",
		])
	})
})
