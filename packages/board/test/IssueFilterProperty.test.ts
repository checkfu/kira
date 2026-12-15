import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { makeBoard } from "../src/Board.ts"
import { IssueFilter } from "../src/Issues.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Every filter the address of a list can ask for is one the database takes: none is past a limit
// of a Durable Object's SQLite (sqlite.ts), whatever its words and however many values it names.

const ADA = "ada@example.com"
const ada = person(ADA, 1)

/** One board for every filter: making one runs every migration. */
const board = makeBoard(memory())
board.people.join(ADA, "Ada", ada)
board.projects.create({ id: "p", title: "Launch" }, ada, "p")
board.issues.file({ id: "a", title: "Write the plan", project: "p" }, ada, "a")
board.issues.file({ id: "b", title: "Ship it", parent: "a", assignee: ADA }, ada, "b")

/** Words as people paste them: many short ones, the letters LIKE and the index read, and any other. */
const Pasted = Schema.Array(
	Schema.Union([
		Schema.Literals(["a", "\0", "%", "_", "\\", '"', "'", "é", "🦊", "plan", "NOT"]),
		Schema.String,
	]),
).check(Schema.isMaxLength(100))

describe("any issue filter", () => {
	it.prop(
		"is answered by the list and by the counts, never with an error",
		[IssueFilter],
		([filter]) => {
			board.issues.counts(filter)
			const { entries } = board.issues.list(filter, { take: 10 })
			assert.isAtMost(entries.length, 2)
		},
		{ arbitrary: { runs: 300 } },
	)

	it.prop(
		"may hold any words a title filter allows",
		[Pasted],
		([words]) => {
			const text = words.join(" ").slice(0, 200)
			for (const filter of [{ text }, { title: { text } }, { title: { text, not: true } }]) {
				board.issues.counts(filter)
				board.issues.list(filter, { take: 10 })
			}
		},
		{ arbitrary: { runs: 300, size: 100 } },
	)
})
