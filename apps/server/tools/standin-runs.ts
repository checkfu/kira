// What the stand-in's automation runs do: they PLAY their steps, enough for a run to reach kira's own door
// and to hold at a step that asks. Never deployed (see host-standin.ts).
//   http      the request is really sent (a kira action goes to the door address kira put in the graph: set
//             KIRA_DOOR_URL to the stage's own address and it arrives); its answer is the step's output
//   approve   the run waits ("waiting") until POST /v1/automation_runs/:id/approval says approved or declined
//   end       the run ends with its result
//   each      its request is sent, or its script run, for each item in turn; what each gave back is its output
//   code      the script runs here, given `trigger` and `nodes`; an `if` takes its first case whose tests are equal
//   agent     answers "You said: " and its prompt
//   others    pass through with no output, to the node they name next (a step this does not play is said in the log)
// A step's way on is `then.out`, or `then.error` when its request failed; a failure with none ends the run.
import process from "node:process"

type Json =
	| null
	| boolean
	| number
	| string
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }
type Node = { readonly [key: string]: Json }

export type Step = {
	readonly node: string
	/** the kind of step, as the contract names it */
	readonly type: string
	readonly exit: string | null
	readonly started_at: number
	readonly finished_at: number
	readonly output?: Json
	readonly error?: { readonly message: string; readonly type?: string }
}
export interface Run {
	readonly id: string
	readonly automation: string
	readonly at: string
	readonly input: Json
	status: "queued" | "running" | "waiting" | "succeeded" | "failed" | "cancelled"
	readonly steps: Array<Step>
	wait: { readonly node: string; readonly visit: number; readonly message: string | null } | null
	error: string | null
	result: Json
}

const MOST_STEPS = 60

const say = (words: string) => process.stdout.write(`${words}\n`)

const isNode = (value: Json | undefined): value is Node =>
	typeof value === "object" && value !== null && !Array.isArray(value)

/** A path read from what a run knows: `trigger.body.run`, `nodes.step.output`. */
const lookup = (known: Json, path: string): Json => {
	let at: Json = known
	for (const part of path.split(".")) {
		at = isNode(at) ? (at[part] ?? null) : null
	}
	return at
}

/** Text with each `{{path}}` put in. */
export const filled = (text: string, known: Json): string =>
	text.replaceAll(/\{\{\s*([\w.]+)\s*\}\}/gu, (_, path: string) => {
		const found = lookup(known, path)
		return typeof found === "string" ? found : found === null ? "" : JSON.stringify(found)
	})

const filledIn = (value: Json, known: Json): Json =>
	typeof value === "string"
		? filled(value, known)
		: Array.isArray(value)
			? value.map((each) => filledIn(each, known))
			: isNode(value)
				? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filledIn(v, known)]))
				: value

/** Where a step goes on: its `then.out`, or its `then.error` when it failed; null ends the run. */
const nextOf = (node: Node, failed: boolean): string | null => {
	const then = node["then"]
	if (typeof then === "string") {
		return failed ? null : then
	}
	if (isNode(then)) {
		const way = failed ? then["error"] : then["out"]
		return typeof way === "string" ? way : null
	}
	const other = node["else"]
	return !failed && typeof other === "string" ? other : null
}

const send = async (
	node: Node,
	known: Json,
): Promise<{ ok: boolean; output: Json; why: string }> => {
	const url = filled(String(node["url"] ?? ""), known)
	const headers = Object.fromEntries(
		Object.entries(isNode(node["headers"]) ? node["headers"] : {}).map(([k, v]) => [
			k,
			filled(String(v), known),
		]),
	)
	const body = node["body"]
	const method = String(node["method"] ?? "GET")
	try {
		const answered = await fetch(url, {
			method,
			headers,
			...(body === undefined || method === "GET"
				? {}
				: {
						body:
							typeof body === "string"
								? filled(body, known)
								: JSON.stringify(filledIn(body, known)),
					}),
		})
		const text = await answered.text()
		let output: Json = text
		try {
			output = JSON.parse(text) as Json
		} catch {
			// not JSON: the text is the output
		}
		return {
			ok: answered.ok,
			output,
			why: answered.ok ? "" : `${method} ${url} answered ${answered.status}`,
		}
	} catch (error) {
		return { ok: false, output: null, why: `${method} ${url} did not answer: ${String(error)}` }
	}
}

/** What a script answers, given what the run knows. */
const ran = async (
	node: Node,
	known: Node,
): Promise<{ ok: boolean; output: Json; why: string }> => {
	try {
		const script = new Function(
			"trigger",
			"nodes",
			`return (async () => {${String(node["script"])}\n})()`,
		) as (trigger: Json, nodes: Json) => Promise<Json | undefined>
		const output = await script(known["trigger"] ?? null, known["nodes"] ?? null)
		return { ok: true, output: output ?? null, why: "" }
	} catch (error) {
		return { ok: false, output: null, why: error instanceof Error ? error.message : String(error) }
	}
}

/** The one value a whole `{{path}}` names, not as text. */
const valueOf = (text: string, known: Json): Json => lookup(known, text.replaceAll(/[{}\s]/gu, ""))

/** A loop, one item after another: what each gave back in order, or the first failure alone. */
const eachOf = async (node: Node, known: Node) => {
	const items = valueOf(String(node["items"]), known)
	const inner = node["do"]
	const most = Number(node["max_items"] ?? 50)
	if (!Array.isArray(items) || items.length > most || !isNode(inner)) {
		const why = `The items must be a list of at most ${most}.`
		return { ok: false, output: null, why, as: "workflow_each_items_invalid" }
	}
	const gave: Array<Json> = []
	for (const [index, item] of items.entries()) {
		const trigger = isNode(known["trigger"]) ? known["trigger"] : {}
		const here = { ...known, trigger: { ...trigger, item, index } } satisfies Node
		const one = inner["type"] === "code" ? await ran(inner, here) : await send(inner, here)
		if (!one.ok) {
			return one
		}
		gave.push(one.output)
	}
	return { ok: true, output: gave, why: "" }
}

/** Where an `if` goes: its first case whose tests all hold, of the one kind of test played. */
const caseOf = (node: Node, known: Json): string | null => {
	const cases = Array.isArray(node["cases"]) ? node["cases"] : []
	const held = cases.find(({ when }) =>
		when.all?.every(
			(test: Node) =>
				test["op"] === "equals" && valueOf(String(test["value"]), known) === test["to"],
		),
	)
	const way = held === undefined ? node["else"] : held.then
	return typeof way === "string" ? way : null
}

const finish = (run: Run, status: "succeeded" | "failed", why: string | null = null) => {
	run.status = status
	run.error = why
	run.wait = null
}

/** Plays a run from `from` until it ends or waits at a step that asks. */
export const play = async (
	run: Run,
	nodes: Readonly<Record<string, Node>>,
	from: string | null,
) => {
	run.status = "running"
	let at = from
	while (at !== null && run.steps.length < MOST_STEPS) {
		const node = nodes[at]
		if (node === undefined) {
			finish(run, "failed", `No step named ${at}.`)
			return
		}
		const known = {
			trigger: { body: run.input, index: 0 },
			nodes: Object.fromEntries(
				run.steps.map((step) => [step.node, { output: step.output ?? null }]),
			),
		} satisfies Node
		const started = Date.now()
		const type = String(node["type"])
		if (type === "approve") {
			run.status = "waiting"
			const message = node["message"]
			run.wait = {
				node: at,
				visit: 1,
				message: typeof message === "string" ? filled(message, known) : null,
			}
			return
		}
		if (type === "end") {
			const result = filledIn(node["result"] ?? null, known)
			run.steps.push({
				node: at,
				type,
				exit: null,
				started_at: started,
				finished_at: Date.now(),
				output: result,
			})
			run.result = result
			finish(run, "succeeded")
			return
		}
		if (type === "if") {
			const way = caseOf(node, known)
			run.steps.push({
				node: at,
				type,
				exit: "out",
				started_at: started,
				finished_at: Date.now(),
				output: null,
			})
			at = way
			continue
		}
		if (type === "http" || type === "each" || type === "code") {
			const sent: { ok: boolean; output: Json; why: string; as?: string } =
				type === "http"
					? await send(node, known)
					: type === "each"
						? await eachOf(node, known)
						: await ran(node, known)
			const next = nextOf(node, !sent.ok)
			run.steps.push({
				node: at,
				type,
				exit: sent.ok ? "out" : "error",
				started_at: started,
				finished_at: Date.now(),
				output: sent.output,
				...(sent.ok
					? {}
					: {
							error: { message: sent.why, ...(sent.as === undefined ? {} : { type: sent.as }) },
						}),
			})
			if (!sent.ok) {
				say(`RUN ${run.id} step ${at}: ${sent.why}`)
				if (next === null) {
					finish(run, "failed", sent.why)
					return
				}
			}
			at = next
			continue
		}
		if (type === "agent") {
			const then = node["then"]
			run.steps.push({
				node: at,
				type,
				exit: "done",
				started_at: started,
				finished_at: Date.now(),
				output: { summary: `You said: ${filled(String(node["prompt"] ?? ""), known)}` },
			})
			at = isNode(then) && typeof then["done"] === "string" ? then["done"] : null
			continue
		}
		if (type !== "transform") {
			say(`UNPLAYED step ${at} of type ${type}: passed through with no output`)
		}
		run.steps.push({
			node: at,
			type,
			exit: "out",
			started_at: started,
			finished_at: Date.now(),
			output: null,
		})
		at = nextOf(node, false)
	}
	finish(run, "succeeded")
}

/** A person's answer to the step a run waits at: on, along its way out, or the run fails as declined. */
export const resolve = async (
	run: Run,
	nodes: Readonly<Record<string, Node>>,
	at: string,
	resolution: "approved" | "declined",
) => {
	if (run.wait?.node !== at) {
		return false
	}
	const node = nodes[at] ?? {}
	const now = Date.now()
	run.wait = null
	run.steps.push({
		node: at,
		type: "approve",
		exit: resolution === "approved" ? "approved" : "declined",
		started_at: now,
		finished_at: now,
		output: resolution,
	})
	const then = node["then"]
	const way = isNode(then)
		? resolution === "approved"
			? then["out"]
			: (then["declined"] ?? then["error"])
		: then
	if (typeof way !== "string") {
		finish(
			run,
			resolution === "approved" ? "succeeded" : "failed",
			resolution === "approved" ? null : "Declined.",
		)
		return true
	}
	await play(run, nodes, way)
	return true
}
