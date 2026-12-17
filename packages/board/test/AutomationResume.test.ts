import type { Schema } from "effect"
import { runInNewContext } from "node:vm"
import { assert, describe, it } from "vitest"
import { fillText } from "../src/AutomationFill.ts"
import { graphOf, keyedAs } from "../src/AutomationGraph.ts"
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

/** What a script gives, or undefined when it throws. */
const gives = (script: string) => {
	try {
		return String(runInNewContext(script))
	} catch {
		return undefined
	}
}

/** kira's door: an action is done once for its change key, and may die before it is done or after. */
const makeDoor = () => {
	const keys = new Set<string>()
	const did: Array<string> = []
	let dies: { readonly at: string; readonly done: boolean } | null = null
	return {
		did,
		/** The next time this action is asked for, the run dies: having done it, or not. */
		dying: (at: string, done: boolean) => {
			dies = { at, done }
		},
		/** True when the action answered. */
		ask: (action: string, key: string): boolean => {
			const dead = dies?.at === action ? dies : null
			if (!keys.has(key) && dead?.done !== false) {
				keys.add(key)
				did.push(action)
			}
			dies = dead === null ? dies : null
			return dead === null
		},
	}
}

/**
 * Walks a workflow as the agent service does. A bot's step answers its own words, or fails; an
 * action asks `door`, under the key it was sent with.
 */
const walk = (
	graph: Graph,
	trigger: Json,
	fails: (said: string) => boolean = () => false,
	door = makeDoor(),
	run = "run_1",
	answers: (said: string) => string = (said) => said,
) => {
	const asks = (node: Json | undefined, step: string, index: number | null): boolean => {
		const key = String(recordOf(recordOf(node)["headers"])["Idempotency-Key"])
			.replace("{{trigger.body.run}}", run)
			.replace("{{trigger.index}}", String(index))
		return door.ask(index === null ? step : `${step} ${index}`, key)
	}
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
				const text = answers(words)
				outputs.set(at, { text })
				ran.push({ node: at, exit: "done", output: { text } })
				at = nameIn(then["done"])
			} else if (node["type"] === "code") {
				const given = JSON.stringify({
					trigger,
					nodes: Object.fromEntries([...outputs].map(([id, output]) => [id, { output }])),
				})
				const text = gives(
					`JSON.stringify((({ trigger, nodes }) => { ${String(node["script"])} })(${given}))`,
				)
				if (text === undefined) {
					ran.push({ node: at, exit: "error", error: { message: "It threw." } })
					return false
				}
				const output: Json = JSON.parse(text)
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
			} else if (node["type"] === "http" || node["type"] === "each") {
				const step = at
				const items = node["type"] === "each" ? recordOf(body)["list"] : undefined
				const well = isList(items)
					? items.every((_, index) => asks(node["do"], step, index))
					: asks(node, step, null)
				ran.push({
					node: at,
					exit: well ? "out" : "error",
					...(well ? { output: {} } : { error: { message: "It died." } }),
				})
				if (!well) {
					return false
				}
				outputs.set(at, {})
				at = nameIn(then["out"])
			} else if (node["type"] === "parallel") {
				const branches = Object.entries(recordOf(node["branches"]))
				const place = ran.length
				const went = branches.map(([, branch]) => path(nameIn(recordOf(branch)["start"]), outputs))
				const well = went.every(Boolean)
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

	describe("with a decision", () => {
		const graph = graphFor("urgent", {
			urgent: { kind: "decide", question: "Is it urgent?", paths: { Yes: "page", No: "file" } },
			page: ask("Page", null),
			file: ask("File it as {{nodes.urgent.output.answer}}", null),
		})
		/** Answers the question with each of these in turn. */
		const judge = (...answers: ReadonlyArray<string>) => {
			const left = [...answers]
			return (words: string) =>
				words.startsWith("Is it urgent?") ? (left.shift() ?? "nothing") : words
		}
		const asked = (
			sent: Graph,
			answers: (said: string) => string,
			fails?: (said: string) => boolean,
		) => walk(sent, {}, fails, undefined, undefined, answers)

		it("goes the way of the answer, and asks once more for one that is none of them", () => {
			const first = asked(graph, judge("no."))
			assert.deepStrictEqual([first.well, first.said.at(-1)], [true, "File it as No"])
			const second = asked(graph, judge("Perhaps", "Yes"))
			assert.deepStrictEqual([second.well, second.said.at(-1)], [true, "Page"])
			const never = asked(graph, judge("Perhaps", "Maybe"))
			assert.deepStrictEqual([never.well, never.said.length], [false, 2])
		})

		it("keeps an answer it had, and asks again when it had none", () => {
			const later = asked(graph, judge("Perhaps", "No"), (words) => words.startsWith("File it"))
			assert.isFalse(later.well)
			assert.deepStrictEqual(walk(going(graph, later.ran), {}).said, ["File it as No"])
			const never = asked(graph, judge("Perhaps", "Maybe"))
			const again = asked(going(graph, never.ran), judge("Hm", "Yes"))
			assert.deepStrictEqual([again.well, again.said.at(-1)], [true, "Page"])
		})
	})

	it("asks a bot again that stopped needing something: it was not done", () => {
		const graph = graphFor("read", { read: ask("Read", "file"), file: ask("File it") })
		const stopped = [
			{ node: "read", exit: "done", output: { text: "x" } },
			{ node: "file", exit: "needs_action", output: { text: "Which one?" } },
		]
		assert.deepStrictEqual(walk(going(graph, stopped), {}).said, ["File it"])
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

describe("an action a run did", () => {
	const act = (next: string | null): Step => ({
		kind: "act",
		command: "IssueFile",
		input: { title: "x" },
		next,
	})
	const chain = graphFor("one", { one: act("two"), two: act("three"), three: act(null) })
	const loop = graphFor("each", {
		each: { kind: "loop", items: "{{trigger.body.list}}", max: 5, each: "one", next: "last" },
		one: act(null),
		last: act(null),
	})
	const atOnce = graphFor("both", {
		both: { kind: "parallel", branches: ["left", "right"], next: "last" },
		left: act(null),
		right: act("more"),
		more: act(null),
		last: act(null),
	})

	// each of its actions, in order, for a run that dies at any one of them and at any one again
	const flows: ReadonlyArray<readonly [string, Graph, ReadonlyArray<string>]> = [
		["a chain", chain, ["one", "two", "three"]],
		["a loop", loop, ["each 0", "each 1", "each 2", "last"]],
		["two at once", atOnce, ["left", "right", "more", "last"]],
	]
	it.each(flows)(
		"is never done again by a retry, or by a retry of that: %s",
		(_, graph, actions) => {
			const given = { body: { list: ["a", "b", "c"] } }
			for (const first of actions) {
				for (const second of actions.slice(actions.indexOf(first))) {
					for (const [done, again] of [
						[false, false],
						[false, true],
						[true, false],
						[true, true],
					] as const) {
						const door = makeDoor()
						const retried = (ran: ReadonlyArray<RanStep>, run: string) =>
							walk(keyedAs(going(graph, ran), "run_1"), given, undefined, door, run)
						door.dying(first, done)
						const died = walk(graph, given, undefined, door)
						assert.isFalse(died.well)
						door.dying(second, again)
						const diedAgain = retried(died.ran, "run_2")
						// what another branch did by then isn't asked for again, so the run can't die there
						assert.isTrue(diedAgain.well || retried(diedAgain.ran, "run_3").well)
						assert.deepStrictEqual(door.did.toSorted(), [...actions].toSorted())
					}
				}
			}
		},
	)
})
