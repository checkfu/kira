import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A parent's sub-issues in the order people put them in: its own order, apart from the one everyone
// shares in All, which a move among them never touches.

const ADA = "ada@example.com"

/** Two parents, p and q, with three children each, and three issues under neither. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	let at = 10
	const file = (id: string, parent?: string) =>
		made.issues.file(
			{ id, title: id, ...(parent === undefined ? {} : { parent }) },
			person(ADA, at++),
			`k-${id}`,
		)
	file("p")
	file("q")
	for (const id of ["a", "b", "c"]) {
		file(id, "p")
	}
	for (const id of ["x", "y", "z"]) {
		file(id, "q")
	}
	for (const id of ["o1", "o2", "o3"]) {
		file(id)
	}
	return made
}

type Made = ReturnType<typeof board>
const under = (made: Made, parent: string) => made.issues.subIssuesOf(parent).map((each) => each.id)
const manual = (made: Made) =>
	made.issues.list({}, { order: "manual", take: 100 }).entries.map((each) => each.id)
const tagOf = (work: () => unknown) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "no refusal"
}

describe("a parent's sub-issues in the order they are put in", () => {
	it("start in the order they were filed", () => {
		assert.deepStrictEqual(under(board(), "p"), ["a", "b", "c"])
	})

	it("put one before another, or last, and keep the rest as they stood", () => {
		const made = board()
		made.issues.reorder("c", "a", "p")
		assert.deepStrictEqual(under(made, "p"), ["c", "a", "b"])
		made.issues.reorder("c", null, "p")
		assert.deepStrictEqual(under(made, "p"), ["a", "b", "c"])
		made.issues.reorder("a", "c", "p")
		assert.deepStrictEqual(under(made, "p"), ["b", "a", "c"])
		// put where it already is, nothing moves
		made.issues.reorder("a", "c", "p")
		assert.deepStrictEqual(under(made, "p"), ["b", "a", "c"])
	})

	it("leave another parent's, and every issue that is not a sibling, as they were in All", () => {
		const made = board()
		const others = (ids: ReadonlyArray<string>) => ids.filter((id) => !["a", "b", "c"].includes(id))
		const before = manual(made)
		const beforeQ = under(made, "q")
		made.issues.reorder("c", "a", "p")
		made.issues.reorder("b", null, "p")
		assert.deepStrictEqual(others(manual(made)), others(before))
		// and the siblings keep their own places in All: none was given one
		assert.deepStrictEqual(manual(made), before)
		assert.deepStrictEqual(under(made, "q"), beforeQ)
	})

	it("hold when a move is made in All, which gives every issue a place", () => {
		const made = board()
		made.issues.reorder("c", "a", "p")
		made.issues.reorder("o1", "o3")
		assert.deepStrictEqual(under(made, "p"), ["c", "a", "b"])
		assert.deepStrictEqual(under(made, "q"), ["x", "y", "z"])
	})

	it("put one filed later after the rest", () => {
		const made = board()
		made.issues.reorder("c", "a", "p")
		made.issues.file({ id: "d", title: "d", parent: "p" }, person(ADA, 99), "k-d")
		assert.deepStrictEqual(under(made, "p"), ["c", "a", "b", "d"])
	})

	it("refuse what is not under that parent, and an issue before itself changes nothing", () => {
		const made = board()
		assert.strictEqual(
			tagOf(() => made.issues.reorder("x", "a", "p")),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => made.issues.reorder("a", "x", "p")),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => made.issues.reorder("o1", null, "p")),
			"BadInput",
		)
		assert.strictEqual(
			tagOf(() => made.issues.reorder("a", null, "nope")),
			"NotFound",
		)
		made.issues.reorder("b", "b", "p")
		assert.deepStrictEqual(under(made, "p"), ["a", "b", "c"])
	})

	it("one put under another parent goes last there, not where it stood under the first", () => {
		const made = board()
		made.issues.reorder("c", "a", "p")
		made.issues.reorder("z", "x", "q")
		made.issues.edit("c", "parent", "p", "q", person(ADA, 200), "k-move")
		assert.deepStrictEqual(under(made, "q"), ["z", "x", "y", "c"])
	})
})
