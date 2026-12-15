import { assert, describe, it } from "vitest"
import type { EventCondition, Definition } from "../src/Automations.ts"
import type { EventOn } from "../src/AutomationEvents.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A condition left with nobody picked never holds, so the start it is on would never start and say
// nothing. It is a problem of the version: one with a problem can't be turned on.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

/** The problems of a version whose start asks these of its record. */
const problemsOf = (on: EventOn, conditions: ReadonlyArray<EventCondition>, any = false) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", person(ADA, 2))
	made.tables.create({ id: "leads", title: "Leads" }, person(ADA, 3), "t")
	made.tables.addField(
		"leads",
		{ id: "stage", name: "Stage", kind: "choice", choices: [{ name: "Won" }] },
		person(ADA, 3),
		"f",
	)
	made.automations.create({ id: "a1", title: "Listen" }, person(ADA, 4), "a1")
	const definition: Definition = {
		trigger: { kind: "event", on, ...(any ? { any: conditions } : { conditions }) },
		start: "look",
		steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
		bot: BOT,
		budget: 25,
	}
	return made.automations
		.saveDraft("a1", 0, definition, person(ADA, 5), "d1")
		.problems.map(({ why }) => why)
}

describe("a condition with nothing picked", () => {
	it("keeps its version from being turned on, and says what to pick", () => {
		assert.deepStrictEqual(problemsOf("issue", [{ field: "assignee", is: "" }]), [
			"Its trigger asks about its assignee and compares it with nothing: pick a person, or take the condition out.",
		])
		const left: ReadonlyArray<readonly [EventOn, EventCondition, string]> = [
			["issue", { field: "labels", has: "" }, "pick a label"],
			["issue", { field: "status", is: "" }, "pick one"],
			["issue", { field: "status", in: [] }, "pick one"],
			["issue", { field: "title", contains: " " }, "write the words"],
			["message", { field: "mentions", has: "" }, "pick somebody"],
		]
		for (const [on, condition, pick] of left) {
			const [why = "", ...others] = problemsOf(on, [condition])
			assert.include(why, pick)
			assert.lengthOf(others, 0)
		}
		assert.include(problemsOf("issue", [{ field: "assignee", is: "" }], true)[0], "pick a person")
	})

	it("is found for a table's own column too, by the column's name", () => {
		assert.deepStrictEqual(
			problemsOf("row", [
				{ field: "table_id", is: "leads" },
				{ field: "cells.stage", is: "" },
			]),
			[
				"Its trigger asks about its Stage and compares it with nothing: pick one, or take the condition out.",
			],
		)
	})

	it("is not one that asks for nobody, for no words, or whether it is empty", () => {
		assert.deepStrictEqual(
			problemsOf("issue", [
				{ field: "assignee", is: null },
				{ field: "description", is: "" },
				{ field: "project", isEmpty: true },
				{ field: "due", isNot: null },
			]),
			[],
		)
	})
})
