import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { addCosts, costOf } from "../src/Costs.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a session's turns cost, as the agent service priced them: kept a turn at a time, and never
// said to be nothing where it is not known.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.code.host({ id: "code_1", title: "Fix it", prompt: "Fix it", model: "m" }, ada(2), "s1")
	made.code.host({ id: "code_2", title: "Other", prompt: "Other", model: "m" }, ada(3), "s2")
	return made
}

describe("a cost", () => {
	it("is known, at least so much, or not known: never nothing for want of a price", () => {
		assert.deepStrictEqual(costOf({ micros: 420_000, unpriced: 0 }), {
			_tag: "Known",
			micros: 420_000,
		})
		assert.deepStrictEqual(costOf({ micros: 420_000, unpriced: 2 }), {
			_tag: "AtLeast",
			micros: 420_000,
		})
		assert.deepStrictEqual(costOf({ micros: null, unpriced: 2 }), { _tag: "NotKnown" })
		assert.deepStrictEqual(costOf({ micros: null, unpriced: 0 }), { _tag: "NotKnown" })
	})

	it("adds up to at least what is known once a part of it is not", () => {
		const known = { _tag: "Known", micros: 5 } as const
		const unknown = { _tag: "NotKnown" } as const
		assert.deepStrictEqual(addCosts([known, known]), { _tag: "Known", micros: 10 })
		assert.deepStrictEqual(addCosts([known, unknown]), { _tag: "AtLeast", micros: 5 })
		assert.deepStrictEqual(addCosts([unknown, unknown]), { _tag: "NotKnown" })
		assert.deepStrictEqual(addCosts([]), { _tag: "NotKnown" })
	})
})

describe("what a session's turns cost", () => {
	it("is kept a turn at a time, and its last turn may still grow", () => {
		const made = board()
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "NotKnown" })
		assert.strictEqual(made.costs.lastTurn("code_1"), null)
		assert.isTrue(made.costs.keep("code_1", [{ turn: 1, micros: 100, unpriced: 0, at: 10 }]))
		assert.isTrue(
			made.costs.keep("code_1", [
				{ turn: 1, micros: 150, unpriced: 0, at: 11 },
				{ turn: 2, micros: 50, unpriced: 0, at: 20 },
			]),
		)
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "Known", micros: 200 })
		assert.strictEqual(made.costs.lastTurn("code_1"), 2)
		assert.deepStrictEqual(made.costs.turns("code_1"), [
			{ turn: 1, at: 11, cost: { _tag: "Known", micros: 150 } },
			{ turn: 2, at: 20, cost: { _tag: "Known", micros: 50 } },
		])
		// another session's is its own
		assert.deepStrictEqual(made.costs.of("code_2"), { _tag: "NotKnown" })
	})

	it("keeps what a turn on its person's own plan used, with no price and none missing", () => {
		const sql = memory()
		const made = board(sql)
		const spent = { input: 70, output: 30, cached: 900, model: "big" }
		made.costs.ownPlan("code_1", 7, 10, spent)
		// said twice, it is one turn
		made.costs.ownPlan("code_1", 7, 10, spent)
		assert.deepStrictEqual(
			sql.all(
				"SELECT turn, micros, unpriced, input, output, cached, model, billed FROM code_turn_costs",
			),
			[{ turn: 7, micros: null, unpriced: 0, ...spent, billed: "own_plan" }],
		)
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "NotKnown" })
	})

	it("keeps the tokens of a turn the service prices, and keeps them where a later reading has none", () => {
		const sql = memory()
		const made = board(sql)
		const row = { turn: 1, micros: 90, unpriced: 0, at: 10 }
		const spent = { input: 70, output: 30, cached: 900, model: "big" }
		made.costs.keep("code_1", [row])
		assert.isTrue(made.costs.keep("code_1", [{ ...row, spent }]))
		assert.isFalse(made.costs.keep("code_1", [row]))
		assert.isTrue(made.costs.keep("code_1", [{ ...row, micros: 95 }]))
		assert.deepStrictEqual(
			sql.all("SELECT micros, input, output, cached, model, billed FROM code_turn_costs"),
			[{ micros: 95, ...spent, billed: "workspace" }],
		)
	})

	it("read again keeps one row a turn, and never less than was known of it", () => {
		const made = board()
		const row = { turn: 1, micros: null, unpriced: 2, at: 10 }
		made.costs.keep("code_1", [row])
		// a price that came in later is taken
		assert.isTrue(made.costs.keep("code_1", [{ ...row, micros: 90, unpriced: 1, at: 11 }]))
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "AtLeast", micros: 90 })
		// a reading that knows less of it changes nothing
		assert.isFalse(made.costs.keep("code_1", [{ ...row, at: 12 }]))
		assert.isFalse(made.costs.keep("code_1", [{ ...row, micros: 40, unpriced: 0, at: 13 }]))
		assert.deepStrictEqual(made.costs.turns("code_1"), [
			{ turn: 1, at: 11, cost: { _tag: "AtLeast", micros: 90 } },
		])
	})

	it("says nothing changed when nothing did, so no page is woken", () => {
		const made = board()
		const turn = { turn: 1, micros: null, unpriced: 1, at: 10 }
		assert.isTrue(made.costs.keep("code_1", [turn]))
		assert.isFalse(made.costs.keep("code_1", [turn]))
		assert.isFalse(made.costs.keep("code_1", []))
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "NotKnown" })
		assert.isTrue(made.costs.keep("code_1", [{ turn: 2, micros: 30, unpriced: 0, at: 20 }]))
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "AtLeast", micros: 30 })
	})

	it("hold what kira asked a model for it, and no turn of its own", () => {
		const made = board()
		made.costs.keep("code_1", [{ turn: 1, micros: 90, unpriced: 0, at: 10 }])
		made.costs.keepSide("code_1", "title", { micros: 7, unpriced: 0, at: 11 })
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "Known", micros: 97 })
		assert.strictEqual(made.costs.turns("code_1").length, 1)
		made.costs.keepSide("code_2", "title", { micros: null, unpriced: 1, at: 11 })
		assert.deepStrictEqual(made.costs.of("code_2"), { _tag: "NotKnown" })
	})

	it("keep each day's questions of kira's own apart, so a month counts none of the last", () => {
		const sql = memory()
		const made = board(sql)
		sql.run("UPDATE code_sessions SET bot = 'bot_1' WHERE id = 'code_1'")
		const january = Date.UTC(2027, 0, 1)
		const notes = (micros: number, at: number) =>
			made.costs.keepSide("code_1", "notes", { micros, unpriced: 0, at })
		notes(500, january - 1000)
		notes(20, january + 1000)
		notes(3, january + 2000)
		for (const read of [
			made.costs.ofSide("bot_1", "notes", january),
			made.costs.ofBot("bot_1", january),
		]) {
			assert.deepStrictEqual(read, { _tag: "Known", micros: 23 })
		}
		assert.deepStrictEqual(made.costs.of("code_1"), { _tag: "Known", micros: 523 })
		assert.isNull(made.costs.ofBot("bot_1", january + 86_400_000))
	})
})
