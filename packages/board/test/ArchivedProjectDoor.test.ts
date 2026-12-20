import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const ARCHIVED = "Old plans is archived: restore it first (ProjectRestore)."

// SEEN (KIR-1367, KIR-1336): with a project archived, an issue put in it was refused by its name,
// a doc, design or whiteboard "There's no such project.", an automation "That isn't here", and a
// table was made in it without a word
describe("something put into an archived project at the door", () => {
	it("is refused with the one sentence, whatever it is", () => {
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
		const refusedBy = (command: Parameters<typeof act>[0]["command"], input: unknown) => {
			const result = answering(() => run(command, input))
			return Result.isFailure(result) ? result.failure.reason : undefined
		}
		run("ProjectCreate", { name: "Old plans" })
		const issue = run("IssueFile", { title: "Fix the login" }).issue?.key ?? ""
		const doc = run("DocCreate", { title: "Notes" }).doc?.id ?? ""
		run("ProjectArchive", { project: "Old plans" })
		const project = "Old plans"
		assert.deepStrictEqual(
			[
				refusedBy("IssueSetProject", { issue, project }),
				refusedBy("DocCreate", { title: "Spec", project }),
				refusedBy("DocSetProject", { doc, project }),
				refusedBy("DesignCreate", { title: "Screens", project }),
				refusedBy("WhiteboardCreate", { title: "Flow", project }),
				refusedBy("TableCreate", { title: "Leads", project }),
			],
			Array.from({ length: 6 }, () => ARCHIVED),
		)
		const id =
			board.projects.list({ text: project, archived: true }, { take: 1 }).entries[0]?.id ?? ""
		board.channels.create({ id: "ch", title: "launch" }, person(ADA, 5), "c-ch")
		const reasonOf = (work: () => void) => {
			const result = answering(work)
			return Result.isFailure(result) ? result.failure.reason : undefined
		}
		assert.deepStrictEqual(
			[
				reasonOf(() => board.channels.edit("ch", "project", null, id, person(ADA, 5), "e-ch")),
				reasonOf(() =>
					board.automations.create(
						{ id: "au", title: "Weekly", project: id },
						person(ADA, 5),
						"c-au",
					),
				),
			],
			[ARCHIVED, ARCHIVED],
		)
	})
})
