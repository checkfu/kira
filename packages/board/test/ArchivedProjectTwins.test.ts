import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1412): with two archived projects of one name, every command naming it said "Rename
// one first", which an archived project can't be, and nothing said its id would do
describe("two archived projects of one name at the door", () => {
	it("are listed by id, and one is restored by its id", () => {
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
		for (let twice = 0; twice < 2; twice += 1) {
			run("ProjectCreate", { name: "Old plans" })
			run("ProjectArchive", { project: "Old plans" })
		}
		const twins = board.projects
			.list({ name: "Old plans", archived: true }, { take: 5 })
			.entries.map((project) => project.id)
		assert.lengthOf(twins, 2)
		const result = answering(() => run("ProjectRestore", { project: "Old plans" }))
		assert.strictEqual(
			Result.isFailure(result) ? result.failure.reason : undefined,
			`2 projects are named Old plans, all archived: ${twins.join(", ")}. Name one by its id.`,
		)
		run("ProjectRestore", { project: twins[0] })
		assert.isFalse(board.projects.get(twins[0] ?? "")?.archived ?? true)
	})
})
