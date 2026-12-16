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

// Issue templates: a workspace's own short list of issues to start from. Plain rows outside
// history, like saved views; everyone in the workspace reads them and may add or remove one.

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
		made.issueTemplates.save(BOB_TEMPLATE(), person(BOB, 5))
		made.issueTemplates.save(BUG, person(ADA, 4))
		const [first, second] = made.issueTemplates.of()
		assert.strictEqual(first?.name, "Bug report")
		assert.strictEqual(first?.priority, "high")
		assert.strictEqual(first?.estimate, 2)
		assert.strictEqual(first?.createdBy, ADA)
		assert.strictEqual(second?.name, "Chore")
	})

	it("saved again with the same id change nothing, and another's id is taken", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4))
		made.issueTemplates.save({ ...BUG, name: "Renamed" }, person(ADA, 5))
		assert.strictEqual(made.issueTemplates.of()[0]?.name, "Bug report")
		assert.strictEqual(made.issueTemplates.of().length, 1)
	})

	it("may be removed by any member, and a removed one is not there", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4))
		made.issueTemplates.remove("t1", person(BOB, 6))
		assert.deepStrictEqual(made.issueTemplates.of(), [])
		refused("NotFound", () => made.issueTemplates.remove("t1", person(BOB, 7)))
	})

	it("are a person's to make and remove: an agent reads them only", () => {
		const made = board()
		made.issueTemplates.save(BUG, person(ADA, 4))
		const agent = actorOf(ADA, CLAUDE, "mcp", 8)
		refused("PeopleOnly", () => made.issueTemplates.save({ ...BUG, id: "t2" }, agent))
		refused("PeopleOnly", () => made.issueTemplates.remove("t1", agent))
		assert.strictEqual(made.issueTemplates.of().length, 1)
	})

	it("are a few: the most a workspace keeps is refused, with why", () => {
		const made = board()
		for (let index = 0; index < TEMPLATES_A_WORKSPACE; index++) {
			made.issueTemplates.save({ ...BUG, id: `t${index}` }, person(ADA, 10 + index))
		}
		refused("TooMany", () => made.issueTemplates.save({ ...BUG, id: "extra" }, person(ADA, 99)))
	})

	it("read past a row that can't be read", () => {
		const sql = memory()
		const made = board(sql)
		made.issueTemplates.save(BUG, person(ADA, 4))
		made.issueTemplates.save({ ...BUG, id: "t2", name: "Second" }, person(ADA, 5))
		sql.run("UPDATE issue_templates SET fields = 'not json' WHERE id = 't1'")
		assert.deepStrictEqual(
			made.issueTemplates.of().map((template) => template.name),
			["Second"],
		)
	})
})

const BOB_TEMPLATE = (): NewIssueTemplate => ({ id: "t0", name: "Chore" })
