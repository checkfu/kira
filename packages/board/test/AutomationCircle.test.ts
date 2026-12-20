import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN 2026-12-19 (KIR-1332): a draft whose steps go round with no way out was saved with no
// problems, could be turned on, and each run made 200 changes before it failed. No path that ends
// is a problem of the version.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const problemsOf = (steps: Definition["steps"], start = Object.keys(steps)[0] ?? "a") => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", person(ADA, 2))
	made.automations.create({ id: "a1", title: "Round" }, person(ADA, 3), "a1")
	const definition: Definition = { trigger: { kind: "manual" }, start, steps, bot: BOT, budget: 25 }
	return made.automations
		.saveDraft("a1", 0, definition, person(ADA, 4), "d1")
		.problems.map(({ why }) => why)
}

const say = (next: string | null) => ({
	kind: "act" as const,
	command: "IssueSetPriority",
	input: { issue: "KIR-33", priority: "high" },
	next,
})

describe("steps that go round with no way out", () => {
	it("are a problem when two steps send each other on", () => {
		assert.deepStrictEqual(problemsOf({ a: say("b"), b: say("a") }), [
			"Its steps go round in a circle with no way out (a, b): one of them must end, or lead to an end step.",
		])
	})

	it("are a problem when a step goes on to itself", () => {
		assert.deepStrictEqual(problemsOf({ a: say("a") }), [
			"Its steps go round in a circle with no way out (a): one of them must end, or lead to an end step.",
		])
	})

	it("are not, while a path from the start ends", () => {
		assert.deepStrictEqual(problemsOf({ a: say(null) }), [])
		assert.deepStrictEqual(problemsOf({ a: say("b"), b: { kind: "end", result: "done" } }), [])
		assert.deepStrictEqual(
			problemsOf({
				a: say("b"),
				b: {
					kind: "if",
					rules: [{ when: "{{nodes.a.output.again}}", next: "a" }],
					otherwise: null,
				},
			}),
			[],
		)
	})
})

it("distinguishes a missing step from recursion", () => {
	assert.deepStrictEqual(problemsOf({ a: say("missing") }), [
		"It goes to missing, which isn't a step.",
	])
	assert.match(
		problemsOf({ a: { kind: "loop", items: "[]", max: 1, each: "a", next: null } })[0] ?? "",
		/itself/u,
	)
})
