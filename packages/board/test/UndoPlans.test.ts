import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-564. Whether a line of history was undone is asked of every line an undo looks through, and
// on the write path of folded edits. Each look goes through an index, however long the history is.

const ADA = "ada@example.com"

/** A database that keeps every statement asked of it, to ask each its plan after. */
const watched = () => {
	const sql = memory()
	const asked = new Set<string>()
	const spy: Sql = {
		all: (query, ...binds) => {
			asked.add(query)
			return sql.all(query, ...binds)
		},
		run: (query, ...binds) => {
			sql.run(query, ...binds)
		},
		atomically: (work) => sql.atomically(work),
	}
	const plans = () =>
		asked
			.values()
			.filter((query) => query.includes("u.undoes = c.seq"))
			.map((query) => JSON.stringify(sql.all(`EXPLAIN QUERY PLAN ${query}`)))
			.toArray()
	return { spy, plans }
}

describe("whether a change was undone", () => {
	it("is looked up in an index: by an amend, an undo of the last change, and a group's undo", () => {
		const { spy, plans } = watched()
		const board = makeBoard(spy)
		board.people.join(ADA, "Ada", person(ADA, 1))
		const made = board.docs.create({ id: "d", title: "Notes", text: "None" }, person(ADA, 2), "k1")
		const first = board.docs.save("d", made.body, "One", person(ADA, 3), "k2")
		board.docs.save("d", first.body, "One two", person(ADA, 4), "k3")
		const amended = plans().length
		assert.isAbove(amended, 0, "a save folded into the one before asks it")
		board.undoLast(person(ADA, 5), 0, "k4")
		assert.isAbove(plans().length, amended, "an undo of the last change asks it")
		const before = plans().length
		board.undoGroups.plan({ undo: "k4" }, person(ADA, 6))
		assert.strictEqual(plans().length, before + 1)
		for (const plan of plans()) {
			assert.include(plan, "changes_undoes")
			assert.notInclude(plan, "SCAN u")
		}
		// a group's undo is found by its key, not by reading every line
		assert.notMatch(plans().at(-1) ?? "", /SCAN c/u)
	})
})
