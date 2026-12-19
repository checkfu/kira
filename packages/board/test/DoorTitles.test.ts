import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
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
})
