import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1258): a title sent with a line break or a tab was kept so, and an issue's page headed
// it on two lines where lists and the tab read one. A title is one line, as its own field makes it.
describe("a title sent through the door", () => {
	it("is one line: a line break or tab is a space, for issues, projects and docs", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act } = makeDoor(board, false)
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)

		const filed = run("IssueFile", { title: "Line one\nLine two\n" })
		const key = filed.issue?.key ?? ""
		assert.strictEqual(filed.issue?.title, "Line one Line two")
		assert.strictEqual(
			run("IssueRename", { issue: key, title: "Tab\there" }).issue?.title,
			"Tab here",
		)

		run("ProjectCreate", { name: "Two\r\n  lines" })
		assert.deepStrictEqual(
			board.projects.list({}, { take: 10 }).entries.map((project) => project.title),
			["Two lines"],
		)
		run("ProjectRename", { project: "Two lines", name: "Three\tlines" })
		assert.deepStrictEqual(
			board.projects.list({}, { take: 10 }).entries.map((project) => project.title),
			["Three lines"],
		)

		const doc = run("DocCreate", { title: "Doc\nline" }).doc?.id ?? ""
		assert.strictEqual(board.docs.get(doc)?.title, "Doc line")
		run("DocRename", { doc, title: "a\tb" })
		assert.strictEqual(board.docs.get(doc)?.title, "a b")
	})

	// SEEN (KIR-1344): a bell, a right-to-left override and a zero-width space were kept in a title,
	// and the override reorders how the rest of it reads in every list
	it("leaves out control characters, bidi overrides and zero-width spaces", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act } = makeDoor(board, false)
		const filed = act(
			{ command: "IssueFile", input: { title: "Ship\u0007 it\u202e now\u200b" }, key: "k1" },
			call,
		)
		assert.strictEqual(filed.issue?.title, "Ship it now")
	})

	// SEEN (KIR-1451): a label's, a milestone's or a column's name kept its line break, and the page
	// drew it on one line, so the name as drawn was not found and a second label was made beside it
	it("is one line for a label's, a milestone's and a column's name, and found as it is drawn", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act } = makeDoor(board, false)
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)

		run("LabelCreate", { name: "A\nB" })
		assert.deepStrictEqual(
			board.labels.list().map((label) => label.name),
			["A B"],
		)
		const again = answering(() => run("LabelCreate", { name: "A B" }))
		assert.strictEqual(Result.isFailure(again) ? again.failure.refused : "made", "NameTaken")
		assert.deepStrictEqual(
			run("IssueFile", { title: "Labelled", labels: ["A\tB"] }).issue?.labels,
			["A B"],
		)

		run("ProjectCreate", { name: "Launch" })
		const project = board.projects.list({}, { take: 10 }).entries[0]?.id ?? ""
		run("MilestoneCreate", { project: "Launch", name: "Beta\none" })
		assert.deepStrictEqual(
			board.milestones.of(project).map((milestone) => milestone.name),
			["Beta one"],
		)
		run("MilestoneEdit", { project: "Launch", milestone: "Beta one", name: "Beta\ttwo" })
		assert.deepStrictEqual(
			board.milestones.of(project).map((milestone) => milestone.name),
			["Beta two"],
		)

		const table = run("TableCreate", { title: "Kinds" }).table?.id ?? ""
		const added = run("TableAddColumn", { table, name: "Col\nnl", kind: "text" })
		assert.deepStrictEqual(
			added.table?.columns.map((column) => column.name),
			["Name", "Col nl"],
		)
		const row = run("RowAdd", { table, rows: [{ "Col nl": "x" }] }).rows?.[0]
		assert.isDefined(row)
	})
})
