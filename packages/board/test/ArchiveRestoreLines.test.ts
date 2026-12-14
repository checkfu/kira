import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN on a stage: a project's Activity said "Ben archived the project" and never "restored the
// project". Every record a person can archive and restore keeps both as lines of its history, on
// a real board in memory: archived true, then archived false, each by who did it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number): Actor => person(ADA, at)
const ben = (at: number): Actor => person(BEN, at)

/** A board with Ada and Ben, and one record of each kind that can be archived. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.issues.file({ id: "i1", title: "Fix the login" }, ada(2), "c-issue")
	board.projects.create({ id: "p1", title: "Launch" }, ada(2), "c-project")
	board.docs.create({ id: "d1", title: "Plan" }, ada(2), "c-doc")
	board.docs.create({ id: "g1", kind: "design", title: "Home screen" }, ada(2), "c-design")
	board.docs.create({ id: "w1", kind: "whiteboard", title: "Sketches" }, ada(2), "c-whiteboard")
	board.tables.create({ id: "t1", title: "Hires" }, ada(2), "c-table")
	board.tables.addRow({ id: "r1", table: "t1", cells: {} }, ada(2), "c-row")
	board.channels.create({ id: "ch1", title: "launch" }, ada(2), "c-channel")
	board.automations.create({ id: "a1", title: "Weekly notes" }, ada(2), "c-automation")
	return board
}

type Board = ReturnType<typeof seeded>

/** Each kind: its record type in history, and how a person archives or restores one. */
const KINDS: ReadonlyArray<{
	readonly kind: string
	readonly type: string
	readonly id: string
	readonly set: (board: Board, was: boolean, to: boolean, actor: Actor, key: string) => void
}> = [
	{
		kind: "issue",
		type: "issue",
		id: "i1",
		set: (board, was, to, actor, key) => board.issues.edit("i1", "archived", was, to, actor, key),
	},
	{
		kind: "project",
		type: "project",
		id: "p1",
		set: (board, was, to, actor, key) => board.projects.edit("p1", "archived", was, to, actor, key),
	},
	{
		kind: "doc",
		type: "doc",
		id: "d1",
		set: (board, was, to, actor, key) => board.docs.edit("d1", "archived", was, to, actor, key),
	},
	{
		kind: "design",
		type: "doc",
		id: "g1",
		set: (board, was, to, actor, key) => board.docs.edit("g1", "archived", was, to, actor, key),
	},
	{
		kind: "whiteboard",
		type: "doc",
		id: "w1",
		set: (board, was, to, actor, key) => board.docs.edit("w1", "archived", was, to, actor, key),
	},
	{
		kind: "table",
		type: "table",
		id: "t1",
		set: (board, was, to, actor, key) => board.tables.edit("t1", "archived", was, to, actor, key),
	},
	{
		kind: "row",
		type: "row",
		id: "r1",
		set: (board, was, to, actor, key) =>
			board.tables.editRow("r1", "archived", was, to, actor, key),
	},
	{
		kind: "channel",
		type: "channel",
		id: "ch1",
		set: (board, was, to, actor, key) =>
			board.channels.edit("ch1", "archived", was, to, actor, key),
	},
	{
		kind: "automation",
		type: "automation",
		id: "a1",
		set: (board, was, to, actor, key) =>
			board.automations.edit("a1", "archived", was, to, actor, key),
	},
]

/** The record's archive lines, as its history keeps them: who, and archived or restored. */
const archiveLines = (board: Board, type: string, id: string) =>
	board
		.history(type, id)
		.flatMap((line) =>
			line.field === "archived" ? [{ by: line.by, now: line.now, undoes: line.undoes }] : [],
		)

describe("archive and restore, as lines of a record's history", () => {
	for (const { kind, type, id, set } of KINDS) {
		it(`keeps both for a ${kind}: who archived it, and who restored it`, () => {
			const board = seeded()
			// an automation is changed only by the person it runs as: Ada, who made it
			const by = kind === "automation" ? ADA : BEN
			set(board, false, true, person(by, 10), `${kind}-archive`)
			set(board, true, false, ada(20), `${kind}-restore`)
			assert.deepStrictEqual(archiveLines(board, type, id), [
				{ by, now: true, undoes: null },
				{ by: ADA, now: false, undoes: null },
			])
		})
	}

	it("keeps a restore made by Undo, marked as undoing the archive", () => {
		const board = seeded()
		board.projects.edit("p1", "archived", false, true, ben(10), "archive")
		const archived = board.history("project", "p1").find((line) => line.field === "archived")
		assert.isDefined(archived)
		board.undo(archived?.seq ?? 0, ada(20), "undo")
		assert.deepStrictEqual(archiveLines(board, "project", "p1"), [
			{ by: BEN, now: true, undoes: null },
			{ by: ADA, now: false, undoes: archived?.seq ?? 0 },
		])
	})

	it("names a doc's kind on the lines of a person's changes, so a design reads as a design", () => {
		const board = seeded()
		for (const id of ["d1", "g1", "w1"]) {
			board.docs.edit(id, "archived", false, true, ada(10), `${id}-archive`)
			board.docs.edit(id, "archived", true, false, ada(20), `${id}-restore`)
		}
		const kinds = board.undoGroups
			.changes({ by: ADA, from: 10, until: 30 }, ada(40))
			.flatMap((line) => (line.field === "archived" ? [[line.record, line.home?.kind]] : []))
		assert.deepStrictEqual(
			kinds.toSorted((a, b) => a.join().localeCompare(b.join())),
			[
				["d1", "doc"],
				["d1", "doc"],
				["g1", "design"],
				["g1", "design"],
				["w1", "whiteboard"],
				["w1", "whiteboard"],
			],
		)
	})

	it("shows a project's and an issue's restore in the activity their pages draw", () => {
		const board = seeded()
		board.projects.edit("p1", "archived", false, true, ben(10), "p-archive")
		board.projects.edit("p1", "archived", true, false, ada(20), "p-restore")
		board.issues.edit("i1", "archived", false, true, ben(10), "i-archive")
		board.issues.edit("i1", "archived", true, false, ada(20), "i-restore")
		board.docs.edit("d1", "archived", false, true, ben(10), "d-archive")
		board.docs.edit("d1", "archived", true, false, ada(20), "d-restore")
		for (const [type, id] of [
			["project", "p1"],
			["issue", "i1"],
			["doc", "d1"],
		] as const) {
			const lines = board
				.activity(type, id)
				.flatMap((line) => (line.field === "archived" ? [line.now] : []))
			assert.deepStrictEqual(lines, [true, false], type)
		}
	})
})
