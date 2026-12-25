import type { Definition, Policies, Problem, Retries, Step } from "./Automations.ts"
import { formatScript } from "./AutomationFormat.ts"
import { serviceWhen } from "./RuleTests.ts"
import {
	ACT_ADDRESS_AT,
	ACT_BODY_MOST,
	ACT_BOUNDARY_AT,
	ACT_BOUNDARY_LENGTH,
	ACT_RUN_HEADER,
	ACT_SECRET_AT,
	ACT_SECRET_HEADER,
	ACT_STEP_HEADER,
	bodyFits,
	bodyOf,
	templatedIn,
} from "./AutomationActWire.ts"
import {
	BACK,
	botLoopNodes,
	botLoopOf,
	botLoopProblem,
	ITEM,
	listProblem,
	MORE,
} from "./AutomationBotLoop.ts"
import { graphProblems, reachedOnly } from "./AutomationGraphRules.ts"
import { decideNodes, decideProblem, JUDGE } from "./AutomationDecide.ts"
import { stepBotAt } from "./AutomationStepBots.ts"
import {
	TOOL_CREDENTIAL_AT,
	TOOL_VAULT_AT,
	actionOfStep,
	apiOperationOf,
	methodEffectOf,
	stricterEffectOf,
	toolNameOf,
	toolServerAt,
} from "./AutomationTools.ts"
import { isList, isRecord } from "./JsonValues.ts"
import { answer, strictest } from "./Outward.ts"
import type { Answer } from "./Outward.ts"
import { secretHeader, secretProblems } from "./SecretRefs.ts"
import type { SecretOf } from "./SecretRefs.ts"
import {
	hiddenHeader,
	requestWords,
	SECRET_HEADER,
	SECRET_PATH,
	SECRET_SHOWN,
} from "./WebHeaders.ts"

/**
 * An automation's version as the workflow Checkfu runs: one node per step, under the step's own id.
 * Texts pass through as they are, so `{{trigger.body.x}}` and `{{nodes.<step>.output}}` read what
 * the trigger sent and what a step gave back. What Checkfu has no node for, or what needs a
 * connection kira does not hold yet, comes back as a problem instead.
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

/**
 * A version's graph, or every reason it can't be sent: what kira can't write as one, and what the
 * agent service would refuse (AutomationGraphRules.ts). Asked as a draft is saved, as a version is
 * turned on and as it is sent, so all three say the same.
 *
 * `turnedOnOnce` says whether another automation has ever been turned on, for a step that runs one:
 * it has a version to run.
 */
export const graphOf = (
	definition: Definition,
	turnedOnOnce: (automation: string) => boolean,
	policies: Policies = {},
	how: { readonly dry?: boolean; readonly count?: boolean; readonly secretOf?: SecretOf } = {},
): Translated => {
	// a dry run sends nothing, and a count only counts, so neither needs a secret: where one
	// would go, a dry run says so. A real one is given each by the agent service, which is told
	// only where the value is kept
	const secretOf =
		how.dry === true || how.count === true ? undefined : (how.secretOf ?? (() => undefined))
	const problems: Array<Problem> =
		secretOf === undefined ? [] : [...secretProblems(definition.steps, secretOf)]
	const nodes: Record<string, Node> = {}
	// where a run comes to a step first, when that is not the step: its yes, or a loop's next item
	const entered = new Map<string, string>()
	const to = (target: Json): Json =>
		typeof target === "string" ? (entered.get(target) ?? target) : target
	const made = (written: Readonly<Record<string, Node>>): Translated => {
		const all = {
			start: entered.get(definition.start) ?? definition.start,
			nodes: Object.fromEntries(
				Object.entries(written).map(([id, node]) => [
					id,
					KIRAS.some((own) => id.endsWith(own)) ? node : retarget(node, to),
				]),
			),
		}
		// the agent service refuses a step nothing leads to: what comes after one turned off is left out
		const off = [...entered.values()].some((id) => id.endsWith(OFF))
		const graph = off ? reachedOnly(all) : all
		// a count is kept even when the service would refuse it: the budget is what it came to say
		if (how.count === true) {
			return { graph }
		}
		const refused = graphProblems(graph)
		return refused.length > 0 ? { problems: refused } : { graph }
	}
	// a step a loop runs for each item lives inside that loop, not as a node of its own
	const inline = new Set(
		Object.values(definition.steps).flatMap((step) => (step.kind === "loop" ? [step.each] : [])),
	)
	for (const [id, step] of Object.entries(definition.steps)) {
		if (inline.has(id)) {
			continue
		}
		const looped = botLoopOf(definition, id)
		const node =
			step.kind === "decide"
				? decideMade(id, step)
				: looped === undefined
					? nodeOf(id, step, definition, turnedOnOnce, secretOf)
					: botLoopMade(id, looped, definition)
		if ("why" in node) {
			problems.push({ step: id, why: node.why })
		} else if ("nodes" in node) {
			const own = Object.keys(node.nodes).filter(
				(name) => name !== id && name !== looped?.loop.each,
			)
			if (own.some((name) => name in definition.steps)) {
				problems.push({ step: id, why: `Rename ${own.join(", ")}: kira puts its own there.` })
			}
			Object.assign(nodes, node.nodes)
			entered.set(id, node.first)
		} else {
			nodes[id] = node.node
		}
	}
	if (problems.length > 0) {
		return { problems }
	}
	// a filter's way out when its test fails: the run ends, and the host says it ended there
	for (const [id, step] of Object.entries(definition.steps)) {
		if (step.kind === "if" && step.filter === true && nodes[id] !== undefined) {
			nodes[`${id}${FILTERED_NODE}`] = { type: "end", result: "Filtered out" }
		}
	}
	// a dry run sends nothing: each outward step says what it would have sent, so nothing waits for a yes
	if (how.dry === true) {
		return made(
			Object.fromEntries(
				Object.entries(nodes).map(([id, node]) => {
					const step = definition.steps[id]
					// the action a loop runs for each item, when it is one
					const body = step?.kind === "loop" ? definition.steps[step.each] : undefined
					// an action says what it would do, and the node that would reach kira is never in a dry run
					return [
						id,
						step?.kind === "act"
							? { ...dryActOf(step), then: node["then"] ?? null }
							: step?.kind === "tool"
								? { ...dryToolOf(step), then: node["then"] ?? null }
								: step?.kind === "loop" && body?.kind === "act"
									? { ...node, do: dryActOf(body) }
									: dryOf(node),
					]
				}),
			),
		)
	}
	// each outward step answers to its policy (Outward.ts), clean and marked: a run straight on, a
	// person's yes first, showing its exact input, or an end that says nothing went out
	for (const [id, step] of Object.entries(definition.steps)) {
		if (inline.has(id)) {
			continue
		}
		const policy = strictest(
			(step.kind === "loop" ? [id, step.each] : [id]).map((each) => policies[each] ?? "always"),
		)
		const clean = answer(policy, false)
		const marked = answer(policy, true)
		if (clean === "run" && marked === "run") {
			continue
		}
		const shown = askedOf(step, definition)
		if (shown === undefined) {
			continue
		}
		const gate = `${id}${GATE}`
		const ask = `${id}${ASK}`
		const off = `${id}${OFF}`
		if (gate in definition.steps || ask in definition.steps || off in definition.steps) {
			return {
				problems: [{ step: id, why: `Rename ${gate}, ${ask} or ${off}: kira puts its yes there.` }],
			}
		}
		const target = (answered: Answer): string => {
			if (answered === "ask") {
				nodes[ask] = {
					type: "approve",
					message: shown,
					then: { approved: id, declined: null, timed_out: null },
				}
				return ask
			}
			if (answered === "refuse") {
				nodes[off] = { type: "end", result: `${id} is turned off: nothing went out.` }
				return off
			}
			return id
		}
		const whenClean = target(clean)
		const whenMarked = target(marked)
		if (whenClean === whenMarked) {
			entered.set(id, whenClean)
			continue
		}
		entered.set(id, gate)
		nodes[gate] = {
			type: "if",
			cases: [
				{
					when: { all: [{ value: "{{trigger.body.outside}}", op: "equals", to: true }] },
					then: whenMarked,
				},
			],
			else: whenClean,
		}
	}
	return made(nodes)
}

/** A decision as the nodes it is asked and read by, or why it can't be. */
const decideMade = (id: string, step: Extract<Step, { readonly kind: "decide" }>) => {
	const why = decideProblem(step)
	return why === null ? { first: `${id}${JUDGE}`, nodes: decideNodes(id, step) } : { why }
}

/** A loop with a bot's step as the nodes it goes round by, or why it can't. */
const botLoopMade = (
	id: string,
	looped: NonNullable<ReturnType<typeof botLoopOf>>,
	definition: Definition,
) => {
	const why = botLoopProblem(looped.loop)
	return why === null
		? { first: `${id}${ITEM}`, nodes: botLoopNodes(id, looped, agentOf(looped.each, definition)) }
		: { why }
}

// what a dry run shows in place of a secret: a dry run's answer is kept in its run, where anyone in
// the workspace reads it
export { SECRET_SHOWN }

/**
 * Fills a step's texts the way Checkfu fills them, inside a code step, from what the trigger sent
 * and what each step gave back. Checkfu hands a code step those two as `trigger` and `nodes`.
 */
const FILL = [
	"const scope = { trigger, nodes };",
	'const read = (path) => path.trim().split(".").reduce((at, key) => (at === null || at === undefined ? undefined : at[key]), scope);',
	`const secret = ${SECRET_PATH.toString()};`,
	`const SECRET_SHOWN = ${JSON.stringify(SECRET_SHOWN)};`,
	String.raw`const fill = (text) => text.replace(/\{\{([^}]+)\}\}/g, (_, path) => { if (secret.test(path)) { return SECRET_SHOWN; } const value = read(path); return value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value); });`,
].join("\n")

/** A text as the script fills it at run time; anything else as nothing. */
const filled = (value: Json | undefined) =>
	typeof value === "string" ? `fill(${JSON.stringify(value)})` : "null"

/** A code step that answers with what a request would have sent, its texts filled. */
const wouldSend = (node: Node) => {
	const headers = isRecord(node["headers"])
		? `{ ${Object.entries(node["headers"])
				.map(
					([name, value]) =>
						`${JSON.stringify(name)}: ${
							typeof value === "string" && hiddenHeader(name, value)
								? JSON.stringify(SECRET_SHOWN)
								: filled(value)
						}`,
				)
				.join(", ")} }`
		: "{}"
	return {
		type: "code",
		script: `${FILL}\nreturn { dry: true, would_send: { method: ${JSON.stringify(node["method"] ?? "GET")}, url: ${filled(node["url"])}, headers: ${headers}, body: ${filled(node["body"])} } };`,
	} satisfies Node
}

/**
 * A node as a dry run has it: a request, or a loop's request, answers with what it would have sent
 * instead of sending it. Every other node is as it was; another automation run as a step is run
 * dry by kira.
 */
const dryOf = (node: Node) => {
	const then = node["then"] ?? null
	if (node["type"] === "http") {
		return { ...wouldSend(node), then } satisfies Node
	}
	if (node["type"] === "each" && isRecord(node["do"]) && node["do"]["type"] === "http") {
		return { ...node, do: wouldSend(node["do"]) } satisfies Node
	}
	return node
}

/** How long a run waits for another automation it runs as a step: a day, in seconds. */
const SUB_WAIT = 24 * 60 * 60

/** Where kira puts the yes an outward step waits for: a branch on whether the run is marked, then the ask. */
const GATE = "__gate"
export const ASK = "__ask"
export const OFF = "__off"

/** The steps kira writes itself: where they go on to is said already. */
const KIRAS = [GATE, ASK, OFF, MORE, BACK, JUDGE]

/** What a person is shown before an outward step runs: its request as Checkfu will send it. */
const askedOf = (step: Step, definition: Definition): string | undefined => {
	if (step.kind === "web") {
		return requestWords(step)
	}
	if (step.kind === "tool") {
		return `Calls ${toolNameOf(step) ?? "a tool"} of connection ${step.connection ?? "?"} with:\n${JSON.stringify(step.input, null, 2)}`
	}
	if (step.kind === "loop") {
		const each = definition.steps[step.each]
		const inner = each === undefined ? undefined : askedOf(each, definition)
		return inner === undefined ? undefined : `For each of ${step.items}:\n${inner}`
	}
	return undefined
}

/** The most of one step's output a trace answers with, in characters of its JSON. */
export const OUTPUT_MOST = 8192

/** Whether what stands under this name is a credential, by the name alone. */
export const hidesUnder = (name: string): boolean =>
	SECRET_HEADER.test(name) || SECRET_PATH.test(name)

/** A value with anything named like a credential put out of sight. */
export const hiddenOutput = (value: Json): Json =>
	isList(value)
		? value.map(hiddenOutput)
		: isRecord(value)
			? Object.fromEntries(
					Object.entries(value).map(([name, inside]) => [
						name,
						hidesUnder(name) ? SECRET_SHOWN : hiddenOutput(inside),
					]),
				)
			: value

/**
 * What a step gave back, as a trace shows it: a credential's value hidden by its name, as a dry run
 * hides one, and at most OUTPUT_MOST characters, cut with "…".
 */
export const shownOutput = (output: Json): Json => {
	const shown = hiddenOutput(output)
	const text = JSON.stringify(shown)
	return text.length > OUTPUT_MOST ? `${text.slice(0, OUTPUT_MOST)}…` : shown
}

/** A node with each step it goes to passed through `to`. */
const retarget = (node: Node, to: (target: Json) => Json) => {
	const then = node["then"]
	const cases = node["cases"]
	const branches = node["branches"]
	return {
		...node,
		// a branch begins where its step now is: at its gate, when it has one
		...(isRecord(branches)
			? {
					branches: Object.fromEntries(
						Object.entries(branches).map(([name, branch]) => [
							name,
							isRecord(branch) ? { ...branch, start: to(branch["start"] ?? null) } : branch,
						]),
					),
				}
			: {}),
		...(isRecord(then)
			? {
					then: Object.fromEntries(
						Object.entries(then).map(([exit, target]) => [exit, to(target)]),
					),
				}
			: {}),
		...("else" in node ? { else: to(node["else"] ?? null) } : {}),
		...(isList(cases)
			? {
					cases: cases.map((each) =>
						isRecord(each) ? { ...each, then: to(each["then"] ?? null) } : each,
					),
				}
			: {}),
	} satisfies Node
}

/** The node a filter's failing test goes to: its step's name and this. A run through it was filtered out. */
export const FILTERED_NODE = "__filtered"

type Made = { readonly node: Node } | { readonly why: string }

const nodeOf = (
	id: string,
	step: Exclude<Step, { readonly kind: "decide" }>,
	definition: Definition,
	turnedOnOnce: (automation: string) => boolean,
	secretOf: SecretOf | undefined,
): Made => {
	switch (step.kind) {
		case "agent":
			return { node: agentOf(step, definition) }
		case "web":
			return {
				node: {
					...webOf(step, secretOf, keyOf(step, id)),
					then: { out: step.next, error: step.failed ?? null },
				},
			}
		case "code":
			return step.tools.length > 0
				? { why: "Code that calls tools needs connected apps, which kira does not hold yet." }
				: {
						node: {
							type: "code",
							script: step.script,
							then: { out: step.next, error: step.failed ?? null },
						},
					}
		case "act":
			return actOf(step, id)
		case "tool":
			return toolOf(step)
		case "if":
			return {
				node: {
					type: "if",
					cases: step.rules.map((rule) => ({
						// a rule with a comparison is that comparison; one with only text holds when the text
						// reads as true: the word or the value
						when:
							rule.test === undefined
								? {
										any: [
											{ value: rule.when, op: "equals", to: true },
											{ value: rule.when, op: "equals", to: "true" },
										],
									}
								: serviceWhen(rule.test),
						then: rule.next,
					})),
					// a filter ends the run, filtered out, where an if goes to its Otherwise
					else: step.filter === true ? `${id}${FILTERED_NODE}` : step.otherwise,
				},
			}
		case "loop": {
			const each = definition.steps[step.each]
			if (each === undefined) {
				return { why: `It runs ${step.each} for each item, and there is no such step.` }
			}
			const list = listProblem(step.items)
			if (list !== null) {
				return { why: list }
			}
			// An action in a loop is keyed by run, step and item (`trigger.index`, the zero-based place
			// the host gives each item), so each item acts once and a retry after one fails repeats none
			// of those before it
			if (each.kind === "act") {
				const request = actRequestOf(each, step.each, true)
				return "why" in request
					? request
					: {
							node: {
								type: "each",
								items: step.items,
								max_items: step.max,
								do: request.node,
								then: { out: step.next, error: null },
							},
						}
			}
			// A web request is keyed the same way: one key for every item would let a receiver drop all
			// but the first, and none would have a retry send again what went already (KIR-179).
			const change = each.kind === "web" ? keyOf(each, step.each) : undefined
			const action =
				each.kind === "web"
					? webOf(each, secretOf, change === undefined ? undefined : `${change}-{{trigger.index}}`)
					: each.kind === "code" && each.tools.length === 0
						? { type: "code", script: each.script }
						: undefined
			return action === undefined
				? {
						why: "A loop runs a bot, a kira action, a web request or code with no tools for each item.",
					}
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
		case "sub":
			if (step.requireResult || step.mapping !== undefined) {
				return {
					why: "The agent service can signal completion only. Use two local automations for mapped inputs or a child result.",
				}
			}
			// kira runs the other automation itself, through its own admitting, and wakes this run
			// when that one is done; a run that never wakes is given up after SUB_WAIT
			return !turnedOnOnce(step.automation)
				? { why: "The automation it runs has not been turned on yet." }
				: {
						node: {
							type: "wait",
							until: { signal: id, timeout: SUB_WAIT },
							then: { out: step.next, timed_out: null },
						},
					}
		case "end":
			return {
				node: step.result === undefined ? { type: "end" } : { type: "end", result: step.result },
			}
		case "parallel":
			// each branch a chain of its own from the step named, to its end; then on together
			return {
				node: {
					type: "parallel",
					branches: Object.fromEntries(
						step.branches.map((branch) => [branch, { type: "inline", start: branch }]),
					),
					then: { out: step.next, error: null },
				},
			}
		case "chat":
			// a chat step asks its bot in kira's own conversations: the agent service holds no chat
			// of a person's, so a flow that asks one can't also hold steps that need the service
			return {
				why: "A chat step runs in kira, so it can't share a flow with steps that need the agent service.",
			}
		case "transform":
			// the agent service's own transform node maps a list; a format step makes one text or JSON
			// from what the run holds, so it is a code step of its own, with no tools
			return {
				node: {
					type: "code",
					script: formatScript(step.template),
					then: { out: step.next, error: null },
				},
			}
	}
	return { why: `${id} is a step of no known kind.` }
}

/** A bot's step: a session of its own, the automation's bot's or another's. */
const agentOf = (step: Extract<Step, { readonly kind: "agent" }>, definition: Definition) =>
	({
		type: "agent",
		// another bot's own session, not the automation's: placeholders until it is sent
		...(step.bot === undefined || step.bot === definition.bot
			? {}
			: {
					agent: { type: "agent", id: stepBotAt(step.bot), version: 1 },
					vault_ids: [stepBotAt(step.bot)],
				}),
		prompt: step.prompt,
		then: { done: step.next, needs_action: null, error: null },
	}) satisfies Node

type Web = Extract<Step, { readonly kind: "web" }>

/** How a change key begins: with the run, as the agent service fills it in. */
const RUN_KEY = "kira-{{trigger.body.run}}-"

/** The graph asking under another run's change keys: a retry's, so what that run did is done once. */
export const keyedAs = (graph: Graph, run: string): Graph => {
	const headed = (node: Node) => {
		const { headers } = node
		const key = isRecord(headers) ? headers["Idempotency-Key"] : undefined
		return isRecord(headers) && typeof key === "string" && key.startsWith(RUN_KEY)
			? {
					...node,
					headers: { ...headers, "Idempotency-Key": `kira-${run}-${key.slice(RUN_KEY.length)}` },
				}
			: node
	}
	return {
		...graph,
		nodes: Object.fromEntries(
			// a loop's own request, made for each item, is under its `do`
			Object.entries(graph.nodes).map(([name, node]) => [
				name,
				isRecord(node["do"]) ? { ...node, do: headed(node["do"]) } : headed(node),
			]),
		),
	}
}

/**
 * A kira action as a request to kira's own door: the run and the step in headers, a secret in
 * another, and a body of nothing but the values filled in at run time (AutomationActs.ts). Where
 * the address, the secret and the boundary go it holds a placeholder: the runner puts them in when
 * it sends. One change key for the run and the step, so a retry acts once.
 */
const actRequestOf = (
	step: Extract<Step, { readonly kind: "act" }>,
	id: string,
	/** in a loop: the change key names the item too, so a retry after item 6 repeats none of 1 to 5 */
	forEachItem = false,
): Made => {
	const templated = templatedIn(step.input)
	// the boundary is made when the twin is sent, 32 long: measure with that, not the placeholder
	if (!bodyFits(templated, ACT_BOUNDARY_LENGTH)) {
		return {
			why: `Its input is too long for an action: the request is at most ${ACT_BODY_MOST} characters with what it fills in left out.`,
		}
	}
	return {
		node: {
			type: "http",
			method: "POST",
			url: ACT_ADDRESS_AT,
			headers: {
				[ACT_SECRET_HEADER]: ACT_SECRET_AT,
				[ACT_RUN_HEADER]: "{{trigger.body.run}}",
				[ACT_STEP_HEADER]: id,
				"Idempotency-Key": forEachItem ? `${RUN_KEY}${id}-{{trigger.index}}` : `${RUN_KEY}${id}`,
			},
			body: bodyOf(ACT_BOUNDARY_AT, templated),
		},
	}
}

/** An act step on its own: its request, and where it goes next or when it fails. */
const actOf = (step: Extract<Step, { readonly kind: "act" }>, id: string): Made => {
	const request = actRequestOf(step, id)
	return "why" in request
		? request
		: { node: { ...request.node, then: { out: step.next, error: step.failed ?? null } } }
}

/**
 * A tool step: a call of one tool of a connection's server. Its address, its vault and its
 * credential are placeholders the runner replaces as it sends, by asking the host which credential
 * in the bot's vault is for that server; none of it is kept here. The call is never repeated on a
 * failure: only a person says a tool may be, and nothing here does — but an API action whose
 * effective effect is a read says so on the node itself, for the host to repeat it safely.
 */
const toolOf = (step: Extract<Step, { readonly kind: "tool" }>): Made => {
	const { connection, input } = step
	// a stored step names only its tool: it reads as an MCP action with no schema known here
	const action = actionOfStep(step)
	if (connection === null || action === null) {
		return { why: "Name its connection and its action." }
	}
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return { why: "A tool's input is an object of its arguments by name." }
	}
	// an API action's snapshot is the operation as the target takes it; what a call does is the
	// stricter of what its method says and what the snapshot says, so a DELETE said to read is
	// still destructive
	const operation = action._tag === "Api" ? apiOperationOf(action) : null
	const read =
		operation !== null &&
		stricterEffectOf(methodEffectOf(operation.method), operation.effect) === "read"
	return {
		node: {
			type: "tool",
			target:
				action._tag === "Mcp"
					? { type: "mcp", url: toolServerAt(connection), name: action.tool }
					: operation === null
						? { type: "openapi", url: toolServerAt(connection), operation: action.operation }
						: { type: "openapi", url: toolServerAt(connection), operation },
			vault_id: TOOL_VAULT_AT,
			credential_id: TOOL_CREDENTIAL_AT,
			...(read ? { idempotent: true } : {}),
			arguments: input,
			then: { out: step.next, error: step.failed ?? null },
		},
	}
}

/** What a dry run says of a tool step: the call it would make, with its texts filled; nothing is sent. */
const dryToolOf = (step: Extract<Step, { readonly kind: "tool" }>) =>
	({
		type: "code",
		script: `${FILL}\nconst text = ${filled(JSON.stringify(step.input))};\nlet input;\ntry { input = JSON.parse(text); } catch (_) { input = text; }\nreturn { dry: true, would_do: { connection: ${JSON.stringify(step.connection)}, action: ${JSON.stringify(step.action)}, input } };`,
	}) satisfies Node

/** What a dry run says of an act step: what it would do, with its texts filled; nothing is sent. */
const dryActOf = (step: Extract<Step, { readonly kind: "act" }>) =>
	({
		type: "code",
		script: `${FILL}\nconst text = ${filled(JSON.stringify(step.input))};\nlet input;\ntry { input = JSON.parse(text); } catch (_) { input = text; }\nreturn { dry: true, would_do: { command: ${JSON.stringify(step.command)}, input } };`,
	}) satisfies Node

/**
 * A request as Checkfu sends it: its own headers, then kira's key unless it names one itself. A
 * header that names a secret is left out, and the request names where the secret is kept instead:
 * Checkfu writes the header as the request goes out, so its value is in no workflow, run or trace.
 */
const webOf = (step: Web, secretOf: SecretOf | undefined, key?: string) => {
	const named = secretOf === undefined ? undefined : secretHeader(step)
	const secret = named === undefined ? undefined : secretOf?.(named.name)
	const own = Object.fromEntries(
		Object.entries(step.headers ?? {}).filter(([name]) => name !== named?.header),
	)
	const keyed = Object.keys(own).some((name) => name.toLowerCase() === "idempotency-key")
	const headers = key === undefined || keyed ? own : { ...own, "Idempotency-Key": key }
	return {
		type: "http",
		method: step.method,
		url: step.url,
		...(Object.keys(headers).length === 0 ? {} : { headers }),
		...(secret === undefined
			? {}
			: { credential: { vault_id: secret.vault, credential_id: secret.credential } }),
		...(step.body === undefined ? {} : { body: step.body }),
		...(step.method === "GET" ? retryOf(step.retries) : {}),
	} satisfies Node
}

/** A request's retries as the agent service takes them: attempts in all, and the pause between. */
const retryOf = (retries: Retries | undefined) =>
	retries === undefined
		? {}
		: { retry: { max_attempts: retries.times + 1, backoff_seconds: retries.backoffSeconds } }

/**
 * A web request that changes something carries one idempotency key for its run and step. A retry
 * runs again with the delivery its run had, the run's id among it, so the key is the same and a
 * request that went already is not sent twice by a receiver that honours it.
 */
const keyOf = (step: Web, id: string): string | undefined =>
	step.method === "GET" ? undefined : `${RUN_KEY}${id}`

/**
 * How many steps a version comes to on the host, with the ones kira adds: a draft's live count, of
 * its definition and its policies alone. It reads no board and no session: a step run as another
 * automation counts as turned on, and a secret counts as kept wherever it will be, so the count
 * stands while the draft is still being built. It is counted as it would be sent, gates and asks
 * and all, and says null when it can't be written at all.
 */
export const automationNodeCountOf = (
	definition: Definition,
	policies: Policies = {},
): number | null => {
	const made = graphOf(definition, () => true, policies, { count: true })
	return "graph" in made ? Object.keys(made.graph.nodes).length : null
}
