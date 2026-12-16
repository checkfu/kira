import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { membersOf } from "../src/Projects.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-666: a project has people in it beside its lead: a plain list, with no rule about who may act.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = (at: number) => person(ADA, at)

const made = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	return board
}

describe("a project's members", () => {
	it("begin as none, are set as a list of people, and undo like any change", () => {
		const { projects, history, undo } = made()
		assert.deepStrictEqual(membersOf(projects.get("p1")?.members), [])
		projects.edit("p1", "members", null, `${ADA} ${BEN}`, ada(3), "m1")
		assert.deepStrictEqual(membersOf(projects.get("p1")?.members), [ADA, BEN])
		const line = history("project", "p1").find(({ field }) => field === "members")
		assert.isDefined(line)
		undo(line?.seq ?? 0, ada(4), "undo-members")
		assert.deepStrictEqual(membersOf(projects.get("p1")?.members), [])
	})

	it("are people who are here, each once", () => {
		const { projects } = made()
		assert.throws(() =>
			projects.edit("p1", "members", null, `${ADA} nobody@example.com`, ada(3), "m1"),
		)
		assert.throws(() => projects.edit("p1", "members", null, `${ADA} ${ADA}`, ada(3), "m2"))
		assert.deepStrictEqual(membersOf(projects.get("p1")?.members), [])
	})

	it("are in the list of projects, for its avatars", () => {
		const { projects } = made()
		projects.edit("p1", "members", null, BEN, ada(3), "m1")
		assert.deepStrictEqual(membersOf(projects.list({}, { take: 10 }).entries[0]?.members), [BEN])
	})

	it("drop a person who left when read, and the list is not rewritten", () => {
		const board = made()
		board.projects.edit("p1", "members", null, `${ADA} ${BEN}`, ada(3), "m1")
		board.people.remove(BEN, ada(4))
		assert.deepStrictEqual(membersOf(board.projects.get("p1")?.members), [ADA])
		// the page saw one, and takes another out: the stored list had the one who left too
		board.projects.edit("p1", "members", ADA, null, ada(5), "m2")
		assert.deepStrictEqual(membersOf(board.projects.get("p1")?.members), [])
	})

	it("filter the issue list: only issues of projects a person is in", () => {
		const board = made()
		board.projects.create({ id: "p2", title: "Mobile" }, ada(2), "p2")
		board.projects.edit("p1", "members", null, BEN, ada(3), "m1")
		board.issues.file({ id: "i1", title: "In web", project: "p1" }, ada(4), "i1")
		board.issues.file({ id: "i2", title: "In mobile", project: "p2" }, ada(5), "i2")
		board.issues.file({ id: "i3", title: "In none" }, ada(6), "i3")
		const titles = (projectMember: string) =>
			board.issues.list({ projectMember }, { take: 10 }).entries.map((issue) => issue.title)
		assert.deepStrictEqual(titles(BEN), ["In web"])
		assert.deepStrictEqual(titles(ADA), [])
	})
})
