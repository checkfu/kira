import { Definition } from "@kira/board/Automations"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	AT_ONCE,
	FAILED,
	flowOf,
	FOR_EACH,
	goesPast,
	mayGoPast,
	OTHERWISE,
	stepsOf,
	stepsOfFlow,
} from "../src/AutomationTree.ts"
import type { FlowBranch, FlowStep } from "../src/AutomationTree.ts"

// The steps as a tree a person builds, and back: what is read is written as it was, a path that
// ends or rejoins stays what it was, and a shape that is not a tree says why.

const definition = (start: string, steps: Readonly<Record<string, Schema.Json>>) =>
	Schema.decodeUnknownSync(Definition)({
		trigger: { kind: "manual" },
		start,
		steps,
		bot: "bot_1",
		budget: 100,
	})

/** Reads a definition as a tree and writes it back: the steps that come out. */
/** Steps as they are kept: JSON. */
const readSteps = Schema.decodeSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)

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

// KIR-332: the builder drew a flow one way, and after a trip to the text and back, another
describe("a flow through its text and back", () => {
	/** A fixed run of numbers from a seed, each under `most`: a failure names the seed to try again. */
	const picksOf = (seed: number) => {
		let state = seed
		return (most: number): number => {
			state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff
			return (state >>> 8) % most
		}
	}

	/** A flow a person could build: every step of it reached, each kind of path in it. */
	const flowFrom = (seed: number): ReadonlyArray<FlowStep> => {
		const pick = picksOf(seed)
		let made = 0
		const list = (least: number, deep: number): ReadonlyArray<FlowStep> => {
			const out: Array<FlowStep> = []
			const many = least + pick(3)
			for (let at = 0; at < many && goesPast(out); at += 1) {
				out.push(step(deep))
			}
			return out
		}
		const branch = (label: string, least: number, deep: number, rejoins: boolean): FlowBranch => ({
			label,
			steps: list(least, deep + 1),
			rejoins,
		})
		const step = (deep: number): FlowStep => {
			made += 1
			const id = `s${made}`
			const wait: FlowStep = { id, payload: { kind: "wait", seconds: made }, branches: [] }
			const on = () => pick(2) === 0
			switch (pick(deep > 2 ? 2 : 8)) {
				case 0:
					return wait
				case 1:
					return pick(3) === 0 ? { id, payload: { kind: "end" }, branches: [] } : wait
				case 2:
					return {
						id,
						payload: { kind: "approve", message: "Go?" },
						branches: [branch("Yes", 0, deep, on()), branch("No", 0, deep, on())],
					}
				case 3:
					return {
						id,
						payload: { kind: "decide", question: "Which?" },
						branches: ["a", "b", "c"].map((label) => branch(label, 0, deep, on())),
					}
				case 4:
					return {
						id,
						payload: { kind: "if" },
						branches: [branch("{{x}}", 0, deep, on()), branch(OTHERWISE, 0, deep, on())],
					}
				case 5:
					return {
						id,
						payload: { kind: "web", method: "GET", url: "https://a.example.com" },
						branches: on() ? [] : [branch(FAILED, 0, deep, on())],
					}
				case 6:
					return {
						id,
						payload: { kind: "loop", items: "{{x}}", max: 3 },
						branches: [branch(FOR_EACH, 1, deep, false)],
					}
				default:
					return {
						id,
						payload: { kind: "parallel" },
						branches: [branch(AT_ONCE, 1, deep, false), branch(AT_ONCE, 1, deep, false)],
					}
			}
		}
		return list(1, 0)
	}

	/**
	 * A flow as it is drawn: what each path comes to, said only where there is a choice. The page
	 * draws the form, which is the same tree.
	 */
	const drawn = (flow: ReadonlyArray<FlowStep>, follows = false): Schema.Json =>
		flow.map(({ id, payload, branches }, at) => ({
			id,
			kind: payload.kind,
			branches: branches.map(({ label, steps, rejoins }) => {
				// a loop's and an at-once step's are their own: nothing follows inside, and none goes on
				const own = payload.kind === "loop" || payload.kind === "parallel"
				const followed = !own && (follows || at < flow.length - 1)
				const goes = followed && rejoins && goesPast(steps)
				return {
					label,
					after: followed && mayGoPast(steps) ? (goes ? "goes on" : "ends") : "nothing to choose",
					steps: drawn(steps, goes),
				}
			}),
		}))

	it("is the same graph, in the same order, drawn the same way", () => {
		for (let seed = 1; seed <= 3000; seed += 1) {
			const flow = flowFrom(seed)
			const written = stepsOf(flow)
			assert.isTrue("steps" in written, `seed ${seed}: ${"why" in written ? written.why : ""}`)
			if (!("steps" in written)) {
				return
			}
			const text = JSON.stringify(written.steps)
			const read = flowOf(definition(written.start, readSteps(text)))
			assert.isTrue("flow" in read, `seed ${seed}: ${"why" in read ? read.why : ""}\n${text}`)
			if (!("flow" in read)) {
				return
			}
			const again = stepsOf(read.flow)
			assert.strictEqual("steps" in again ? JSON.stringify(again.steps) : "", text, `seed ${seed}`)
			assert.deepStrictEqual(drawn(read.flow), drawn(flow), `seed ${seed}\n${text}`)
		}
	})

	it("keeps a step after an approval after it, and one inside its Yes inside", () => {
		const send: FlowStep = {
			id: "send",
			payload: { kind: "web", method: "GET", url: "https://a.example.com" },
			branches: [{ label: FAILED, steps: [], rejoins: false }],
		}
		const ask = (steps: ReadonlyArray<FlowStep>, rejoins: boolean): FlowStep => ({
			id: "ask",
			payload: { kind: "approve", message: "Go?" },
			branches: [
				{ label: "Yes", steps, rejoins },
				{ label: "No", steps: [], rejoins: false },
			],
		})
		const trip = (flow: ReadonlyArray<FlowStep>) => {
			const written = stepsOf(flow)
			const read =
				"steps" in written
					? flowOf(definition(written.start, readSteps(JSON.stringify(written.steps))))
					: written
			return "flow" in read ? read.flow : read
		}
		assert.deepStrictEqual(trip([ask([], true), send]), [ask([], true), send])
		// the same graph, drawn the other way
		const inside = trip([ask([send], false)])
		assert.deepStrictEqual(Array.isArray(inside) ? inside.length : 0, 1)
	})

	it("reads text written by hand, parent first, with one path on as going on after it", () => {
		const read = flowOf(
			definition("ask", {
				ask: { kind: "approve", message: "Go?", yes: "send", no: null },
				send: { kind: "wait", seconds: 1, next: null },
			}),
		)
		assert.deepStrictEqual("flow" in read ? read.flow.map(({ id }) => id) : read.why, [
			"ask",
			"send",
		])
	})
})
