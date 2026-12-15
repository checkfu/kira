import { assert, describe, it } from "vitest"
import {
	CHANGE_TEXT_MOST,
	CHANGED_PATHS_MOST,
	CHANGED_PATHS_TEXT_MOST,
	changedFiles,
	PLAN_STEP_MOST,
	PLAN_STEPS_MOST,
	planOf,
	planProgress,
} from "../src/CodeFeed.ts"
import type { CodeEvent } from "../src/CodeFeed.ts"

// The files a session's agent changed, as the door says them: paths an agent
// wrote, kept within bounds.

let seq = 0
const edit = (path: string): CodeEvent => ({
	seq: (seq += 1),
	id: `e${seq}`,
	type: "agent.tool_use",
	at: "",
	text: path,
	tool: "edit",
	toolId: null,
	kind: "write",
	isError: false,
	tokens: 0,
	change: { path, edits: [{ before: "a", after: "b" }], whole: false, cut: false },
})

describe("the files a session changed", () => {
	it("cuts a long path as any feed text is cut", () => {
		const { files, more } = changedFiles([edit("x".repeat(CHANGE_TEXT_MOST + 50))])
		assert.strictEqual(files[0]?.path.length, CHANGE_TEXT_MOST)
		assert.isFalse(more)
	})

	it("keeps all its paths within a total, and says when it left some out", () => {
		// each at the most a path may be: ten fill the total, and two are left out
		const { files, more } = changedFiles(
			Array.from({ length: 12 }, (_, index) => edit(`${index}`.padEnd(CHANGE_TEXT_MOST, "x"))),
		)
		assert.strictEqual(files.length, CHANGED_PATHS_TEXT_MOST / CHANGE_TEXT_MOST)
		assert.isTrue(more)
		assert.isAtMost(
			files.reduce((sum, file) => sum + file.path.length, 0),
			CHANGED_PATHS_TEXT_MOST,
		)
	})

	it("names at most so many files, and still counts more edits to those it names", () => {
		const events = Array.from({ length: CHANGED_PATHS_MOST + 5 }, (_, index) => edit(`f${index}`))
		const { files, more } = changedFiles([...events, edit("f0")])
		assert.strictEqual(files.length, CHANGED_PATHS_MOST)
		assert.strictEqual(files[0]?.edits, 2)
		assert.isTrue(more)
	})
})

// The agent's plan: what its latest call of the plan tool set, read for what it is.

const planCall = (input: unknown, tool = "set_plan"): CodeEvent => ({
	seq: (seq += 1),
	id: `p${seq}`,
	type: "agent.custom_tool_use",
	at: "",
	text: typeof input === "string" ? input : JSON.stringify(input),
	tool,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

describe("the agent's plan", () => {
	it("is what its latest call of the plan tool set, and none before the first", () => {
		assert.isNull(planOf([edit("src/a.ts")]))
		const first = planCall({ steps: [{ text: "Read the code", state: "doing" }] })
		const second = planCall({
			steps: [
				{ text: "Read the code", state: "done" },
				{ text: "Fix it", state: "doing" },
				{ text: "Test it", state: "todo" },
			],
		})
		assert.deepStrictEqual(planOf([first, edit("src/a.ts"), second]), [
			{ text: "Read the code", state: "done" },
			{ text: "Fix it", state: "doing" },
			{ text: "Test it", state: "todo" },
		])
		assert.deepStrictEqual(planProgress(planOf([first, second]) ?? []), { done: 1, all: 3 })
	})

	it("leaves out a step it did not say well, cuts the long and the many, and ignores another tool's call", () => {
		const read = planOf([
			planCall({
				steps: [
					{ text: " Keep ", state: "todo" },
					{ text: "no state" },
					{ text: "", state: "todo" },
					{ text: "x".repeat(PLAN_STEP_MOST + 50), state: "done" },
					"not a step",
				],
			}),
		])
		assert.deepStrictEqual(
			read?.map((step) => [step.text.length, step.state]),
			[
				[4, "todo"],
				[PLAN_STEP_MOST, "done"],
			],
		)
		const many = planOf([
			planCall({
				steps: Array.from({ length: PLAN_STEPS_MOST + 10 }, (_, n) => ({
					text: `s${n}`,
					state: "todo",
				})),
			}),
		])
		assert.strictEqual(many?.length, PLAN_STEPS_MOST)
		// a call of another tool is not a plan; text that is not a plan gives none
		assert.isNull(planOf([planCall({ steps: [{ text: "a", state: "todo" }] }, "other")]))
		assert.isNull(planOf([planCall("not json")]))
		assert.isNull(planOf([planCall({ steps: [] })]))
	})
})
