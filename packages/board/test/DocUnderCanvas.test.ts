import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`

/** The words a refusal gave, or undefined for an answer. */
const refusedBy = (work: () => void): string | undefined => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.reason : undefined
}

// SEEN (KIR-1342): DocMove put a doc under a whiteboard, where no page shows it, and archiving the
// whiteboard archived the doc without a word
describe("a doc put under a design or a whiteboard", () => {
	it("is refused, and stays where it was", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
		let ids = 0
		const call: DoorCall = {
			actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 1_800_000_000_000 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_${(ids += 1)}`,
		}
		const { act, get } = makeDoor(board, false)
		let keys = 0
		const run = (command: Parameters<typeof act>[0]["command"], input: unknown) =>
			act({ command, input, key: `k${(keys += 1)}` }, call)
		const doc = run("DocCreate", { title: "Mover" }).doc?.id ?? ""
		const whiteboard = run("WhiteboardCreate", { title: "Flow" }).doc?.id ?? ""
		const design = run("DesignCreate", { title: "Kit" }).doc?.id ?? ""
		const parent = run("DocCreate", { title: "Parent" }).doc?.id ?? ""
		assert.strictEqual(
			refusedBy(() => run("DocMove", { doc, under: whiteboard })),
			"Nothing goes under a whiteboard.",
		)
		assert.strictEqual(
			refusedBy(() => run("DocMove", { doc, under: design })),
			"Nothing goes under a design file.",
		)
		assert.isNull(get({ doc }, call).doc?.under ?? null)
		assert.include(run("DocMove", { doc, under: parent }).done, "Moved")
	})
})
