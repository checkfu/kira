import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { mayOpen } from "../src/MayOpen.ts"

const ADA = "ada@example.com"
const OUT = "out@example.com"

describe("who may be on a record's page", () => {
	it("is a member, on a table that is there and not put away", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.tables.create({ id: "t1", title: "Leads" }, person(ADA, 2), "k1")
		board.tables.create({ id: "t2", title: "Old" }, person(ADA, 3), "k2")
		board.tables.edit("t2", "archived", false, true, person(ADA, 4), "k3")
		assert.isTrue(mayOpen(board, ADA, "t1"))
		assert.isFalse(mayOpen(board, ADA, "t2"))
		assert.isFalse(mayOpen(board, OUT, "t1"))
		assert.isFalse(mayOpen(board, ADA, "nothing"))
	})

	it("is a member, on a doc or a project that is there", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "d1", title: "Plan", text: "" }, person(ADA, 2), "k1")
		assert.isTrue(mayOpen(board, ADA, "d1"))
		assert.isFalse(mayOpen(board, OUT, "d1"))
		// one under a doc that is put away is put away with it, however far above
		board.docs.create({ id: "d2", title: "Part", text: "", home: "doc:d1" }, person(ADA, 3), "k2")
		board.docs.create({ id: "d3", title: "Page", text: "", home: "doc:d2" }, person(ADA, 4), "k3")
		assert.isTrue(mayOpen(board, ADA, "d3"))
		board.docs.edit("d1", "archived", false, true, person(ADA, 5), "k4")
		assert.deepStrictEqual(
			["d1", "d2", "d3"].map((id) => mayOpen(board, ADA, id)),
			[false, false, false],
		)
	})

	it("reads nothing of what is in a doc", () => {
		const sql = memory()
		const asked: Array<string> = []
		const board = makeBoard({
			...sql,
			all: (query, ...binds) => {
				asked.push(query)
				return sql.all(query, ...binds)
			},
		})
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.docs.create({ id: "d1", title: "Plan", text: "Long" }, person(ADA, 2), "k1")
		asked.length = 0
		assert.isTrue(mayOpen(board, ADA, "d1"))
		assert.deepStrictEqual(
			asked.filter((query) => /docs\.(?:body|text)/u.test(query)),
			[],
		)
	})
})
