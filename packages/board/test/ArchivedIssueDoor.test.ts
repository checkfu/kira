import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1424): an archived issue named as a parent, a duplicate's original or a message's home
// was "There is no issue like that", though get read it at once
describe("an archived issue named at the door", () => {
	it("is refused by its key with the way back, and a missing one is still not there", () => {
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
		const refused = (command: Parameters<typeof act>[0]["command"], input: unknown) => {
			const result = answering(() => run(command, input))
			return Result.isFailure(result) ? [result.failure.refused, result.failure.reason] : []
		}
		const gone = run("IssueFile", { title: "Old work" }).issue?.key ?? ""
		const issue = run("IssueFile", { title: "New work" }).issue?.key ?? ""
		run("IssueArchive", { issue: gone })
		const archived = ["Archived", `${gone} is archived: restore it first (IssueRestore).`]
		assert.deepStrictEqual(
			[
				refused("IssueFile", { title: "Under it", parent: gone }),
				refused("IssueSetParent", { issue, parent: gone }),
				refused("IssueMarkDuplicate", { issue, of: gone }),
				refused("MessagePost", { issue: gone, body: "Still on?" }),
			],
			[archived, archived, archived, archived],
		)
		assert.strictEqual(refused("IssueSetParent", { issue, parent: "KIR-999" })[0], "NotFound")
	})
})
