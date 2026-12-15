import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import { parallelProblems } from "../src/AutomationParallel.ts"
import type { Definition } from "../src/Automations.ts"

// KIR-338: an at-once step starts its branches together and goes on when all are over. The agent
// service runs each branch as a chain of its own, so a branch may not meet another path.

const flow = (steps: Definition["steps"]): Definition => ({
	trigger: { kind: "manual" },
	start: "fork",
	steps,
	bot: "bot_1",
	budget: 100,
})

const ok = flow({
	fork: { kind: "parallel", branches: ["left", "right"], next: "join" },
	left: { kind: "agent", prompt: "Do the left.", next: null },
	right: { kind: "agent", prompt: "Do the right.", next: "right_two" },
	right_two: { kind: "agent", prompt: "Then more.", next: null },
	join: { kind: "end", result: "all done" },
})

describe("an at-once step", () => {
	it("is handed to the agent service as its parallel node, each branch from its first step", () => {
		const made = graphOf(ok, () => undefined)
		assert.deepStrictEqual("graph" in made ? made.graph.nodes["fork"] : made, {
			type: "parallel",
			branches: {
				left: { type: "inline", start: "left" },
				right: { type: "inline", start: "right" },
			},
			then: { out: "join", error: null },
		})
		assert.isTrue("graph" in made && made.graph.nodes["right_two"] !== undefined)
	})

	it("has no problem when its branches are chains of their own", () => {
		assert.deepStrictEqual(parallelProblems(ok), [])
	})

	it("says when it starts fewer than two branches, or one that is no step", () => {
		const few = flow({
			fork: { kind: "parallel", branches: ["left"], next: null },
			left: { kind: "agent", prompt: "Do the left.", next: null },
		})
		assert.deepStrictEqual(
			parallelProblems(few).map((problem) => problem.why),
			["An at-once step starts at least two branches."],
		)
		const gone = flow({
			fork: { kind: "parallel", branches: ["left", "nowhere"], next: null },
			left: { kind: "agent", prompt: "Do the left.", next: null },
		})
		assert.deepStrictEqual(
			parallelProblems(gone).map((problem) => problem.why),
			["It starts nowhere at once, and there is no such step."],
		)
	})

	it("says when a branch reaches a step another path reaches too", () => {
		const meeting = flow({
			fork: { kind: "parallel", branches: ["left", "right"], next: "join" },
			left: { kind: "agent", prompt: "Do the left.", next: "join" },
			right: { kind: "agent", prompt: "Do the right.", next: null },
			join: { kind: "end", result: "all done" },
		})
		assert.deepStrictEqual(
			parallelProblems(meeting).map((problem) => problem.why),
			[
				"The branch from left reaches join, which another path reaches too: each branch is a chain of its own.",
			],
		)
		const shared = flow({
			fork: { kind: "parallel", branches: ["left", "right"], next: null },
			left: { kind: "agent", prompt: "Left.", next: "both" },
			right: { kind: "agent", prompt: "Right.", next: "both" },
			both: { kind: "end" },
		})
		assert.lengthOf(parallelProblems(shared), 2)
	})
})
