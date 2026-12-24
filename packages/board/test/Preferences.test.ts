import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { KEYS_MOST } from "../src/Preferences.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ada = person(ADA, 1000)

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	return made
}

describe("the keys a person changed", () => {
	it("are theirs alone, kept as what differs, one at a time", () => {
		const { notices, preferences } = board()
		assert.deepStrictEqual(preferences.of(ADA), { keys: {} })
		preferences.set({ keys: { "issue.status": "q" } }, ada)
		preferences.set({ keys: { "move.next": "n" } }, ada)
		// another choice of theirs leaves them
		notices.setSettings({ browser: false }, ada)
		assert.deepStrictEqual(preferences.of(ADA), {
			keys: { "issue.status": "q", "move.next": "n" },
		})
		assert.deepStrictEqual(preferences.of(BEN), { keys: {} })
		// null is the app's own key again, so nothing is kept for it
		assert.deepStrictEqual(preferences.set({ keys: { "issue.status": null } }, ada), {
			keys: { "move.next": "n" },
		})
	})

	it("are a bounded number", () => {
		const { preferences } = board()
		const many = Object.fromEntries(
			Array.from({ length: KEYS_MOST + 1 }, (_, index) => [`id-${index}`, "x"]),
		)
		let tag = "ran"
		try {
			preferences.set({ keys: many }, ada)
		} catch (error) {
			tag = isRefused(error) ? error.tag : String(error)
		}
		assert.strictEqual(tag, "TooMany")
		assert.deepStrictEqual(preferences.of(ADA), { keys: {} })
	})
})
