import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { ADDED_WITH } from "../src/Records.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What one press changed goes back as one, and comes again as one: an undo that wrote several lines
// names one of them, and undoing that line (⌘⇧Z) takes them all.

const ADA = "ada@example.com"
const BEN = "ben@example.com"

const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	let at = 100
	let undid: number | undefined
	return {
		board,
		undo: () => {
			at += 1
			const done = board.undoLast(person(ADA, at), 10, `undo-${at}`)
			undid = done.line
			return done
		},
		/** ⌘⇧Z: undoes the line the last undo named */
		redo: () => {
			at += 1
			assert.isDefined(undid, "the undo named no line to redo")
			return board.undo(undid ?? 0, person(ADA, at), `redo-${at}`)
		},
	}
}

describe("a doc's move", () => {
	const TOP_A = { home: null, project: "a" }
	const placed = () => {
		const made = seeded()
		const { docs, projects } = made.board
		projects.create({ id: "a", title: "Apollo" }, person(ADA, 2), "p-a")
		projects.create({ id: "b", title: "Boreas" }, person(ADA, 2), "p-b")
		docs.create({ id: "over", title: "Over", project: "b" }, person(ADA, 3), "d-over")
		docs.create({ id: "d", title: "Plan", project: "a" }, person(ADA, 3), "d-d")
		const place = () => ({ home: docs.get("d")?.home, project: docs.get("d")?.project })
		return { ...made, place }
	}

	it("lands on one of its two places at every undo and redo, between any two", () => {
		const places = [
			TOP_A,
			{ home: null, project: "b" },
			{ home: null, project: null },
			{ home: "doc:over", project: "b" },
		]
		for (const from of places) {
			for (const to of places.filter((each) => each !== from)) {
				const { board, undo, redo, place } = placed()
				if (from !== TOP_A) {
					board.docs.move("d", TOP_A, from, person(ADA, 4), "first")
				}
				board.docs.move("d", from, to, person(ADA, 11), "move")
				const said = JSON.stringify([from, to])
				for (const [step, expected] of [
					[undo, from],
					[redo, to],
					[undo, from],
					[redo, to],
				] as const) {
					step()
					assert.deepStrictEqual(place(), expected, said)
				}
			}
		}
	})

	it("goes back whole from either of its lines, and one asked again does nothing more", () => {
		for (const field of ["home", "project"]) {
			const { board, place } = placed()
			board.docs.move("d", TOP_A, { home: "doc:over", project: null }, person(ADA, 11), "move")
			const line = board.history("doc", "d").find((each) => each.field === field)
			const done = board.undo(line?.seq ?? 0, person(ADA, 12), "u")
			assert.deepStrictEqual(place(), TOP_A, field)
			assert.strictEqual(board.undo(line?.seq ?? 0, person(ADA, 13), "u").line, done.line)
			assert.deepStrictEqual(place(), TOP_A, field)
		}
	})

	it("keeps both parts of another person's move to the same place after an undo", () => {
		const { board, undo, place } = placed()
		const nested = { home: "doc:over", project: null }
		board.docs.move("d", TOP_A, nested, person(ADA, 11), "move")
		const change = board.lastLine()
		undo()
		board.docs.move("d", TOP_A, nested, person(BEN, 102), "later")
		const latest = board.lastLine()
		assert.throws(() => board.undo(change, person(ADA, 103), "again"), "undone already")
		assert.deepStrictEqual(place(), { home: "doc:over", project: "b" })
		assert.strictEqual(board.lastLine(), latest)
	})

	it("is redone whole or not at all", () => {
		const { board, undo, redo, place } = placed()
		board.docs.move("d", TOP_A, { home: "doc:over", project: null }, person(ADA, 11), "move")
		undo()
		board.docs.edit("over", "archived", false, true, person(BEN, 90), "gone")
		assert.throws(() => redo())
		assert.deepStrictEqual(place(), TOP_A)
	})

	const under = { home: "doc:over", project: null }
	const group = { by: ADA, from: 10, until: 20 }

	it("leaves a blocked move whole in a group preview, undo and retry while undoing other edits", () => {
		const { board, place } = placed()
		board.docs.move("d", TOP_A, under, person(ADA, 4), "first")
		board.docs.edit("d", "title", "Plan", "New", person(ADA, 10), "rename")
		board.docs.move("d", under, TOP_A, person(ADA, 11), "move")
		const before = board.undoGroups.plan(group, person(ADA, 20))
		assert.strictEqual(before.run.undone, 3)
		board.docs.edit("over", "archived", false, true, person(BEN, 21), "gone")
		assert.throws(() => board.undoGroups.run(before, person(ADA, 22), "undo"), "Review")
		const preview = board.undoGroups.plan(group, person(ADA, 23))
		assert.deepStrictEqual(
			preview.run.lines.map((line) => line.outcome),
			["cannot", "cannot", "reverted"],
		)
		assert.deepStrictEqual(place(), TOP_A)
		assert.strictEqual(board.docs.get("d")?.title, "New")
		const result = board.undoGroups.run(preview, person(ADA, 24), "undo")
		assert.deepStrictEqual(result, preview.run)
		assert.deepStrictEqual(place(), TOP_A)
		assert.strictEqual(board.docs.get("d")?.title, "Plan")
		board.docs.edit("over", "archived", true, false, person(BEN, 25), "back")
		assert.deepStrictEqual(board.undoGroups.run(preview, person(ADA, 26), "undo"), result)
		assert.deepStrictEqual(place(), TOP_A)
	})

	it("keeps the move linked on a group redo when the destination has since gone", () => {
		const { board, place } = placed()
		board.docs.move("d", TOP_A, under, person(ADA, 11), "move")
		const plan = board.undoGroups.plan(group, person(ADA, 20))
		assert.strictEqual(board.undoGroups.run(plan, person(ADA, 21), "undo").undone, 2)
		assert.deepStrictEqual(place(), TOP_A)
		board.docs.edit("over", "archived", false, true, person(BEN, 22), "gone")
		const redo = { undo: "undo" }
		assert.strictEqual(board.undoGroups.plan(redo, person(ADA, 23)).run.left, 2)
		assert.strictEqual(board.undoGroups.run(redo, person(ADA, 24), "redo").left, 2)
		assert.deepStrictEqual(place(), TOP_A)
		board.docs.edit("over", "archived", true, false, person(BEN, 25), "back")
		assert.strictEqual(board.undoGroups.run(redo, person(ADA, 26), "again").undone, 2)
		assert.deepStrictEqual(place(), { ...under, project: "b" })
		board.undo(board.lastLine(), person(ADA, 27), "single")
		assert.deepStrictEqual(place(), TOP_A)
	})

	it("recognizes a move in a group undo written with separate keys before moves stayed linked", () => {
		const { board, place } = placed()
		board.docs.move("d", TOP_A, under, person(ADA, 11), "move")
		const key = JSON.stringify(["group", ADA, "old"])
		for (const { seq } of board.undoGroups.plan(group, person(ADA, 20)).run.lines) {
			board.records.undo(seq, person(ADA, 21), `${key}:${seq}`)
		}
		board.docs.edit("over", "archived", false, true, person(BEN, 22), "gone")
		assert.strictEqual(board.undoGroups.run({ undo: "old" }, person(ADA, 23), "redo").left, 2)
		assert.deepStrictEqual(place(), TOP_A)
	})

	it("skips a linked move split by a group boundary but keeps separate edits independent", () => {
		for (const linked of [true, false]) {
			const { board, place } = placed()
			board.docs.edit("d", "project", "a", null, person(ADA, 9), "first")
			board.docs.edit(
				"d",
				"home",
				null,
				under.home,
				person(ADA, 10),
				linked ? `first${ADDED_WITH}1` : "second",
			)
			const plan = board.undoGroups.plan(group, person(ADA, 20))
			assert.lengthOf(plan.run.lines, 1)
			assert.strictEqual(board.undoGroups.run(plan, person(ADA, 21), "undo").undone, linked ? 0 : 1)
			assert.deepStrictEqual(
				place(),
				linked ? { ...under, project: "b" } : { home: null, project: null },
			)
		}
	})
})

describe("a change to several issues at once", () => {
	const changed = () => {
		const made = seeded()
		const { issues } = made.board
		const ids = ["i1", "i2", "i3"]
		for (const id of ids) {
			issues.file({ id, title: id }, person(ADA, 2), `f-${id}`)
		}
		ids.forEach((id, at) =>
			issues.edit(
				id,
				"priority",
				"none",
				"high",
				person(ADA, 11),
				at === 0 ? "bulk" : `bulk${ADDED_WITH}${at}`,
			),
		)
		return { ...made, issues, all: () => ids.map((id) => issues.get(id)?.priority) }
	}

	it("comes again whole with one redo, and goes again with one undo", () => {
		const { undo, redo, all } = changed()
		for (const [step, expected] of [
			[undo, "none"],
			[redo, "high"],
			[undo, "none"],
			[redo, "high"],
		] as const) {
			step()
			assert.deepStrictEqual(all(), [expected, expected, expected])
		}
	})

	it("is taken back on one issue alone from that issue's own activity", () => {
		const { board, all } = changed()
		const line = board.history("issue", "i2").find((each) => each.field === "priority")
		board.undo(line?.seq ?? 0, person(ADA, 12), "u")
		assert.deepStrictEqual(all(), ["high", "none", "high"])
	})

	// the first line it would write is refused, so nothing stands under the undo's own key
	it("is one undo when it is sent again, though one issue has changed since", () => {
		const { board, issues, all } = changed()
		issues.edit("i3", "priority", "high", "low", person(BEN, 20), "ben")
		const first = board.undoLast(person(ADA, 30), 1, "u")
		assert.deepStrictEqual(all(), ["none", "none", "low"])
		assert.strictEqual(board.undoLast(person(ADA, 31), 1, "u").line, first.line)
		assert.deepStrictEqual(
			["i1", "i2", "i3"].map((id) => issues.get(id)?.archived),
			[false, false, false],
		)
		board.undo(first.line ?? 0, person(ADA, 32), "r")
		assert.deepStrictEqual(all(), ["high", "high", "low"])
	})
})

describe("rows added together", () => {
	const shown = ({ board }: ReturnType<typeof seeded>) =>
		board.tables.rows("t", { take: 10 }).rows.length
	const table = () => {
		const made = seeded()
		made.board.tables.create({ id: "t", title: "Tasks" }, person(ADA, 2), "t")
		made.board.tables.addField(
			"t",
			{ id: "f", name: "Name", kind: "text" },
			person(ADA, 3),
			"field",
		)
		return made
	}

	it("all come again with one redo, whether a command added them or a paste", () => {
		const added = table()
		added.board.tables.addRows(
			"t",
			["a", "b", "c"].map((id) => ({ id, cells: { f: id } })),
			person(ADA, 11),
			"add",
		)
		const pasted = table()
		const { imports, tables } = pasted.board
		imports.start("i", "table-rows", person(ADA, 11), undefined, "t")
		imports.confirm("i", {}, [], person(ADA, 11))
		tables.addBatch("i", "t", 0, [{ f: "a" }, { f: "b" }], person(ADA, 12))
		tables.addBatch("i", "t", 1, [{ f: "c" }], person(ADA, 13))
		for (const made of [added, pasted]) {
			for (const [step, expected] of [
				[made.undo, 0],
				[made.redo, 3],
				[made.undo, 0],
			] as const) {
				step()
				assert.strictEqual(shown(made), expected)
			}
		}
	})
})

describe("an issue filed with a milestone", () => {
	it("goes and comes by the same steps", () => {
		const made = seeded()
		const { board } = made
		board.projects.create({ id: "p", title: "Apollo" }, person(ADA, 2), "p")
		board.milestones.create({ id: "m", project: "p", name: "Beta" }, person(ADA, 3), "m")
		board.issues.file(
			{ id: "i", title: "Ship", project: "p", milestone: "m" },
			person(ADA, 11),
			"file",
		)
		const now = () => [board.issues.get("i")?.milestone, board.issues.get("i")?.archived]
		made.undo()
		assert.deepStrictEqual(now(), [null, false])
		made.undo()
		assert.deepStrictEqual(now(), [null, true])
		made.redo()
		assert.deepStrictEqual(now(), [null, false])
	})
})
