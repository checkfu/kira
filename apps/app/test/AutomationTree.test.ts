import { Definition } from "@kira/board/Automations"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { flowOf, stepsOf, stepsOfFlow } from "../src/AutomationTree.ts"

// The steps as a tree a person builds, and back: what is read is written as it was, a path that
// ends or rejoins stays what it was, and a shape that is not a tree says why.

const definition = (start: string, steps: Readonly<Record<string, typeof Schema.Json.Type>>) =>
	Schema.decodeUnknownSync(Definition)({
		trigger: { kind: "manual" },
		start,
		steps,
		bot: "bot_1",
		budget: 100,
	})

/** Reads a definition as a tree and writes it back: the steps that come out. */
const roundTrip = (input: Definition) => {
	const read = flowOf(input)
	assert.isTrue("flow" in read, "why" in read ? read.why : "")
	if (!("flow" in read)) {
		return null
	}
	const written = stepsOf(read.flow)
	assert.isTrue("steps" in written, "why" in written ? written.why : "")
	return { flow: read.flow, written }
}

const linear = definition("ask", {
	ask: { kind: "agent", prompt: "Summarise", next: "file" },
	file: {
		kind: "act",
		command: "IssueFile",
		input: { title: "{{nodes.ask.output}}" },
		next: "post",
	},
	post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: "done" },
	done: { kind: "end", result: "{{post}}" },
})

// decide, then draft, then approval, then a web request with a failure path
const sample = definition("decide", {
	decide: {
		kind: "decide",
		question: "Is it a bug?",
		paths: { Bug: "draft", Other: "end_other" },
	},
	draft: { kind: "agent", prompt: "Draft a reply", next: "approve" },
	approve: { kind: "approve", message: "Send it?", yes: "send", no: "end_no" },
	send: {
		kind: "web",
		method: "POST",
		url: "https://hooks.example.com/reply",
		headers: { "X-Source": "kira" },
		next: "done",
		failed: "retry",
	},
	retry: { kind: "wait", seconds: 60, next: "done" },
	done: { kind: "end" },
	end_no: { kind: "end", result: "not sent" },
	end_other: { kind: "end", result: "skipped" },
})

describe("an automation's steps as a tree", () => {
	it("reads a straight path as one list with no branch, and writes it back unchanged", () => {
		const trip = roundTrip(linear)
		assert.deepStrictEqual(
			trip?.flow.map((step) => [step.id, step.branches.length]),
			[
				["ask", 0],
				["file", 0],
				["post", 0],
				["done", 0],
			],
		)
		assert.deepStrictEqual(trip?.written, { start: "ask", steps: linear.steps })
	})

	it("reads decide, draft, approval and a request with a failure path, and writes it unchanged", () => {
		const trip = roundTrip(sample)
		const decide = trip?.flow[0]
		assert.deepStrictEqual(
			decide?.branches.map((branch) => [
				branch.label,
				branch.steps.map((s) => s.id),
				branch.rejoins,
			]),
			[
				["Bug", ["draft", "approve"], false],
				["Other", ["end_other"], false],
			],
		)
		assert.deepStrictEqual(trip?.written, { start: "decide", steps: sample.steps })
	})

	it("reads an if with its rules, an otherwise, and the paths that come together", () => {
		const branching = definition("check", {
			check: {
				kind: "if",
				rules: [
					{ when: "{{trigger.priority}} == 'urgent'", next: "page" },
					{ when: "{{trigger.priority}} == 'high'", next: "tell" },
				],
				otherwise: null,
			},
			page: { kind: "agent", prompt: "Page the lead", next: "after" },
			tell: { kind: "agent", prompt: "Tell the channel", next: "after" },
			after: { kind: "end" },
		})
		const trip = roundTrip(branching)
		const fork = trip?.flow[0]
		assert.deepStrictEqual(
			fork?.branches.map((branch) => [branch.label, branch.steps.map((s) => s.id), branch.rejoins]),
			[
				["{{trigger.priority}} == 'urgent'", ["page"], true],
				["{{trigger.priority}} == 'high'", ["tell"], true],
				["Otherwise", [], false],
			],
		)
		assert.deepStrictEqual(
			trip?.flow.map((step) => step.id),
			["check", "after"],
		)
		assert.deepStrictEqual(trip?.written, { start: "check", steps: branching.steps })
	})

	it("reads a loop's body and the step that goes on after it", () => {
		const looping = definition("each", {
			each: { kind: "loop", items: "{{trigger.items}}", max: 10, each: "one", next: "done" },
			one: { kind: "agent", prompt: "Handle {{item}}", next: null },
			done: { kind: "end" },
		})
		const trip = roundTrip(looping)
		assert.deepStrictEqual(
			trip?.flow[0]?.branches.map((branch) => [branch.label, branch.steps.map((s) => s.id)]),
			[["For each", ["one"]]],
		)
		assert.deepStrictEqual(trip?.written, { start: "each", steps: looping.steps })
	})

	it("lists every step of the tree, branches included", () => {
		const read = flowOf(sample)
		assert.isTrue("flow" in read)
		if ("flow" in read) {
			assert.deepStrictEqual(
				stepsOfFlow(read.flow)
					.map((step) => step.id)
					.sort(),
				Object.keys(sample.steps).sort(),
			)
		}
	})

	it("says why a shape is not a tree: steps that go back, or a step nothing reaches", () => {
		// two steps that go back to each other are a loop, not a tree
		const shared = definition("one", {
			one: { kind: "agent", prompt: "A", next: "two" },
			two: { kind: "agent", prompt: "B", next: "one" },
		})
		assert.isTrue("why" in flowOf(shared))
		const stray = definition("one", {
			one: { kind: "agent", prompt: "A", next: null },
			lost: { kind: "end" },
		})
		assert.deepStrictEqual(flowOf(stray), {
			why: "Some of its steps aren't reached from its start, so it is written as text.",
		})
	})

	it("refuses a tree with two steps of one name, or a loop with nothing to repeat", () => {
		const read = flowOf(linear)
		assert.isTrue("flow" in read)
		if (!("flow" in read)) {
			return
		}
		const twice = stepsOf([...read.flow, ...read.flow.slice(0, 1)])
		assert.deepStrictEqual(twice, { step: "ask", why: "Two steps have the same name." })
		const empty = stepsOf([
			{
				id: "each",
				payload: { kind: "loop", items: "{{x}}", max: 3 },
				branches: [{ label: "For each", steps: [], rejoins: false }],
			},
		])
		assert.deepStrictEqual(empty, { step: "each", why: "A loop needs a step to do for each item." })
	})
})
