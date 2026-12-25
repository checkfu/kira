import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A workspace's model keys, as history: who set, replaced or took away the key of which provider.
// The key itself lives on the agent service and kira never holds it, so a line of this history
// names the provider and who acted, and nothing can be undone — a value taken away cannot be
// put back.

const ADA = "ada@example.com"

const undoSays = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("a workspace's model keys", () => {
	it("say who set, replaced or took away the key of which provider, and never a value", () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.modelKeys.kept("openai", "pcrd_1", "Ada", person(ADA, 2), "k1")
		// sent again, the same change, not a second
		board.modelKeys.kept("openai", "pcrd_1", "Ada", person(ADA, 2), "k1")
		assert.deepStrictEqual(
			board.history("model_key", "pcrd_1").map((line) => line.field),
			["created"],
		)
		board.modelKeys.kept("openai", "pcrd_1", "Ada", person(ADA, 3), "k2")
		assert.deepStrictEqual(
			board.history("model_key", "pcrd_1").map((line) => line.field),
			["created", "replaced"],
		)
		// neither can be undone while the key stands
		const [set, replaced] = board.history("model_key", "pcrd_1")
		assert.deepStrictEqual(
			[
				undoSays(() => board.undo(set?.seq ?? 0, person(ADA, 4), "u-set")),
				undoSays(() => board.undo(replaced?.seq ?? 0, person(ADA, 4), "u-replaced")),
			],
			["CannotUndo", "CannotUndo"],
		)
		board.modelKeys.dropped("openai", "pcrd_1", person(ADA, 4), "k3")
		assert.deepStrictEqual(
			board.history("model_key", "pcrd_1").map((line) => line.field),
			["created", "replaced", "removed"],
		)
		// a key this workspace never set — the service's dashboard's — is noted as it goes
		board.modelKeys.dropped("anthropic", "pcrd_dash", person(ADA, 5), "k4")
		assert.deepStrictEqual(
			board.history("model_key", "pcrd_dash").map((line) => line.field),
			["removed"],
		)
		// no line of it holds a value, and a key taken away is not put back
		const said = JSON.stringify(board.history("model_key", "pcrd_1"))
		assert.ok(!said.includes("sk-"), "a value is in the history")
		assert.strictEqual(
			undoSays(() =>
				board.undo(board.history("model_key", "pcrd_1").at(-1)?.seq ?? 0, person(ADA, 6), "u1"),
			),
			"CannotUndo",
		)
	})

	it("ride in a backup, which holds what the service keeps of them and nothing more", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.modelKeys.kept("openai", "pcrd_1", "Ada", person(ADA, 2), "k1")
		const taken = backup(sql)
		const held = taken.tables["model_keys"] ?? []
		assert.strictEqual(held.length, 1)
		assert.deepInclude(held[0], { id: "pcrd_1", provider: "openai", by: "Ada" })
		// a value never enters the row, so it cannot enter the backup that carries it
		assert.ok(!JSON.stringify(taken).includes("sk-"), "a value is in the backup")
	})
})
