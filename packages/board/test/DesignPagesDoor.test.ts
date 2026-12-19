import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { pagesOf } from "../src/Canvas.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

// SEEN (KIR-1318): DesignRenamePage took a name another page had, where DesignAddPage refuses it;
// every page command then named one of the two and the other could not be reached
describe("a design's page renamed at the door", () => {
	it("is refused a name another page has, and may keep its own", () => {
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
		const design = run("DesignCreate", { title: "Probe" }).doc?.id ?? ""
		run("DesignAddPage", { design, name: "Two" })
		const result = answering(() => {
			run("DesignRenamePage", { design, page: "Two", name: "Page 1" })
		})
		assert.strictEqual(
			Result.isFailure(result) ? result.failure.reason : undefined,
			"Probe already has a page named Page 1.",
		)
		const names = () => pagesOf(board.designs.canvas(design)).map((page) => page.name)
		assert.deepStrictEqual(names().toSorted(), ["Page 1", "Two"])
		run("DesignRenamePage", { design, page: "Two", name: "Two" })
		run("DesignRenamePage", { design, page: "Two", name: "Mobile" })
		assert.deepStrictEqual(names().toSorted(), ["Mobile", "Page 1"])
	})
})
