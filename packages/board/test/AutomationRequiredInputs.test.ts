import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN: "Required inputs need a local manual automation without a record trigger" told the person
// who had added a Loop nothing they could act on.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const problemsOf = (trigger: Definition["trigger"], steps: Definition["steps"]) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", person(ADA, 2))
	made.automations.create({ id: "a1", title: "Asks" }, person(ADA, 3), "a1")
	return made.automations
		.saveDraft("a1", 0, { trigger, start: "a", steps, bot: BOT, budget: 25 }, person(ADA, 4), "d1")
		.problems.map(({ why }) => why)
}

const inputs = ["text"]
const END = { a: { kind: "end" as const, result: "done" } }

describe("required inputs", () => {
	it("are no problem on an automation kira runs itself, from nowhere in particular", () => {
		assert.deepStrictEqual(problemsOf({ kind: "manual", inputs }, END), [])
	})

	it("name the step that needs the agent service", () => {
		const ask = { a: { kind: "agent" as const, prompt: "Hi", next: null } }
		assert.include(
			problemsOf({ kind: "manual", inputs }, ask),
			"Step 1, Bot, needs the agent service, so it can't have required inputs. Clear them, or take that step out.",
		)
	})

	it("say to clear them, or where it appears, when it runs on a record", () => {
		assert.include(
			problemsOf({ kind: "manual", on: "issue", inputs }, END),
			"Required inputs go only with an automation that appears nowhere in particular: clear them, or change where it appears.",
		)
	})
})
