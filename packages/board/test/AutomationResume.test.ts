import type { Schema } from "effect"
import { runInNewContext } from "node:vm"
import { assert, describe, it } from "vitest"
import { fillText } from "../src/AutomationFill.ts"
import { graphOf } from "../src/AutomationGraph.ts"
import type { Graph } from "../src/AutomationGraph.ts"
import { graphProblems } from "../src/AutomationGraphRules.ts"
import { resumed } from "../src/AutomationResume.ts"
import type { RanStep } from "../src/AutomationResume.ts"
import type { Definition, Step } from "../src/Automations.ts"
import { isList, isRecord } from "../src/JsonValues.ts"

// A retry went on from the step that failed with nothing of the steps before it: a step that read
// an earlier answer read it as empty, a loop began again at its first item, and an at-once step ran
// every branch again. Each workflow here is walked by a stand-in for the agent service, fails at a
// step, and what its retry is sent is walked again.

type Json = Schema.Json
const BOT = `agent_${"c".repeat(32)}`
const ask = (prompt: string, next: string | null = null): Step => ({ kind: "agent", prompt, next })

const graphFor = (start: string, steps: Definition["steps"]): Graph => {
	const made = graphOf(
		{ trigger: { kind: "webhook" }, start, steps, bot: BOT, budget: 25 },
		() => true,
	)
	return "graph" in made ? made.graph : assert.fail(JSON.stringify(made.problems))
}

const recordOf = (value: Json | undefined) => (isRecord(value) ? value : {})
const nameIn = (value: Json | undefined) => (typeof value === "string" ? value : null)

/** Walks a workflow as the agent service does. A bot's step answers its own words, or fails. */
const walk = (graph: Graph, trigger: Json, fails: (said: string) => boolean = () => false) => {
	const ran: Array<RanStep> = []
	const said: Array<string> = []
	const body = recordOf(trigger)["body"] ?? null
	/** True when the path from `start` ended well. */
	const path = (start: string | null, before: ReadonlyMap<string, Json>): boolean => {
		const outputs = new Map(before)
		for (let at = start; at !== null;) {
			const node = recordOf(graph.nodes[at])
			const then = recordOf(node["then"])
			if (node["type"] === "agent") {
				const words = fillText(String(node["prompt"]), { trigger: body, outputs }, "")
				said.push(words)
				if (fails(words)) {
					ran.push({ node: at, exit: "error", error: { message: "No." } })
					return false
				}
				outputs.set(at, { text: words })
				ran.push({ node: at, exit: "done", output: { text: words } })
				at = nameIn(then["done"])
			} else if (node["type"] === "code") {
				const given = JSON.stringify({
					trigger,
					nodes: Object.fromEntries([...outputs].map(([id, output]) => [id, { output }])),
				})
				const text: unknown = runInNewContext(
					`JSON.stringify((({ trigger, nodes }) => { ${String(node["script"])} })(${given}))`,
				)
				const output: Json = JSON.parse(String(text))
				outputs.set(at, output)
				ran.push({ node: at, exit: "out", output })
				at = nameIn(then["out"])
			} else if (node["type"] === "if") {
				const cases = isList(node["cases"]) ? node["cases"] : []
				const taken = cases.findIndex((each) => {
					const all = recordOf(recordOf(each)["when"])["all"]
					const [first] = isList(all) ? all : []
					const { value, to } = recordOf(first)
					return fillText(String(value), { trigger: body, outputs }, "") === String(to)
				})
				ran.push({ node: at, exit: taken === -1 ? "else" : `case_${taken + 1}` })
				at = nameIn(taken === -1 ? node["else"] : recordOf(cases[taken])["then"])
			} else if (node["type"] === "parallel") {
				const branches = Object.entries(recordOf(node["branches"]))
				const place = ran.length
				const went = branches.map(([, branch]) => path(nameIn(recordOf(branch)["start"]), outputs))
				const well = went.every((each) => each)
				ran.splice(place, 0, {
					node: at,
					exit: well ? "out" : "error",
					branch_runs: Object.fromEntries(branches.map(([name]) => [name, `run_${name}`])),
					...(well ? { output: {} } : { error: { message: "A branch failed." } }),
				})
				if (!well) {
					return false
				}
				at = nameIn(then["out"])
			} else {
				return assert.fail(`no such step here: ${at}`)
			}
		}
		return true
	}
	return { well: path(graph.start, new Map()), ran, said }
}

const going = (graph: Graph, ran: ReadonlyArray<RanStep>): Graph => {
	const next = resumed(graph, ran)
	if ("why" in next) {
		return assert.fail(next.why)
	}
	// the agent service takes what a retry is sent, as it took the first
	assert.deepStrictEqual(graphProblems(next.graph), [])
	return next.graph
}

describe("what a retry is sent", () => {
	it("gives the step that failed what the steps before it answered, and runs none of them again", () => {
		const graph = graphFor("read", {
			read: ask("Read {{trigger.body.title}}", "file"),
			file: ask("File <{{nodes.read.output.text}}>", "tell"),
			tell: ask("Tell <{{nodes.read.output.text}}>"),
		})
		const first = walk(graph, { body: { title: "x" } }, (said) => said.startsWith("File"))
		assert.isFalse(first.well)
		const again = walk(going(graph, first.ran), { body: { title: "x" } })
		assert.isTrue(again.well)
		assert.deepStrictEqual(again.said, ["File <Read x>", "Tell <Read x>"])
	})

	it("keeps the way a rule went, and a retry of a retry keeps both", () => {
		const graph = graphFor("big", {
			big: {
				kind: "if",
				rules: [
					{
						when: "x",
						next: "one",
						test: { all: [{ value: "{{trigger.body.n}}", op: "is", to: 1 }] },
					},
				],
				otherwise: "other",
			},
			one: ask("One", "two"),
			two: ask("Two <{{nodes.one.output.text}}>", "three"),
			three: ask("Three <{{nodes.two.output.text}}>"),
			other: ask("Other"),
		})
		const given = { body: { n: 1 } }
		const first = walk(graph, given, (said) => said.startsWith("Two"))
		const second = walk(going(graph, first.ran), given, (said) => said.startsWith("Three"))
		assert.deepStrictEqual(second.said, ["Two <One>", "Three <Two <One>>"])
		const third = walk(going(graph, second.ran), given)
		assert.deepStrictEqual([third.well, third.said], [true, ["Three <Two <One>>"]])
	})

	it("goes on at the item a loop's bot failed at, with what the items before it gave", () => {
		const graph = graphFor("each", {
			each: { kind: "loop", items: "{{trigger.body.list}}", max: 5, each: "b", next: "sum" },
			b: ask("Do {{trigger.item}}"),
			sum: ask("Sum {{nodes.each.output}}"),
		})
		const given = { body: { list: ["a", "b", "c", "d"] } }
		const first = walk(graph, given, (said) => said === "Do c")
		const second = walk(going(graph, first.ran), given, (said) => said === "Do d")
		assert.deepStrictEqual(second.said, ["Do c", "Do d"])
		const third = walk(going(graph, second.ran), given)
		const gave = ["a", "b", "c", "d"].map((item) => ({ text: `Do ${item}` }))
		assert.deepStrictEqual(third.said, ["Do d", `Sum ${JSON.stringify(gave)}`])
		// the loop over, what comes after it fails: no item is done again
		const late = walk(graph, given, (said) => said.startsWith("Sum"))
		assert.deepStrictEqual(walk(going(graph, late.ran), given).said, [
			`Sum ${JSON.stringify(gave)}`,
		])
	})

	it("runs again only the branch that failed of an at-once step", () => {
		const graph = graphFor("both", {
			both: { kind: "parallel", branches: ["left", "right"], next: "after" },
			left: ask("Left"),
			right: ask("Right", "more"),
			more: ask("More <{{nodes.right.output.text}}>"),
			after: ask("After"),
		})
		const first = walk(graph, {}, (said) => said.startsWith("More"))
		assert.deepStrictEqual(walk(going(graph, first.ran), {}).said, ["More <Right>", "After"])
		// its branches unread, it isn't guessed that they did nothing
		const unread = first.ran.flatMap(({ branch_runs: _, ...step }) =>
			step.node === "both" ? [step] : [],
		)
		assert.deepStrictEqual(resumed(graph, unread), {
			why: "What the branches of both had done can't be read.",
		})
	})

	it("says so when an answer still to be read is too long to keep, and goes on when none reads it", () => {
		const steps = (reads: string) => ({ read: ask("Read", "file"), file: ask(reads) })
		const ran = [
			{ node: "read", exit: "done", stored_output: { size_bytes: 300_000 } },
			{ node: "file", exit: "error", error: { message: "No." } },
		]
		assert.deepStrictEqual(
			resumed(graphFor("read", steps("File {{nodes.read.output.text}}")), ran),
			{ why: "What read gave back is too long to go on from." },
		)
		assert.deepStrictEqual(walk(going(graphFor("read", steps("File it")), ran), {}).said, [
			"File it",
		])
	})
})
