import { assert, describe, it } from "vitest"
import { soFar } from "../src/SoFar.ts"
import { event } from "./events.ts"

const turn = (at: number, asked: string, answered: string) => [
	event(at, "user.message", asked),
	event(at + 1, "agent.tool_use", "", `src/${at}.ts`),
	event(at + 2, "agent.message", answered),
	event(at + 3, "session.status_idle", "end_turn"),
]

describe("a conversation told in words", () => {
	it("has every turn whole while there is room", () => {
		assert.strictEqual(
			soFar([...turn(1, "One", "Did one"), ...turn(5, "Two", "Did two")]),
			[
				"Person: One\n\nAgent: Did one\n\nFiles changed: src/1.ts",
				"Person: Two\n\nAgent: Did two\n\nFiles changed: src/5.ts",
			].join("\n\n"),
		)
		assert.strictEqual(soFar([]), "")
	})

	it("tells older turns short, and counts the oldest it leaves out", () => {
		const events = Array.from({ length: 30 }, (_, at) =>
			turn(at * 4 + 1, `Ask ${at}`, "words ".repeat(100)),
		).flat()
		const told = soFar(events, 2000)
		assert.isAtMost(told.length, 2200)
		assert.match(told, /^\(\d+ earlier turns are left out\)/u)
		// the newest is whole, one before it is what was asked and what changed
		assert.include(told, "Person: Ask 29\n\nAgent: words")
		assert.include(told, "Person: Ask 25\nFiles changed: src/101.ts")
		assert.notInclude(told, "Ask 0\n")
	})

	it("tells the last turn, cut, where even that has no room", () => {
		const told = soFar([...turn(1, "One", "Did one"), ...turn(5, "Two", "x".repeat(500))], 100)
		assert.include(told, "Person: Two")
		assert.include(told, "[cut]")
		assert.include(told, "(1 earlier turn is left out)")
	})
})
