import type { Definition, Problem, Step } from "./Automations.ts"

/**
 * An automation's version as the workflow Checkfu runs: one node per step, under the step's own id.
 * Texts pass through as they are, so `{{trigger.body.x}}` and `{{nodes.<step>.output}}` read what
 * the trigger sent and what a step gave back. What Checkfu has no node for, or what needs a
 * connection Kira does not hold yet, comes back as a problem instead.
 */

type Json =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }
type Node = { readonly [key: string]: Json }

export interface Graph {
	readonly start: string
	readonly nodes: Readonly<Record<string, Node>>
}

export type Translated = { readonly graph: Graph } | { readonly problems: ReadonlyArray<Problem> }

/** A decision's answers are yes and no, or each a name a step id could be. */
const ANSWER = /^[a-z][a-z0-9_]*$/u

/**
 * `checkfuOf` gives the Checkfu id of another automation, for a step that runs one; undefined
 * while that one has never been sent to Checkfu.
 */
export const graphOf = (
	definition: Definition,
	checkfuOf: (automation: string) => string | undefined,
): Translated => {
	const problems: Array<Problem> = []
	const nodes: Record<string, Node> = {}
	// a step a loop runs for each item lives inside that loop, not as a node of its own
	const inline = new Set(
		Object.values(definition.steps).flatMap((step) => (step.kind === "loop" ? [step.each] : [])),
	)
	for (const [id, step] of Object.entries(definition.steps)) {
		if (inline.has(id)) {
			continue
		}
		const node = nodeOf(id, step, definition, checkfuOf)
		if ("why" in node) {
			problems.push({ step: id, why: node.why })
		} else {
			nodes[id] = node.node
		}
	}
	return problems.length > 0 ? { problems } : { graph: { start: definition.start, nodes } }
}

type Made = { readonly node: Node } | { readonly why: string }

const nodeOf = (
	id: string,
	step: Step,
	definition: Definition,
	checkfuOf: (automation: string) => string | undefined,
): Made => {
	switch (step.kind) {
		case "agent":
			return {
				node: {
					type: "agent",
					prompt: step.prompt,
					then: { done: step.next, needs_action: null, error: null },
				},
			}
		case "web":
			return {
				node: {
					...webOf(step),
					then: { out: step.next, error: step.failed ?? null },
				},
			}
		case "code":
			return step.tools.length > 0
				? { why: "Code that calls tools needs connected apps, which Kira does not hold yet." }
				: {
						node: {
							type: "code",
							script: step.script,
							then: { out: step.next, error: step.failed ?? null },
						},
					}
		case "tool":
			return { why: "A tool step needs a connected app, which Kira does not hold yet." }
		case "if":
			return {
				node: {
					type: "if",
					cases: step.rules.map((rule) => ({
						// a rule holds when its text reads as true: the word or the value
						when: {
							any: [
								{ value: rule.when, op: "equals", to: true },
								{ value: rule.when, op: "equals", to: "true" },
							],
						},
						then: rule.next,
					})),
					else: step.otherwise,
				},
			}
		case "decide":
			return decideOf(step)
		case "loop": {
			const each = definition.steps[step.each]
			if (each === undefined) {
				return { why: `It runs ${step.each} for each item, and there is no such step.` }
			}
			const action =
				each.kind === "web"
					? webOf(each)
					: each.kind === "code" && each.tools.length === 0
						? { type: "code", script: each.script }
						: undefined
			return action === undefined
				? { why: "A loop runs a web request or code with no tools for each item." }
				: {
						node: {
							type: "each",
							items: step.items,
							max_items: step.max,
							do: action,
							then: { out: step.next, error: null },
						},
					}
		}
		case "wait":
			return { node: { type: "wait", for: step.seconds, then: { out: step.next } } }
		case "approve":
			return {
				node: {
					type: "approve",
					message: step.message,
					then: { approved: step.yes, declined: step.no, timed_out: step.no },
				},
			}
		case "sub": {
			const other = checkfuOf(step.automation)
			return other === undefined
				? { why: `It runs ${step.automation}, which has not been turned on yet.` }
				: { node: { type: "run", automation_id: other, then: { out: step.next, error: null } } }
		}
		case "end":
			return {
				node: step.result === undefined ? { type: "end" } : { type: "end", result: step.result },
			}
		case "transform":
		case "parallel":
			return { why: `Checkfu cannot run a ${step.kind} step yet.` }
	}
	return { why: `${id} is a step of no known kind.` }
}

const webOf = (step: Extract<Step, { readonly kind: "web" }>): Node =>
	step.body === undefined
		? { type: "http", method: step.method, url: step.url }
		: { type: "http", method: step.method, url: step.url, body: step.body }

/** Yes and no as Checkfu's yes-or-no question; any other answers as a choice among them. */
const decideOf = (step: Extract<Step, { readonly kind: "decide" }>): Made => {
	const answers = Object.keys(step.paths)
	const bad = answers.find((answer) => !ANSWER.test(answer))
	if (bad !== undefined) {
		return {
			why: `The answer "${bad}" must be lower-case letters, digits and _, starting with a letter.`,
		}
	}
	if ("unsure" in step.paths) {
		return { why: "unsure is the answer a model gives when it is not sure: name yours otherwise." }
	}
	if (answers.length < 2) {
		return { why: "A decision needs two answers at least." }
	}
	const yesNo = answers.length === 2 && "yes" in step.paths && "no" in step.paths
	return {
		node: {
			type: "decide",
			input: "{{trigger.body}}",
			question: yesNo
				? { type: "yes_no", ask: step.question }
				: {
						type: "choose",
						ask: step.question,
						options: Object.fromEntries(
							answers.map((answer) => [answer, answer.replaceAll("_", " ")]),
						),
					},
			// an answer the model is not sure of ends the run, as an answer with no step does
			then: { ...step.paths, unsure: null },
		},
	}
}
