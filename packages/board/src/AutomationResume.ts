import type { Schema } from "effect"
import { BACK, ITEM, itemsKept, MORE } from "./AutomationBotLoop.ts"
import { JUDGE, ofDecision } from "./AutomationDecide.ts"
import type { Graph } from "./AutomationGraph.ts"
import { GRAPH_MOST, reachedOnly, SCRIPT_MOST } from "./AutomationGraphRules.ts"
import { isList, isRecord } from "./JsonValues.ts"

// A retry goes on from the step that failed. The agent service starts a run with nothing from any
// other, so a step that read an earlier answer read it as empty. Kira holds those answers: a retry
// is sent the same workflow with each step that was done put as one that does nothing and answers
// what it answered, going the way it went. Nothing done is done again, in an at-once branch too,
// and a loop's bot goes on at the item it failed at.

type Json = Schema.Json
type Node = Graph["nodes"][string]

/** A step a failed run came to, as the agent service tells it: each time it did, in order. */
export interface RanStep {
	readonly node: string
	/** the way out it took */
	readonly exit?: string | null | undefined
	readonly output?: Json | undefined
	/** its answer is kept apart, and was too long to read here when `output` is missing */
	readonly stored_output?: unknown
	readonly branch_runs?: Readonly<Record<string, string>> | undefined
	readonly error?: unknown
}

export type Resumed = { readonly graph: Graph } | { readonly why: string }

const recordOf = (value: Json | undefined) => (isRecord(value) ? value : {})

/** Each way on from a step, by the name the agent service calls it. */
const waysOf = (node: Node): ReadonlyMap<string, Json> =>
	new Map(
		node["type"] === "if"
			? [
					...(isList(node["cases"]) ? node["cases"] : []).map(
						(each, at) => [`case_${at + 1}`, recordOf(each)["then"] ?? null] as const,
					),
					["else", node["else"] ?? null] as const,
				]
			: Object.entries(recordOf(node["then"])),
	)

/**
 * Where a step that was done went next. A step an earlier retry kept says only that it went on: then
 * it is the one of its ways the run came to after it. Undefined when that can't be told.
 */
const wentTo = (node: Node, at: number, ran: ReadonlyArray<RanStep>): Json | undefined => {
	const ways = waysOf(node)
	const said = ways.get(ran[at]?.exit ?? "")
	if (said !== undefined) {
		return said
	}
	const all = new Set(ways.values())
	return all.size === 0 || (all.size === 1 && all.has(null))
		? null
		: ran.slice(at + 1).find((step) => all.has(step.node))?.node
}

/** Whether what still runs reads what a step answered: in a text filled in, or in code. */
const reads = (nodes: ReadonlyArray<Node>, step: string): boolean => {
	const path = new RegExp(String.raw`\bnodes(?:\.|#\/|\[\\?["'])${step}\b`, "u")
	return nodes.some((node) => path.test(JSON.stringify(node)))
}

/** The steps of each loop with a bot's step that had begun and was not over: they go round again. */
const loopsGoing = (graph: Graph, done: ReadonlyMap<string, number>) =>
	[...done.keys()].flatMap((name) => {
		const loop = name.endsWith(ITEM) ? name.slice(0, -ITEM.length) : undefined
		const cases = loop === undefined ? undefined : graph.nodes[`${loop}${MORE}`]?.["cases"]
		const bot = isList(cases) ? recordOf(cases[0])["then"] : undefined
		return loop === undefined || done.has(loop) || typeof bot !== "string" ? [] : [{ loop, bot }]
	})

/**
 * The workflow a retry is sent: the one its automation is sent, with what the failed run had done
 * kept. Or why it can't go on from there, in words: nothing is ever read as empty instead.
 */
export const resumed = (graph: Graph, ran: ReadonlyArray<RanStep>): Resumed => {
	// the last time each step was done; one that failed was not, nor a bot's that needed something
	const done = new Map(
		ran.flatMap((step, at) =>
			step.error === undefined &&
			step.exit !== "needs_action" &&
			graph.nodes[step.node] !== undefined
				? [[step.node, at] as const]
				: [],
		),
	)
	// a decision with no answer is asked again from its beginning: what it was told first is no answer
	for (const judge of Object.keys(graph.nodes).filter((name) => name.endsWith(JUDGE))) {
		const name = judge.slice(0, -JUDGE.length)
		const read = ran.findLast((step) => step.node === name)
		const answered =
			read?.error === undefined && isRecord(read?.output) && read.output["answer"] !== ""
		if (!answered) {
			for (const each of [...done.keys()].filter((node) => ofDecision(name, node))) {
				done.delete(each)
			}
		}
	}
	const nodes = new Map(Object.entries(graph.nodes))
	const live = new Set<string>()
	for (const { loop, bot } of loopsGoing(graph, done)) {
		for (const each of [loop, `${loop}${ITEM}`, `${loop}${MORE}`, bot, `${loop}${BACK}`]) {
			live.add(each)
		}
		const item = `${loop}${ITEM}`
		const at = done.get(item) ?? -1
		const took = ran[at]?.output
		const before = isRecord(took) ? took["gave"] : undefined
		const answered = done.get(bot) ?? -1
		const last = answered > at ? ran[answered] : undefined
		const node = nodes.get(item)
		if (
			!isList(before) ||
			node === undefined ||
			(last !== undefined && last.output === undefined && last.stored_output !== undefined)
		) {
			return { why: `What ${loop} had gathered is too long to go on from.` }
		}
		const script = itemsKept(
			node["script"],
			last === undefined ? before : [...before, last.output ?? null],
		)
		if (script === undefined || script.length > SCRIPT_MOST) {
			return { why: `What ${loop} had gathered is too long to go on from.` }
		}
		nodes.set(item, { ...node, script })
	}
	const kept = new Map<string, Json | undefined>()
	for (const [name, at] of done) {
		const node = graph.nodes[name]
		const type = node?.["type"]
		// an at-once step starts its branches again, and each of them is kept as far as it went
		if (node === undefined || live.has(name) || type === "parallel" || type === "end") {
			continue
		}
		const next = wentTo(node, at, ran)
		if (next === undefined) {
			return { why: `Which way it went after ${name} can't be told.` }
		}
		const step = ran[at]
		const script = `return ${JSON.stringify(step?.output ?? null)};`
		const whole =
			script.length <= SCRIPT_MOST &&
			(step?.output !== undefined || step?.stored_output === undefined)
		kept.set(name, whole ? (step?.output ?? null) : undefined)
		nodes.set(name, {
			type: "code",
			script: whole ? script : "return null;",
			then: { out: next, error: null },
		})
	}
	for (const step of ran) {
		const node = graph.nodes[step.node]
		if (
			node?.["type"] === "parallel" &&
			Object.keys(recordOf(node["branches"])).some(
				(branch) => step.branch_runs?.[branch] === undefined,
			)
		) {
			return { why: `What the branches of ${step.node} had done can't be read.` }
		}
	}
	const all = reachedOnly({ ...graph, nodes: Object.fromEntries(nodes) })
	const runs = Object.entries(all.nodes).flatMap(([name, node]) => (kept.has(name) ? [] : [node]))
	for (const [name, output] of kept) {
		if (output === undefined && reads(runs, name)) {
			return { why: `What ${name} gave back is too long to go on from.` }
		}
	}
	return JSON.stringify(all.nodes).length > GRAPH_MOST
		? { why: "What its steps gave back is too long to go on from." }
		: { graph: all }
}
