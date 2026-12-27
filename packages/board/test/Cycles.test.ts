import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { cycleStands, daysText } from "../src/Cycles.ts"
import { questionOf } from "../src/Questions.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Cycles: the periods a workspace plans its issues into. No two share a day, an issue is in one at
// most, and one that is over moves nothing by itself.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const at = (day: number, hour = 12) => Date.UTC(2027, 0, day, hour)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	return made
}
type Made = ReturnType<typeof board>

/** Two weeks from 4 January 2027, and the two after. */
const twoCycles = (made: Made) => {
	made.cycles.create({ id: "c1", name: "One", start: 20_270_104, end: 20_270_117 }, ada(2), "c1")
	made.cycles.create({ id: "c2", name: "Two", start: 20_270_118, end: 20_270_131 }, ada(3), "c2")
}
const wordsOf = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		if (isRefused(error)) {
			return error.message
		}
		throw error
	}
	return "not refused"
}

describe("a cycle's days", () => {
	it("are no other cycle's: one shared day is refused", () => {
		const made = board()
		twoCycles(made)
		const make = (start: number, end: number) =>
			wordsOf(() => made.cycles.create({ id: "c3", name: "Three", start, end }, ada(4), "c3"))
		assert.include(make(20_270_131, 20_270_214), "shares a day with Two")
		assert.include(make(20_261_221, 20_270_104), "shares a day with One")
		assert.include(make(20_270_110, 20_270_111), "shares a day with One")
		assert.include(make(20_261_201, 20_270_301), "shares a day with One")
		assert.include(make(20_270_210, 20_270_209), "last day")
		assert.include(make(20_270_201, 20_270_230), "last day")
		assert.include(make(20_270_201, 20_290_201), "a year long")
		assert.strictEqual(make(20_270_201, 20_270_214), "not refused")
	})

	it("move in one change, past another cycle too, and one undo puts them back", () => {
		const made = board()
		twoCycles(made)
		const was = daysText(20_270_104, 20_270_117)
		assert.include(
			wordsOf(() =>
				made.cycles.edit("c1", "days", was, daysText(20_270_104, 20_270_118), ada(4), "e1"),
			),
			"shares a day with Two",
		)
		made.cycles.edit("c1", "days", was, daysText(20_270_201, 20_270_214), ada(5), "e2")
		assert.deepStrictEqual(
			made.cycles.list().map(({ name, start }) => [name, start]),
			[
				["Two", 20_270_118],
				["One", 20_270_201],
			],
		)
		const line = made.history("cycle", "c1").at(-1)
		made.undo(line?.seq ?? 0, ada(6), "u")
		assert.strictEqual(made.cycles.get("c1")?.start, 20_270_104)
	})

	it("are free again once it is deleted, and it comes back only while they are", () => {
		const made = board()
		twoCycles(made)
		made.cycles.edit("c1", "archived", false, true, ada(4), "a1")
		made.cycles.create({ id: "c3", name: "Again", start: 20_270_110, end: 20_270_112 }, ada(5), "k")
		assert.include(
			wordsOf(() => made.cycles.edit("c1", "archived", true, false, ada(6), "a2")),
			"shares a day with Again",
		)
	})

	it("say where it stands for its reader", () => {
		const cycle = { start: 20_270_104, end: 20_270_117, closed: false }
		assert.deepStrictEqual(
			[20_270_103, 20_270_104, 20_270_117, 20_270_118].map((day) => cycleStands(cycle, day)),
			["coming", "going", "going", "over"],
		)
		assert.strictEqual(cycleStands({ ...cycle, closed: true }, 20_270_110), "closed")
	})
})

describe("an issue in a cycle", () => {
	it("is filtered, grouped and counted by it, and in none once the cycle is deleted", () => {
		const made = board()
		twoCycles(made)
		made.issues.file({ id: "i1", title: "First", cycle: "c2", estimate: 3 }, ada(at(5)), "i1")
		made.issues.file(
			{ id: "i2", title: "Second", cycle: "c1", estimate: 5, status: "done" },
			ada(at(4)),
			"i2",
		)
		made.issues.file({ id: "i3", title: "Third" }, ada(at(6)), "i3")
		const listed = (filter: Parameters<Made["issues"]["list"]>[0]) =>
			made.issues.list(filter, { take: 10, group: "cycle" }).entries.map((issue) => issue.id)
		assert.deepStrictEqual(listed({}), ["i2", "i1", "i3"])
		assert.deepStrictEqual(listed({ cycle: "c1" }), ["i2"])
		assert.deepStrictEqual(listed({ cycle: null }), ["i3"])
		assert.deepStrictEqual(listed({ without: { cycles: ["c1"] } }), ["i1", "i3"])
		assert.deepStrictEqual(
			made.cycles.list().map(({ issues, done, unfinished, points, pointsDone }) => ({
				issues,
				done,
				unfinished,
				points,
				pointsDone,
			})),
			[
				{ issues: 1, done: 1, unfinished: 0, points: 5, pointsDone: 5 },
				{ issues: 1, done: 0, unfinished: 1, points: 3, pointsDone: 0 },
			],
		)
		// the example chart: points finished in each cycle
		assert.deepStrictEqual(
			made
				.ask(
					questionOf({
						view: "lake_issues",
						group: "cycle",
						measure: { sum: "estimate" },
						filters: [
							{ column: "cycle", op: "ne", value: null },
							{ column: "status", op: "eq", value: "done" },
						],
					}),
					at(7),
				)
				.map(({ label, value }) => [label, value]),
			[["c1", 5]],
		)
		made.cycles.edit("c2", "archived", false, true, ada(at(7)), "gone")
		assert.isNull(made.issues.get("i1")?.cycle)
		assert.include(
			wordsOf(() => made.issues.edit("i3", "cycle", null, "c2", ada(at(7)), "no")),
			"it was deleted",
		)
		// put in another, then the delete undone: it is where it was put
		made.issues.edit("i1", "cycle", null, "c1", ada(at(8)), "moved")
		made.cycles.edit("c2", "archived", true, false, ada(at(9)), "back")
		assert.strictEqual(made.issues.get("i1")?.cycle, "c1")
	})

	it("counts as added when it was put in after the first day, by the reader's own midnight", () => {
		const made = board()
		twoCycles(made)
		const put = (id: string, when: number) => {
			made.issues.file({ id, title: id }, ada(1), id)
			made.issues.edit(id, "cycle", null, "c1", ada(when), `${id}:in`)
		}
		put("early", at(3))
		put("first", at(4, 23))
		put("late", at(5, 2))
		put("later", at(9))
		const added = (offset: number) => made.cycles.added("c1", offset).map((each) => each.issue)
		assert.deepStrictEqual(added(0), ["later", "late"])
		// three hours behind UTC, the fourth goes on until three
		assert.deepStrictEqual(added(-180), ["later"])
		made.issues.edit("later", "cycle", "c1", null, ada(at(10)), "out")
		assert.deepStrictEqual(added(0), ["late"])
	})

	it("dates a real return to a cycle by that move, until it is undone", () => {
		const made = board()
		twoCycles(made)
		made.issues.file({ id: "a", title: "A", cycle: "c1" }, ada(at(3)), "a")
		made.issues.edit("a", "cycle", "c1", "c2", ada(at(6)), "out")
		made.issues.edit("a", "cycle", "c2", "c1", ada(at(7)), "back")
		const added = () => made.cycles.added("c1", 0).map((each) => each.at)
		assert.deepStrictEqual(added(), [at(7)])
		const back = made.undoLast(ada(at(8)), at(5), "undo-back")
		const out = made.undoLast(ada(at(9)), at(5), "undo-out")
		assert.strictEqual(made.issues.get("a")?.cycle, "c1")
		assert.deepStrictEqual(added(), [])
		made.undo(out.line ?? 0, ada(at(10)), "redo-out")
		made.undo(back.line ?? 0, ada(at(11)), "redo-back")
		assert.deepStrictEqual(added(), [at(7)])
	})
})

describe("a cycle that is over", () => {
	const setUp = () => {
		const made = board()
		twoCycles(made)
		for (const [id, status] of [
			["done", "done"],
			["open", "todo"],
			["also", "in_progress"],
			["dropped", "canceled"],
		] as const) {
			made.issues.file({ id, title: id, status, cycle: "c1" }, ada(at(4)), id)
		}
		const cycles = () => ["done", "open", "also", "dropped"].map((id) => made.issues.get(id)?.cycle)
		return { made, cycles }
	}

	it("moves its unfinished issues where the person says, and one undo takes them all back", () => {
		const { made, cycles } = setUp()
		made.cycles.close("c1", { _tag: "To", cycle: "c2" }, ada(at(18)), "close")
		assert.deepStrictEqual(cycles(), ["c1", "c2", "c2", "c1"])
		assert.isTrue(made.cycles.get("c1")?.closed)
		assert.include(
			wordsOf(() => made.cycles.close("c1", { _tag: "Stay" }, ada(at(19)), "twice")),
			"closed already",
		)
		assert.strictEqual(
			made.undoLast(ada(at(19)), at(17), "undo").what,
			"your closing of a cycle, with 2 issues moved",
		)
		assert.deepStrictEqual(cycles(), ["c1", "c1", "c1", "c1"])
		assert.isFalse(made.cycles.get("c1")?.closed)
	})

	it("keeps the original late work on undo and the closing day's moves on redo", () => {
		const { made } = setUp()
		made.issues.file({ id: "late", title: "Late", cycle: "c1", estimate: 2 }, ada(at(5)), "late")
		made.cycles.close("c1", { _tag: "To", cycle: "c2" }, ada(at(18)), "close")
		const closed = made.undoLast(ada(at(19)), at(17), "undo")
		assert.deepStrictEqual(made.cycles.added("c1", 0), [{ issue: "late", at: at(5), estimate: 2 }])
		made.undo(closed.line ?? 0, ada(at(20)), "redo")
		assert.strictEqual(made.issues.get("late")?.cycle, "c2")
		assert.deepStrictEqual(made.cycles.added("c2", 0), [])
	})

	it("takes them out of any cycle, or leaves them, as asked", () => {
		const out = setUp()
		out.made.cycles.close("c1", { _tag: "Out" }, ada(at(18)), "close")
		assert.deepStrictEqual(out.cycles(), ["c1", null, null, "c1"])
		const stay = setUp()
		stay.made.cycles.close("c1", { _tag: "Stay" }, ada(at(18)), "close")
		assert.deepStrictEqual(stay.cycles(), ["c1", "c1", "c1", "c1"])
	})

	it("closes all or nothing: a cycle to move to that is gone is refused, and it stays open", () => {
		const { made, cycles } = setUp()
		made.cycles.edit("c2", "archived", false, true, ada(at(17)), "gone")
		assert.include(
			wordsOf(() => made.cycles.close("c1", { _tag: "To", cycle: "c2" }, ada(at(18)), "close")),
			"deleted",
		)
		assert.isFalse(made.cycles.get("c1")?.closed)
		assert.deepStrictEqual(cycles(), ["c1", "c1", "c1", "c1"])
	})
})
