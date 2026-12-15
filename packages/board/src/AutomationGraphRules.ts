import type { Graph } from "./AutomationGraph.ts"
import type { Problem } from "./Automations.ts"
import { isList, isRecord } from "./JsonValues.ts"
import type { Schema } from "effect"

// What the agent service refuses a workflow for, asked of one before it is sent. It says no to the
// whole of it, in its own words, only once a person has turned it on: here each reason is found as
// the draft is saved, and said of the step it is about.

type Json = Schema.Json
type Node = Graph["nodes"][string]

/** The most steps the agent service takes, with the ones Kira puts beside a person's. */
export const NODES_MOST = 32
/** The longest name a step has there. */
export const NAME_MOST = 40
const TEXT_MOST = 4096
export const SCRIPT_MOST = 16_384
export const GRAPH_MOST = 100_000
const PATHS_MOST = 16
const COMPARISONS_MOST = 8
const ANSWERS_MOST = 32

/** The headers the agent service writes itself: a secret goes in by its name instead. */
const ITS_OWN_HEADERS: ReadonlySet<string> = new Set([
	"authorization",
	"proxy-authorization",
	"cookie",
	"host",
	"content-length",
	"transfer-encoding",
	"connection",
	"x-checkfu-credential",
])

const NUMERIC: ReadonlySet<Json> = new Set(["gt", "gte", "lt", "lte"])

/** The step a node was made for: Kira puts its own beside a step, each named for it. */
export const stepOfNode = (node: string): string => node.replace(/__[a-z]+$/u, "")

const recordOf = (value: Json | undefined) => (isRecord(value) ? value : {})
const listOf = (value: Json | undefined) => (isList(value) ? value : [])
const names = (values: ReadonlyArray<Json | undefined>) =>
	values.filter((value) => typeof value === "string")

const casesOf = (node: Node) => listOf(node["cases"]).map(recordOf)
const comparisonsOf = (node: Node) =>
	casesOf(node).map((each) => {
		const when = recordOf(each["when"])
		return listOf(when["all"] ?? when["any"]).map(recordOf)
	})

/** Where a node goes on to, but for the way back of one that goes round. */
const nextOf = (node: Node): ReadonlyArray<string> => {
	const repeat = recordOf(node["repeat"])
	return names([
		...casesOf(node).flatMap((each, at) =>
			repeat["exit"] === `case_${at + 1}` ? [] : [each["then"]],
		),
		node["else"],
		...Object.values(recordOf(node["then"])),
		repeat["exhausted"],
	])
}
const branchesOf = (node: Node) =>
	names(Object.values(recordOf(node["branches"])).map((branch) => recordOf(branch)["start"]))

const textsIn = (value: Json | undefined): ReadonlyArray<string> =>
	typeof value === "string"
		? [value]
		: isList(value)
			? value.flatMap(textsIn)
			: isRecord(value)
				? Object.values(value).flatMap(textsIn)
				: []

/** A node's texts the service fills in. A script is handed the values, and nothing in it is filled. */
const filledOf = (node: Node): ReadonlyArray<string> => [
	...["prompt", "result", "message", "url", "body", "items", "input"].flatMap((field) =>
		textsIn(node[field]),
	),
	...textsIn(node["headers"]),
	...textsIn(node["arguments"]),
	...comparisonsOf(node).flatMap((each) => each.flatMap(({ value }) => textsIn(value))),
	...(isRecord(node["do"]) ? filledOf(node["do"]) : []),
]

/** What a text reads: the steps it names, or the first thing in it that can't be read at all. */
const readsOf = (
	text: string,
): { readonly steps: ReadonlyArray<string> } | { readonly bad: string } => {
	const steps: Array<string> = []
	for (let open = text.indexOf("{{"); open !== -1;) {
		const close = text.indexOf("}}", open + 2)
		if (close === -1) {
			return { bad: text.slice(open, open + 40) }
		}
		const inside = text.slice(open + 2, close).trim()
		const pointer = /^(?:trigger|nodes)#\//u.test(inside)
		const path = pointer ? inside.replace("#/", "/").split("/") : inside.split(".")
		const [root, step = "", field = ""] = path
		const known =
			(pointer || !path.some((part) => part === "" || /[{}]/u.test(part))) &&
			(root === "trigger" ||
				(root === "nodes" &&
					(field === "output" ||
						(path.length === 3 && (field === "answer" || field === "probability")))))
		if (!known) {
			return { bad: text.slice(open, close + 2) }
		}
		if (root === "nodes") {
			steps.push(step)
		}
		open = text.indexOf("{{", close + 2)
	}
	return { steps }
}

/** What is wrong with a node by itself. */
const ownProblems = (node: Node): ReadonlyArray<string> => {
	const action = isRecord(node["do"]) ? node["do"] : node
	const headers = Object.keys(recordOf(action["headers"])).map((name) => name.toLowerCase())
	const own = headers.find((name) => ITS_OWN_HEADERS.has(name))
	const comparisons = comparisonsOf(node)
	const question = recordOf(node["question"])
	const script = action["script"]
	return [
		...(filledOf(node).some((text) => text.length > TEXT_MOST)
			? [`One of its texts is longer than ${TEXT_MOST} characters.`]
			: []),
		...(typeof script === "string" && script.length > SCRIPT_MOST
			? [`Its code is longer than ${SCRIPT_MOST} characters.`]
			: []),
		...(own === undefined
			? []
			: [
					`It sets the header ${own}, which the agent service writes itself. ${/authorization|cookie/u.test(own) ? "Sign in with a secret: write {{secrets.NAME}} in the header." : "Take it out."}`,
				]),
		...(new Set(headers).size === headers.length ? [] : ["It sets one header twice."]),
		...(action["type"] === "http" && action["method"] === "GET" && action["body"] !== undefined
			? ["A GET request takes no body."]
			: []),
		...(comparisons.length > PATHS_MOST ? [`It has more than ${PATHS_MOST} paths.`] : []),
		...(comparisons.some((each) => each.length > COMPARISONS_MOST)
			? [`A path compares more than ${COMPARISONS_MOST} things.`]
			: []),
		...(comparisons
			.flat()
			.some(
				({ op, to }) =>
					NUMERIC.has(op ?? null) &&
					typeof to !== "number" &&
					(typeof to !== "string" || to.trim() === "" || !Number.isFinite(Number(to))),
			)
			? ["It asks whether a value is more or less than something that is no number."]
			: []),
		...(node["type"] === "decide" && question["ask"] === "" ? ["It asks nothing."] : []),
		...(Object.keys(recordOf(question["options"])).length > ANSWERS_MOST
			? [`A decision has at most ${ANSWERS_MOST} answers.`]
			: []),
	]
}

/**
 * The nodes a run can come to, each once every way on from it is done, and one a path leads back
 * to, if any does.
 */
const walked = ({ start, nodes }: Graph) => {
	const done: Array<string> = []
	const open = new Set<string>()
	const seen = new Set<string>()
	let round: string | undefined
	const walk = (id: string) => {
		const node = nodes[id]
		if (open.has(id)) {
			round ??= id
		}
		if (seen.has(id) || node === undefined) {
			return
		}
		seen.add(id)
		open.add(id)
		for (const next of [...nextOf(node), ...branchesOf(node)]) {
			walk(next)
		}
		open.delete(id)
		done.push(id)
	}
	walk(start)
	return { done, round }
}

/** A graph without the nodes nothing leads to: what stands after a step that is turned off. */
export const reachedOnly = (graph: Graph): Graph => {
	const reached = new Set(walked(graph).done)
	return {
		...graph,
		nodes: Object.fromEntries(Object.entries(graph.nodes).filter(([id]) => reached.has(id))),
	}
}

/** Every reason the agent service would refuse this workflow, each with the step it is about. */
export const graphProblems = ({ start, nodes }: Graph): ReadonlyArray<Problem> => {
	const all = Object.entries(nodes)
	const problems: Array<Problem> = []
	const say = (node: string | null, why: string) =>
		problems.push({ step: node === null ? null : stepOfNode(node), why })
	if (all.length > NODES_MOST) {
		say(
			null,
			`It comes to ${all.length} steps with the ones Kira adds, and the agent service takes at most ${NODES_MOST}.`,
		)
	}
	if (JSON.stringify(nodes).length > GRAPH_MOST) {
		say(null, `All it says is longer than ${GRAPH_MOST} characters.`)
	}
	for (const [id, node] of all) {
		if (id.length > NAME_MOST) {
			say(
				id,
				`Its name is too long: at most ${NAME_MOST - (id.length - stepOfNode(id).length)} characters, for the step Kira puts beside it.`,
			)
		}
		for (const why of ownProblems(node)) {
			say(id, why)
		}
	}
	const { done, round } = walked({ start, nodes })
	const seen = new Set(done)
	if (round !== undefined) {
		say(round, "A path leads back to it, and a run goes one way: use a loop to do a step again.")
		return problems
	}
	const lost = all.filter(([id]) => !seen.has(id))
	for (const [id] of lost) {
		say(id, "Nothing leads to it.")
	}
	// what has run on every path by the time a step is come to
	const before = new Map<string, ReadonlySet<string>>([[start, new Set()]])
	const reach = (id: string, ran: ReadonlySet<string>) => {
		const known = before.get(id)
		before.set(id, known === undefined ? ran : new Set([...known].filter((each) => ran.has(each))))
	}
	for (const id of done.toReversed()) {
		const node = nodes[id]
		const ran = before.get(id) ?? new Set<string>()
		if (node !== undefined) {
			nextOf(node).forEach((next) => reach(next, new Set([...ran, id])))
			branchesOf(node).forEach((first) => reach(first, ran))
		}
	}
	for (const [id, node] of all) {
		if (!seen.has(id)) {
			continue
		}
		for (const text of new Set(filledOf(node))) {
			const reads = readsOf(text)
			if ("bad" in reads) {
				say(
					id,
					`It reads ${reads.bad}, which is nothing a run has: what started it is {{trigger.body…}}, and what a step gave is {{nodes.step.output}}.`,
				)
				continue
			}
			for (const step of new Set(reads.steps)) {
				if (nodes[step] === undefined) {
					say(id, `It reads what ${step} gave back, and no step it can read has that name.`)
				} else if (before.get(id)?.has(step) !== true) {
					say(
						id,
						`It reads what ${step} gave back, and ${step} has not run before it on every path.`,
					)
				}
			}
		}
	}
	return problems.filter(
		(each, at) =>
			problems.findIndex((other) => other.step === each.step && other.why === each.why) === at,
	)
}
