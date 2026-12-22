import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { inPlace, placeBefore } from "../src/Milestones.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A project's milestones: made, renamed, moved and deleted with a line of history. An issue holds
// one by id; a milestone that is deleted, or of another project, reads as none, and undoing the
// delete brings it back with its issues.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.projects.create({ id: "p1", title: "Launch" }, ada(2), "pk1")
	made.projects.create({ id: "p2", title: "Web" }, ada(2), "pk2")
	made.issues.file({ id: "a", title: "One", project: "p1" }, ada(3), "i1")
	made.issues.file({ id: "b", title: "Two", project: "p1" }, ada(3), "i2")
	made.issues.file({ id: "c", title: "Loose" }, ada(3), "i3")
	return made
}

const refusedAs = (work: () => void) => {
	try {
		work()
		return "done"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const milestonesOf = (made: ReturnType<typeof board>) =>
	made.milestones.of("p1").map((each) => each.name)

describe("a project's milestones", () => {
	it("files in a live milestone atomically, even on retry", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		const draft = { id: "new", title: "Ship", milestone: "m1", project: "p1" }
		assert.strictEqual(
			refusedAs(() => made.issues.file({ ...draft, project: "p2" }, ada(5), "bad")),
			"NotFound",
		)
		assert.isUndefined(made.issues.get("new"))
		assert.strictEqual(made.issues.file(draft, ada(6), "new").milestone, "m1")
		assert.strictEqual(made.issues.file(draft, ada(6), "new").milestone, "m1")
		assert.strictEqual(made.milestones.of("p1")[0]?.issues, 1)
	})

	it("are made last, each with its day, and kept in order", () => {
		const made = board()
		made.milestones.create(
			{ id: "m1", project: "p1", name: "Alpha", target: 20_270_131 },
			ada(4),
			"m1",
		)
		made.milestones.create({ id: "m2", project: "p1", name: "Beta" }, ada(5), "m2")
		assert.deepStrictEqual(milestonesOf(made), ["Alpha", "Beta"])
		assert.strictEqual(made.milestones.get("m1")?.target, 20_270_131)
		assert.isNull(made.milestones.get("m2")?.target)
		assert.deepStrictEqual(made.milestones.of("p2"), [])
	})

	it("are refused in an archived project as archived, naming it and how to restore it", () => {
		const made = board()
		made.projects.edit("p2", "archived", false, true, ada(4), "arch")
		const said = (work: () => void) => {
			try {
				work()
				return "done"
			} catch (error) {
				return isRefused(error) ? [error.tag, error.message] : String(error)
			}
		}
		const archived = ["Archived", "Web is archived: restore it first."]
		assert.deepStrictEqual(
			said(() => made.milestones.create({ id: "m1", project: "p2", name: "M1" }, ada(5), "m1")),
			archived,
		)
		assert.deepStrictEqual(
			said(() => made.issues.file({ id: "d", title: "Late", project: "p2" }, ada(6), "i4")),
			archived,
		)
		assert.deepStrictEqual(
			said(() =>
				made.milestones.create({ id: "m2", project: "nope", name: "M2" }, ada(7), "m2"),
			)[0],
			"NotFound",
		)
	})

	it("have a name free among the project's live ones, and a project that exists", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		assert.strictEqual(
			refusedAs(() =>
				made.milestones.create({ id: "m2", project: "p1", name: "ALPHA" }, ada(5), "m2"),
			),
			"NameTaken",
		)
		made.milestones.create({ id: "m3", project: "p2", name: "Alpha" }, ada(6), "m3")
		assert.strictEqual(
			refusedAs(() =>
				made.milestones.create({ id: "m4", project: "nope", name: "X" }, ada(7), "m4"),
			),
			"NotFound",
		)
	})

	it("are renamed, moved to another day, and deleted with a line of history each", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.milestones.edit("m1", "name", "Alpha", "First", ada(5), "e1")
		made.milestones.edit("m1", "target", null, 20_270_201, ada(6), "e2")
		made.milestones.edit("m1", "archived", false, true, ada(7), "e3")
		assert.deepStrictEqual(milestonesOf(made), [])
		assert.deepStrictEqual(
			made.history("milestone", "m1").map((line) => line.field),
			["created", "name", "target", "archived"],
		)
	})

	it("are put before another or last, kept in that order, and an undo puts one back", () => {
		const made = board()
		for (const [at, name] of ["Alpha", "Beta", "Gamma"].entries()) {
			made.milestones.create({ id: `m${at}`, project: "p1", name }, ada(4 + at), name)
		}
		const move = (id: string, before: string | null, key: string) => {
			const was = made.milestones.get(id)?.position ?? ""
			const to = placeBefore(made.milestones.of("p1"), id, before) ?? ""
			made.milestones.edit(id, "position", was, to, ada(9), key)
		}
		move("m2", "m0", "to the top")
		assert.deepStrictEqual(milestonesOf(made), ["Gamma", "Alpha", "Beta"])
		move("m0", null, "to the end")
		assert.deepStrictEqual(milestonesOf(made), ["Gamma", "Beta", "Alpha"])
		move("m0", "m1", "between")
		assert.deepStrictEqual(milestonesOf(made), ["Gamma", "Alpha", "Beta"])
		// the page's own order is the board's
		assert.deepStrictEqual(
			made.milestones.of("p1").toReversed().toSorted(inPlace),
			made.milestones.of("p1"),
		)
		const line = made.history("milestone", "m2").find((each) => each.field === "position")
		made.undo(line?.seq ?? 0, ada(10), "u")
		assert.deepStrictEqual(milestonesOf(made), ["Alpha", "Beta", "Gamma"])
		// before one that is not there: no place
		assert.isUndefined(placeBefore(made.milestones.of("p1"), "m0", "gone"))
	})
})

describe("an issue's milestone", () => {
	it("is one of its own project's, read back by get and lists, and counted in its progress", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.issues.edit("a", "milestone", null, "m1", ada(5), "e1")
		made.issues.edit("b", "milestone", null, "m1", ada(6), "e2")
		made.issues.edit("b", "status", made.issues.get("b")?.status ?? "backlog", "done", ada(7), "e3")
		assert.strictEqual(made.issues.get("a")?.milestone, "m1")
		assert.deepStrictEqual(
			made.issues
				.list({ milestone: "m1" }, { order: "oldest", take: 9 })
				.entries.map((each) => each.id),
			["a", "b"],
		)
		assert.deepStrictEqual(
			made.milestones.of("p1").map((each) => [each.issues, each.done]),
			[[2, 1]],
		)
	})

	it("cannot be one of another project's, or of an issue in no project", () => {
		const made = board()
		made.milestones.create({ id: "m2", project: "p2", name: "Web" }, ada(4), "m2")
		assert.strictEqual(
			refusedAs(() => made.issues.edit("a", "milestone", null, "m2", ada(5), "e1")),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => made.issues.edit("c", "milestone", null, "m2", ada(5), "e2")),
			"NotFound",
		)
	})

	it("reads as none once its milestone is deleted, and is back when the delete is undone", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.issues.edit("a", "milestone", null, "m1", ada(5), "e1")
		made.milestones.edit("m1", "archived", false, true, ada(6), "e2")
		assert.isNull(made.issues.get("a")?.milestone)
		assert.deepStrictEqual(made.issues.list({ milestone: "m1" }, { take: 9 }).entries, [])
		const line = made.history("milestone", "m1").find((each) => each.field === "archived")
		made.undo(line?.seq ?? 0, ada(7), "u1")
		assert.strictEqual(made.issues.get("a")?.milestone, "m1")
	})

	it("reads as none when the issue moves to another project, and can be set again there", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.milestones.create({ id: "m2", project: "p2", name: "Web" }, ada(4), "m2")
		made.issues.edit("a", "milestone", null, "m1", ada(5), "e1")
		made.issues.edit("a", "project", "p1", "p2", ada(6), "e2")
		assert.isNull(made.issues.get("a")?.milestone)
		made.issues.edit("a", "milestone", null, "m2", ada(7), "e3")
		assert.strictEqual(made.issues.get("a")?.milestone, "m2")
	})

	it("left behind by a move is cleared as a change of its own, so undoing every change gives it back", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		const from = made.records.lastLine()
		made.issues.edit("a", "milestone", null, "m1", ada(5), "e1")
		made.issues.edit("a", "project", "p1", null, ada(6), "e2")
		// shown as none: setting none clears what the move left behind, with a line of its own
		made.issues.edit("a", "milestone", null, null, ada(7), "e3")
		const lines = (made.backup().tables["changes"] ?? [])
			.map((line) => Number(line["seq"]))
			.filter((seq) => seq > from)
			.toReversed()
		for (const seq of lines) {
			made.undo(seq, ada(8), `u${seq}`)
		}
		assert.strictEqual(made.issues.get("a")?.project, "p1")
		assert.isNull(made.issues.get("a")?.milestone)
		assert.strictEqual(
			made.backup().tables["issues"]?.find((row) => row["id"] === "a")?.["milestone"],
			null,
		)
	})

	it("is kept out of a list, or in it, by the filter, none included", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.issues.edit("a", "milestone", null, "m1", ada(5), "e1")
		const ids = (filter: Parameters<typeof made.issues.list>[0]) =>
			made.issues.list(filter, { order: "oldest", take: 9 }).entries.map((each) => each.id)
		assert.deepStrictEqual(ids({ milestone: "m1" }), ["a"])
		assert.deepStrictEqual(ids({ milestone: null }), ["b", "c"])
		assert.deepStrictEqual(ids({ without: { milestones: ["m1"] } }), ["b", "c"])
		assert.deepStrictEqual(ids({ without: { milestones: [null] } }), ["a"])
	})

	it("groups a list by milestone in the project's order, those with none last", () => {
		const made = board()
		made.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, ada(4), "m1")
		made.milestones.create({ id: "m2", project: "p1", name: "Beta" }, ada(4), "m2")
		made.issues.edit("a", "milestone", null, "m2", ada(5), "e1")
		made.issues.edit("b", "milestone", null, "m1", ada(6), "e2")
		const order = made.issues
			.list({}, { order: "oldest", group: "milestone", take: 9 })
			.entries.map((each) => each.id)
		assert.deepStrictEqual(order, ["b", "a", "c"])
	})
})
