import { stepsInOrder } from "@kira/board/AutomationOrder"
import type { Definition } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import {
	FILLED_WHEN_IT_RUNS,
	filledIn,
	filteredWords,
	inWords,
	stepCalled,
	stepSentence,
	wayWords,
} from "../src/AutomationSteps.ts"
import { triggerWords } from "../src/AutomationPageWords.ts"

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

	// KIR-333: a step several paths join at was set in under the first path that reached it, before the
	// step that actually leads to it, and the way a path went to a step already shown was not said at all
	const branching: Definition = {
		trigger: { kind: "manual" },
		start: "triage",
		steps: {
			triage: {
				kind: "decide",
				question: "Is it a bug?",
				paths: { yes: "draft_reply", no: "done" },
			},
			draft_reply: { kind: "agent", prompt: "Write a reply.", next: "ok" },
			ok: { kind: "approve", message: "Send it?", yes: "notify", no: null },
			notify: {
				kind: "web",
				method: "POST",
				url: "https://hooks.example.com/reply",
				next: "pause",
				failed: "done",
			},
			pause: { kind: "wait", seconds: 60, next: "done" },
			done: { kind: "end" },
		},
		bot: `agent_${"c".repeat(32)}`,
		budget: 100,
	}

	// SEEN on a real deployment: "No" was drawn between a For each and the bot's step inside it
	it("keeps a branch's steps, and a loop's own, together under their step", () => {
		const step = { kind: "agent", prompt: "Do it.", next: null } as const
		const steps: Definition["steps"] = {
			shape: { kind: "transform", template: "x", next: "urgent" },
			urgent: { kind: "decide", question: "Urgent?", paths: { Yes: "each", No: "say_no" } },
			each: { kind: "loop", items: "{{trigger.body.list}}", max: 5, each: "one", next: "after" },
			one: step,
			after: { ...step, next: "last" },
			say_no: { ...step, next: "last" },
			last: step,
		}
		assert.deepStrictEqual(
			stepsInOrder({ start: "shape", steps }).map(({ name }) => name),
			["shape", "urgent", "each", "one", "after", "say_no", "last"],
		)
	})

	it("numbers a step several paths join at after the last step that leads to it, with no step missing", () => {
		const placed = stepsInOrder(branching)
		assert.deepStrictEqual(
			placed.map(({ name }) => name),
			["triage", "draft_reply", "ok", "notify", "pause", "done"],
		)
		// Done sits after Pause, on the main path that leads to it, not under Triage's "no"
		const done = placed.find(({ name }) => name === "done")
		const pause = placed.find(({ name }) => name === "pause")
		assert.deepStrictEqual([done?.depth, done?.via], [pause?.depth, null])
		assert.isAbove(
			placed.findIndex(({ name }) => name === "done"),
			placed.findIndex(({ name }) => name === "pause"),
		)
	})

	it("says every way out of a step: both of a decision's answers, a failure's target, a path that ends the run", () => {
		const placed = stepsInOrder(branching)
		const waysOf = (name: string) =>
			placed
				.find((each) => each.name === name)
				?.ways.map(({ via, to, number, under }) => [via, to, number, under])
		assert.deepStrictEqual(waysOf("triage"), [
			["“yes”", "draft_reply", 2, true],
			["“no”", "done", 6, false],
		])
		// Notify goes on to Pause (set in under it) and, if it fails, to Done, step 6
		assert.deepStrictEqual(waysOf("notify"), [
			[null, "pause", 5, true],
			["If it fails", "done", 6, false],
		])
		// a path whose target is none ends the run
		assert.deepStrictEqual(waysOf("ok"), [
			["Yes", "notify", 4, true],
			["No", null, null, false],
		])
	})

	it("says a way out that is not set in under its step: where it goes by number, or that it ends the run", () => {
		const placed = stepsInOrder(branching)
		const lines = (name: string) =>
			placed
				.find((each) => each.name === name)
				?.ways.filter((way) => !way.under)
				.map((way) => wayWords(branching, way))
		assert.deepStrictEqual(lines("triage"), ["“no”, goes to step 6, Done"])
		assert.deepStrictEqual(lines("notify"), ["If it fails, goes to step 6, Done"])
		assert.deepStrictEqual(lines("ok"), ["No, ends the run"])
		assert.deepStrictEqual(lines("pause"), [])
	})

	// KIR-645: the page said "Ends the run" on steps the run goes on after
	it("says a step inside a loop or a branch ends its item or its branch, and what comes next", () => {
		const held = (next: string | null): Definition => ({
			...triage,
			start: "both",
			steps: {
				both: { kind: "parallel", branches: ["left", "right"], next: "each" },
				left: { kind: "approve", message: "Go?", yes: "left_end", no: null },
				left_end: { kind: "end" },
				right: { kind: "wait", seconds: 1, next: null },
				each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "tell", next },
				tell: { kind: "act", command: "MessagePost", input: {}, next: null },
				done: { kind: "end" },
			},
		})
		const lines = (definition: Definition, name: string) =>
			stepsInOrder(definition)
				.find((each) => each.name === name)
				?.ways.filter((way) => !way.under)
				.map((way) => wayWords(definition, way))
		const goesOn = held("done")
		const numbered = new Map(stepsInOrder(goesOn).map(({ name }, at) => [name, at + 1]))
		assert.deepStrictEqual(lines(goesOn, "right"), [
			`Ends this branch; when every branch is done, goes to step ${numbered.get("each")}, Each`,
		])
		assert.deepStrictEqual(lines(goesOn, "left"), ["No, ends this branch"])
		assert.deepStrictEqual(lines(goesOn, "tell"), [
			`Goes on to the next item, and after the last to step ${numbered.get("done")}, Done`,
		])
		assert.deepStrictEqual(lines(held(null), "tell"), ["Goes on to the next item"])
		assert.deepStrictEqual(lines(held(null), "each"), ["Ends the run"])
		assert.strictEqual(stepSentence(goesOn, goesOn.steps["left_end"]!), "Ends this branch")
		assert.strictEqual(stepSentence(goesOn, goesOn.steps["done"]!), "Ends the run")
	})

	// KIR-325: a trigger's "any of these" group reads after the conditions that all hold
	it("says a trigger's conditions and its any-of group in words", () => {
		const when = { kind: "changed", field: "priority" } as const
		assert.strictEqual(
			triggerWords({
				kind: "event",
				on: "issue",
				when,
				conditions: [{ field: "status", is: "todo" }],
				any: [
					{ field: "title", contains: "login" },
					{ field: "title", contains: "payment" },
				],
			}),
			'When an issue\'s priority changes, if its status is Todo, and one of: its title contains "login" or its title contains "payment"',
		)
		assert.strictEqual(
			triggerWords({
				kind: "event",
				on: "issue",
				when,
				any: [{ field: "title", contains: "login" }],
			}),
			'When an issue\'s priority changes, if its title contains "login"',
		)
	})

	// KIR-334: a filter's way out when its test fails is "Filtered out", and a run it stopped says where
	it("says a filter's way out, and where a run it stopped was filtered out", () => {
		const filtering: Definition = {
			trigger: { kind: "manual" },
			start: "only_big",
			steps: {
				only_big: {
					kind: "if",
					rules: [
						{
							when: "{{trigger.body.amount}} is more than 100",
							next: "say",
							test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
						},
					],
					otherwise: null,
					filter: true,
				},
				say: { kind: "agent", prompt: "Say it.", next: null },
			},
			bot: `agent_${"c".repeat(32)}`,
			budget: 100,
		}
		const filter = stepsInOrder(filtering)[0]
		assert.deepStrictEqual(
			filter?.ways.map(({ via, to }) => [via, to]),
			[
				["If {{trigger.body.amount}} is more than 100", "say"],
				["Filtered out", null],
			],
		)
		assert.strictEqual(
			filteredWords(filtering, "filtered:only_big"),
			"Filtered out at step 1, Only big",
		)
		assert.isNull(filteredWords(filtering, null))
		assert.isNull(filteredWords(filtering, "The agent service no longer has this run."))
		assert.strictEqual(filteredWords(undefined, "filtered:only_big"), "Filtered out")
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
		// a format step's formatters are how it is written out, not part of its name
		assert.strictEqual(
			inWords(triage, "Hello {{trigger.body.name | trim | upper}}"),
			"Hello the name of what started it",
		)
		// SEEN: "the cells Stage of what started it"
		const onRow = {
			...triage,
			trigger: { kind: "event", on: "row", when: { kind: "created" } },
		} as const
		assert.strictEqual(
			inWords(onRow, "{{trigger.body.cells.Stage}}"),
			"the Stage of what started it",
		)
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
