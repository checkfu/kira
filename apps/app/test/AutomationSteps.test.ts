import type { Definition } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import {
	FILLED_WHEN_IT_RUNS,
	filledIn,
	inWords,
	stepCalled,
	stepSentence,
	stepsInOrder,
} from "../src/AutomationSteps.ts"

// An automation's steps as a person reads them: in run order from the start, each way out set in.

const triage: Definition = {
	trigger: { kind: "manual" },
	start: "read",
	steps: {
		read: {
			kind: "agent",
			prompt: "Read {{trigger.body.title}} and {{ trigger.body.title }}.",
			next: "sort",
		},
		sort: {
			kind: "if",
			rules: [{ when: "{{nodes.read.answer}} == 'bug'", next: "file" }],
			otherwise: "done",
		},
		file: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/bugs",
			body: "{{nodes.read.answer}}",
			next: "done",
			failed: "tell",
		},
		tell: { kind: "approve", message: "Filing failed. Retry?", yes: "file", no: "done" },
		done: { kind: "end" },
		spare: { kind: "end", result: "never" },
	},
	bot: `agent_${"c".repeat(32)}`,
	budget: 100,
}

describe("an automation's steps in order", () => {
	it("reads from the start, sets each path in under its step, and says which nothing reaches", () => {
		assert.deepStrictEqual(
			stepsInOrder(triage).map(({ name, depth, via }) => [name, depth, via]),
			[
				["read", 0, null],
				["sort", 0, null],
				["file", 1, "If {{nodes.read.answer}} == 'bug'"],
				["tell", 2, "If it fails"],
				["done", 3, "No"],
				["spare", 0, "Not reached from the start"],
			],
		)
	})

	it("says what a step fills in at run time, each once", () => {
		assert.deepStrictEqual(filledIn(triage.steps["read"]!), ["trigger.body.title"])
		assert.deepStrictEqual(filledIn(triage.steps["file"]!), ["nodes.read.answer"])
		assert.deepStrictEqual(filledIn(triage.steps["done"]!), [])
	})
})

describe("an automation's steps in words", () => {
	it("names a step by where a run takes it", () => {
		assert.strictEqual(stepCalled(triage, "file"), "step 3, File")
		assert.strictEqual(stepCalled(triage, "gone"), "Gone")
	})

	it("says what a step fills in by what gives it, read from the definition's steps", () => {
		assert.strictEqual(
			inWords(triage, "Tell {{nodes.read.answer}} about {{trigger.body.title}}"),
			"Tell what step 1, Read, wrote about the title of what started it",
		)
		assert.strictEqual(inWords(triage, "{{ trigger.body }}"), "what started it")
		// a step that isn't there, or anything else, is not guessed at
		assert.strictEqual(inWords(triage, "{{nodes.gone.output}}"), FILLED_WHEN_IT_RUNS)
		assert.strictEqual(inWords(triage, "{{trigger.day}}"), FILLED_WHEN_IT_RUNS)
	})

	it("says what each step does in a sentence, with no id or {{…}} in it", () => {
		const said = stepsInOrder(triage).map(({ step }) => stepSentence(triage, step))
		assert.deepStrictEqual(said, [
			"Read the title of what started it and the title of what started it.",
			"Goes one way of 2, by a rule, using what step 1, Read, wrote",
			"Sends a POST request to hooks.example.com, using what step 1, Read, wrote",
			"Asks a person: Filing failed. Retry?",
			"Ends the run",
			"Ends the run, answering never",
		])
		for (const sentence of said) {
			assert.notInclude(sentence, "{{")
		}
	})
})
