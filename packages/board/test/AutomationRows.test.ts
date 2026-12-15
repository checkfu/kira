import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import type { Definition, EventCondition, EventWhen } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { Cells, FieldKind } from "../src/DataTables.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A table's row as what starts an automation: one table, one of its columns, and only the change
// that makes it what was asked for.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)
const LEADS: EventCondition = { field: "table_id", is: "leads" }
const STAGE: EventWhen = { kind: "changed", field: "cells.stage" }
const WON: EventCondition = { field: "cells.stage", is: "Won" }

/** Two tables of the same columns, so a trigger that forgot which table would be caught. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(BOT, "Claude", ada(2))
	for (const [id, title] of [
		["leads", "Leads"],
		["old", "Old leads"],
	] as const) {
		made.tables.create({ id, title }, ada(3), `t:${id}`)
		const columns: ReadonlyArray<readonly [string, string, FieldKind, ReadonlyArray<string>?]> = [
			["company", "Company", "text"],
			["stage", "Stage", "choice", ["Open", "Won", "Lost"]],
			["worth", "Deal size", "number"],
			["close", "Close date", "date"],
			["odd", "v1.5 {x}", "text"],
		]
		for (const [field, name, kind, choices] of columns) {
			made.tables.addField(
				id,
				{
					id: field,
					name,
					kind,
					...(choices === undefined ? {} : { choices: choices.map((each) => ({ name: each })) }),
				},
				ada(3),
				`f:${id}:${field}`,
			)
		}
	}
	return made
}
type Made = ReturnType<typeof board>

const definition = (when: EventWhen, conditions: ReadonlyArray<EventCondition>): Definition => ({
	trigger: { kind: "event", on: "row", when, conditions },
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

const listening = (when: EventWhen, conditions: ReadonlyArray<EventCondition>) => {
	const made = board()
	made.automations.create({ id: "a1", title: "Listen" }, ada(4), "a1")
	const saved = made.automations.saveDraft("a1", 0, definition(when, conditions), ada(5), "a1:d")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(6), "on")
	made.automations.sent("a1", "aut_1", made.automations.work().send[0]?.digest ?? "")
	return made
}

const add = (made: Made, id: string, cells: Cells, at: number, table = "leads") =>
	made.tables.addRow({ id, table, cells }, ada(at), id)
const set = (made: Made, id: string, was: Cells, now: Cells, at: number) =>
	made.tables.setCells(id, was, now, ada(at), `${id}:${at}`)
const runs = (made: Made) => made.automations.runs("a1").length
const input = (made: Made): Schema.Json =>
	Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(
		made.automations.work().start[0]?.input,
	)

describe("a row that starts an automation", () => {
	it("when one column of one table becomes what was asked, and at no other change", () => {
		const made = listening(STAGE, [LEADS, WON])
		add(made, "r1", { company: "Acme", stage: "Open" }, 10)
		add(made, "r2", { company: "Bolt", stage: "Won" }, 11)
		add(made, "r3", { company: "Core", stage: "Open" }, 12, "old")
		set(made, "r3", { stage: "Open" }, { stage: "Won" }, 13)
		set(made, "r1", { company: "Acme" }, { company: "Acme Inc" }, 14)
		set(made, "r2", { company: "Bolt" }, { company: "Bolt Inc" }, 15)
		assert.strictEqual(runs(made), 0)
		set(made, "r1", { stage: "Open", worth: null }, { stage: "Won", worth: 900 }, 16)
		assert.strictEqual(runs(made), 1)
		assert.deepInclude(input(made), {
			type: "row",
			table: "Leads",
			cells: {
				Company: "Acme Inc",
				Stage: "Won",
				"Deal size": 900,
				"Close date": null,
				odd: null,
			},
			was: { cells: { Stage: "Open", "Deal size": null } },
			link: "/row/r1",
		})
		// won already, another cell is no new reason; lost and won again is
		set(made, "r1", { worth: 900 }, { worth: 950 }, 17)
		set(made, "r1", { stage: "Won" }, { stage: "Lost" }, 18)
		assert.strictEqual(runs(made), 1)
		set(made, "r1", { stage: "Lost" }, { stage: "Won" }, 19)
		assert.strictEqual(runs(made), 2)
	})

	it("not by a write that leaves its column as it was", () => {
		const made = listening(STAGE, [LEADS])
		add(made, "r1", { stage: "Won", worth: 1 }, 10)
		set(made, "r1", { stage: "Won", worth: 1 }, { stage: "Won", worth: 2 }, 11)
		assert.strictEqual(runs(made), 0)
		set(made, "r1", { stage: "Won" }, { stage: "Lost" }, 12)
		assert.strictEqual(runs(made), 1)
	})

	it("not by going from one value asked for to another", () => {
		const made = listening(STAGE, [LEADS, { field: "cells.stage", in: ["Won", "Lost"] }])
		add(made, "r1", { stage: "Open" }, 10)
		set(made, "r1", { stage: "Open" }, { stage: "Won" }, 11)
		set(made, "r1", { stage: "Won" }, { stage: "Lost" }, 12)
		assert.strictEqual(runs(made), 1)
	})

	it("by what a column was, a number and a day compared as such", () => {
		const made = listening(STAGE, [
			LEADS,
			WON,
			{ field: "was.cells.stage", is: "Lost" },
			{ field: "cells.worth", gte: 100 },
			{ field: "cells.close", lt: 20_270_101 },
		])
		add(made, "r1", { stage: "Open", worth: 500, close: "2026-12-31" }, 10)
		set(made, "r1", { stage: "Open" }, { stage: "Won" }, 11)
		assert.strictEqual(runs(made), 0)
		set(made, "r1", { stage: "Won" }, { stage: "Lost" }, 12)
		set(made, "r1", { stage: "Lost" }, { stage: "Won" }, 13)
		assert.strictEqual(runs(made), 1)
		set(
			made,
			"r1",
			{ stage: "Won", close: "2026-12-31" },
			{ stage: "Lost", close: "2027-01-01" },
			14,
		)
		set(made, "r1", { stage: "Lost" }, { stage: "Won" }, 15)
		assert.strictEqual(runs(made), 1)
	})

	it("as it is added, and after its column is renamed", () => {
		const made = listening({ kind: "created" }, [LEADS, WON])
		made.tables.editField("leads", "stage", { name: "Standing" }, ada(9), "rename")
		add(made, "r1", { stage: "Open" }, 10)
		add(made, "r2", { stage: "Won", odd: "kept" }, 11)
		assert.strictEqual(runs(made), 1)
		const given = input(made)
		assert.deepInclude(given, { change: "created", table: "Leads" })
		assert.include(JSON.stringify(given), '"Standing":"Won"')
		assert.include(JSON.stringify(given), '"odd":"kept"')
	})

	it("is refused as never starting without its table, or by a column that table lacks", () => {
		const made = board()
		made.tables.editField("leads", "company", { retired: true }, ada(4), "retire")
		made.automations.create({ id: "a1", title: "Listen" }, ada(4), "a1")
		const why = (when: EventWhen, conditions: ReadonlyArray<EventCondition>) =>
			made.automations
				.saveDraft(
					"a1",
					made.automations.versions("a1")[0]?.number ?? 0,
					definition(when, conditions),
					ada(5),
					JSON.stringify([when, conditions]),
				)
				.problems.map((problem) => problem.why)
		assert.match(why(STAGE, [WON])[0] ?? "", /not of which table/u)
		assert.match(why({ kind: "any" }, [WON])[0] ?? "", /not of which table/u)
		assert.strictEqual(why({ kind: "changed", field: "cells.nope" }, [LEADS]).length, 1)
		assert.strictEqual(
			why({ kind: "changed" }, [LEADS, { field: "cells.company", is: "Acme" }]).length,
			1,
		)
		assert.strictEqual(
			why({ kind: "changed" }, [LEADS, { field: "cells.worth", contains: "9" }]).length,
			1,
		)
		assert.deepStrictEqual(why(STAGE, [LEADS, WON]), [])
	})
})
