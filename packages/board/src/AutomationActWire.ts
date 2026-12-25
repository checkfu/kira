// What travels between the agent service and kira's door for an act step: how its filled-in values
// are framed, and the names of its headers. No imports: the graph (AutomationGraph.ts) reads this,
// and the allowlist (AutomationActs.ts) reads the door's schemas, which read the graph's owner.

// looked for from its end: from each "{{" of a text of them, it would take time by the square of it
const TEMPLATE = /(?<=\{\{[^}]*)\}\}/u

// How a run's values reach the command. An act step is sent to kira by the agent service as a
// request: the command and the shape of its input are never in it (the route reads them from the
// run's own version), only the values filled in at run time, one piece for each string of the input
// that holds a template, between a boundary made new each time the automation is sent. A value is
// therefore only ever a value: quotes, braces and newlines in it change nothing, and it cannot add
// a field or end the piece it is in without the boundary, which only kira's own graph knows.

// Their names stay out of `x-kira-`, which says who someone is: the door takes every such header off
// what comes from outside, and these are an outside caller's own, believed for the proof alone.

/** The request header that carries the proof (`sha256=<hex>`). Its name says it is a credential. */
export const ACT_SECRET_HEADER = "X-Act-Secret"
/** The run and the step the request is for, as headers: the body carries nothing but values. */
export const ACT_RUN_HEADER = "X-Act-Run"
export const ACT_STEP_HEADER = "X-Act-Step"
/** The most a request body may weigh at the agent service. */
export const ACT_BODY_MOST = 4096
/** How long the boundary is once the runner has made it: 32 hex digits. */
export const ACT_BOUNDARY_LENGTH = 32

/** What the graph holds where the runner puts the address, the secret and the boundary when it sends. */
export const ACT_ADDRESS_AT = "kira-act:"
export const ACT_SECRET_AT = "kira-act-secret"
export const ACT_BOUNDARY_AT = "kira-act-boundary"

type Json =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }

const holdsTemplate = (text: string) => TEMPLATE.test(text)

/** Each string of an input that holds a template, in the order it is read: keys as written, depth first. */
export const templatedIn = (input: Json): ReadonlyArray<string> =>
	typeof input === "string"
		? holdsTemplate(input)
			? [input]
			: []
		: Array.isArray(input)
			? input.flatMap(templatedIn)
			: typeof input === "object" && input !== null
				? Object.values(input).flatMap(templatedIn)
				: []

/** The input with each templated string replaced, in order, by a piece; undefined for a wrong count. */
export const filledInput = (input: Json, pieces: ReadonlyArray<string>): Json | undefined => {
	let next = 0
	const fill = (value: Json): Json => {
		if (typeof value === "string") {
			return holdsTemplate(value) ? (pieces[next++] ?? "") : value
		}
		if (Array.isArray(value)) {
			return value.map(fill)
		}
		if (typeof value === "object" && value !== null) {
			return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, fill(each)]))
		}
		return value
	}
	const filled = fill(input)
	return next === pieces.length ? filled : undefined
}

/** What a request body is for these templated strings: the boundary, then each piece's text and the boundary again. */
export const bodyOf = (boundary: string, templated: ReadonlyArray<string>): string =>
	boundary + templated.map((text) => `\n${text}\n${boundary}`).join("")

/** Whether a body is no more than the agent service takes, with these strings and a boundary this long. */
export const bodyFits = (templated: ReadonlyArray<string>, boundaryLength: number): boolean =>
	bodyOf("b".repeat(boundaryLength), templated).length <= ACT_BODY_MOST

/** The pieces a body holds; undefined for a body that is not framed by its own first line. */
export const piecesOf = (body: string): ReadonlyArray<string> | undefined => {
	const end = body.indexOf("\n")
	const boundary = end < 0 ? body : body.slice(0, end)
	if (!/^[0-9a-f]{32}$/u.test(boundary)) {
		return undefined
	}
	const pieces: Array<string> = []
	let at = boundary.length
	while (at < body.length) {
		if (body[at] !== "\n") {
			return undefined
		}
		const stop = body.indexOf(`\n${boundary}`, at + 1)
		if (stop < 0) {
			return undefined
		}
		pieces.push(body.slice(at + 1, stop))
		at = stop + 1 + boundary.length
	}
	return pieces
}
