import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { TEMPLATES_A_WORKSPACE } from "../src/IssueTemplates.ts"
import type { NewIssueTemplate } from "../src/IssueTemplates.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Issue templates: a workspace's own short list of issues to start from. Every member reads them and
// may add or remove one, and so may an agent acting for a member. A removal is an archive: a line of
// history, undone like any.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

const board = (sql: Sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 2))
	made.people.join(BOB, "Bob", person(BOB, 3))
	return made
}

const BUG: NewIssueTemplate = {
	id: "t1",
	name: "Bug report",
	title: "Bug: ",
	description: "What happened?\n\nWhat did you expect?",
	priority: "high",
	estimate: 2,
}

describe("issue templates", () => {
	it("are kept for the workspace, oldest first, with their fields as saved", () => {
		const made = board()
		assert.deepStrictEqual(made.issueTemplates.of(), [])
		made.issueTemplates.save({ id: "t0", name: "Chore" }, person(BOB, 5), "k5")
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		const [first, second] = made.issueTemplates.of()
		assert.strictEqual(first?.name, "Bug report")
		assert.strictEqual(first?.priority, "high")
		assert.strictEqual(first?.estimate, 2)
		assert.strictEqual(first?.createdBy, ADA)
		assert.strictEqual(second?.name, "Chore")
	})

	it("saved again with the same key or id change nothing", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		made.issueTemplates.save({ ...BUG, name: "Renamed" }, person(ADA, 5), "k4")
		made.issueTemplates.save({ ...BUG, name: "Renamed" }, person(ADA, 6), "k6")
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.name),
			["Bug report"],
		)
	})

	it("are removed by any member as a line of history, and the removal is undone", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		made.issueTemplates.remove("t1", person(BOB, 6), "r1")
		assert.deepStrictEqual(made.issueTemplates.of(), [])
		const line = made.history("template", "t1").at(-1)
		assert.strictEqual(line?.field, "archived")
		assert.strictEqual(line?.by, BOB)
		made.undo(line?.seq ?? 0, person(ADA, 7), "u1")
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.name),
			["Bug report"],
		)
	})

	it("a removed one is brought back by Restore, as an undo does", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		made.issueTemplates.remove("t1", person(BOB, 6), "r1")
		made.issueTemplates.restore("t1", person(BOB, 7), "re1")
		assert.strictEqual(made.issueTemplates.of().length, 1)
	})

	it("one that is not there, or is removed already, is refused", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		made.issueTemplates.remove("t1", person(BOB, 6), "r1")
		refused("Changed", () => made.issueTemplates.remove("t1", person(BOB, 7), "r2"))
		refused("NotFound", () => made.issueTemplates.remove("none", person(BOB, 8), "r3"))
	})

	it("are kept and removed by an agent acting for a member, as by a member", () => {
		const made = board()
		const agent = actorOf(ADA, CLAUDE, "mcp", 8)
		made.issueTemplates.save({ ...BUG, id: "t2" }, agent, "k9")
		assert.strictEqual(made.issueTemplates.of()[0]?.createdBy, CLAUDE)
		made.issueTemplates.remove("t2", agent, "r9")
		assert.deepStrictEqual(made.issueTemplates.of(), [])
	})

	it("are a few: the live ones are counted, and the most is refused with why", () => {
		const made = board()
		for (let index = 0; index < TEMPLATES_A_WORKSPACE; index++) {
			made.issueTemplates.save(
				{ ...BUG, id: `t${index}`, name: `Bug report ${index}` },
				person(ADA, 10 + index),
				`k${index}`,
			)
		}
		refused("TooMany", () =>
			made.issueTemplates.save({ ...BUG, id: "extra", name: "Extra" }, person(ADA, 99), "kx"),
		)
		// one removed makes room, and a removed one is not counted
		made.issueTemplates.remove("t0", person(ADA, 100), "r0")
		made.issueTemplates.save({ ...BUG, id: "extra", name: "Extra" }, person(ADA, 101), "kx2")
		assert.strictEqual(made.issueTemplates.of().length, TEMPLATES_A_WORKSPACE)
		// and no room is left to bring the removed one back, by Restore or by an undo
		refused("TooMany", () => made.issueTemplates.restore("t0", person(ADA, 102), "re0"))
		const line = made.history("template", "t0").at(-1)
		refused("TooMany", () => made.undo(line?.seq ?? 0, person(ADA, 103), "u0"))
	})

	// SEEN 2026-12-19 (KIR-1221): a second "Bug report" was kept, and the Templates menu listed it twice
	it("have one name each among the live ones: a taken name, in any case, is refused with why", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		refused("NameTaken", () =>
			made.issueTemplates.save({ ...BUG, id: "t2", name: " bug REPORT " }, person(BOB, 5), "k5"),
		)
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.id),
			["t1"],
		)
		// a removed one's name is free, and it is not brought back over the one that took it
		made.issueTemplates.remove("t1", person(ADA, 6), "r1")
		made.issueTemplates.save({ ...BUG, id: "t2" }, person(BOB, 7), "k7")
		refused("NameTaken", () => made.issueTemplates.restore("t1", person(ADA, 8), "re1"))
		const line = made.history("template", "t1").at(-1)
		refused("NameTaken", () => made.undo(line?.seq ?? 0, person(ADA, 9), "u1"))
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.id),
			["t2"],
		)
	})

	it("read past a row that can't be read", () => {
		const sql = memory()
		const made = board(sql)
		made.issueTemplates.save(BUG, person(ADA, 4), "k4")
		made.issueTemplates.save({ ...BUG, id: "t2", name: "Second" }, person(ADA, 5), "k5")
		sql.run("UPDATE issue_templates SET fields = 'not json' WHERE id = 't1'")
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.name),
			["Second"],
		)
	})
})
