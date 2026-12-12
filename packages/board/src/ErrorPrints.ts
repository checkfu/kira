import { digestOf } from "./Docs.ts"

// What the board keeps of an error from the team's own Worker, worked out before it is kept: the
// fingerprint that groups errors of one kind, the title a group is shown by, and samples with
// anything secret taken out. An error's message and stack are outside text, written by whatever
// threw; the title is built only from what can't carry words in: the error's name, when it is a
// plain identifier, and the function it was thrown in.

/** One error as the collector saw it. */
export interface SeenError {
	/** the Worker it came from, by script name */
	readonly source: string
	readonly name: string
	readonly message: string
	readonly stack: string
}

/** A frame of a stack: the function, and the file without its line and column. */
export interface Frame {
	readonly fn: string
	readonly file: string
}

/** How many of the product's own frames a fingerprint reads. */
const FRAMES_READ = 3
/** The longest a name may be and still be shown as one. */
const LONGEST_NAME = 64
/** The most a sample keeps of a text, in bytes. */
export const SAMPLE_BYTES = 4096

/** Frames that are the platform's or a library's, not the product's own. */
const NOT_OURS = /^(?:node:|internal[:/]|cloudflare:|native|<anonymous>)|(?:^|\/)node_modules\//u

/** `    at fn (file:1:2)`, `    at file:1:2`, or `fn@file:1:2`. */
const V8_FRAME = /^\s*at\s+(?:(.+?)\s+\()?(.+?)(?::\d+)?(?::\d+)?\)?\s*$/u
const OTHER_FRAME = /^\s*([^@\s]*)@(.+?)(?::\d+)?(?::\d+)?\s*$/u

/** A file as a frame names it: no query, no line or column. */
const fileOf = (text: string) => text.replace(/[?#].*$/u, "").trim()

/** The frames of a stack, top first, the product's own only. */
export const framesOf = (stack: string): ReadonlyArray<Frame> =>
	stack.split("\n").flatMap((line): ReadonlyArray<Frame> => {
		const v8 = line.trimStart().startsWith("at ") ? V8_FRAME.exec(line) : null
		const other = v8 === null ? OTHER_FRAME.exec(line) : null
		const fn = (v8?.[1] ?? other?.[1] ?? "").trim()
		const file = fileOf(v8?.[2] ?? other?.[2] ?? "")
		if ((v8 === null && other === null) || file === "" || NOT_OURS.test(file)) {
			return []
		}
		return [{ fn: fn === "" ? "<anonymous>" : fn.replace(/^async\s+/u, ""), file }]
	})

/**
 * A message with what changes from one error to the next taken out: quoted text, ids and
 * numbers, so "user 41 not found" and "user 42 not found" are one kind.
 */
export const plainMessage = (message: string) =>
	message
		.replaceAll(/(["'`]).*?\1/gu, "…")
		.replaceAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu, "…")
		.replaceAll(/\b(?=[a-z_]*\d)[a-z0-9_-]{12,}\b/giu, "…")
		.replaceAll(/\d+(?:\.\d+)?/gu, "…")
		.replaceAll(/\s+/gu, " ")
		.trim()

/** Whether a name can be shown as one: a plain identifier, short. */
const plainName = (name: string) => name.length <= LONGEST_NAME && /^[A-Za-z_$][\w$]*$/u.test(name)

/**
 * What groups errors of one kind: a digest of their source, their name, and the top three of the
 * product's own frames, function and file, with no line numbers, so a change elsewhere in a file
 * keeps the group. With no frames, the name and the plain message.
 */
export const fingerprintOf = (error: SeenError): string => {
	const frames = framesOf(error.stack).slice(0, FRAMES_READ)
	const what =
		frames.length === 0
			? plainMessage(error.message)
			: frames.map((frame) => `${frame.fn}@${frame.file}`).join("\n")
	return digestOf(`${error.source}\n${error.name}\n${what}`)
}

/**
 * A group's title: the error's name and the function it was thrown in, never its message. A name
 * that isn't a plain identifier is outside text, and left out.
 */
export const titleOf = (error: Pick<SeenError, "name" | "stack">): string => {
	const name = plainName(error.name) ? error.name : "Error"
	const top = framesOf(error.stack)[0]?.fn
	return top === undefined || top === "<anonymous>" ? name : `${name} in ${top}`
}

/** Header lines whose value is a secret. */
const SECRET_HEADER =
	/^(\s*(?:authorization|cookie|set-cookie|x-api-key|proxy-authorization)\s*:).*$/gimu
/** A named value that is a secret: `token=…`, `api_key=…`, `password=…`. */
const SECRET_PAIR =
	/\b((?:access_|api_|refresh_|client_)?(?:token|key|secret|password|passwd|pwd|apikey))=[^\s&"'<>]+/giu

/** A text cut to at most `bytes` bytes of UTF-8, never in the middle of a character. */
const cutTo = (text: string, bytes: number) => {
	const encoder = new TextEncoder()
	if (encoder.encode(text).length <= bytes) {
		return text
	}
	let cut = Math.min(text.length, bytes)
	while (cut > 0 && encoder.encode(text.slice(0, cut)).length > bytes) {
		cut -= 1
	}
	return text.slice(0, cut)
}

/**
 * A text with anything secret or personal taken out, before it is ever kept: query strings,
 * secret headers' values, bearer and basic credentials, `token=` and its kin, emails, signed
 * tokens, known key shapes, and any run of 32 or more key-like characters. A sample's message and
 * its text both go through it, and are cut to 4 KB.
 */
export const scrubbed = (text: string): string =>
	cutTo(
		text
			.slice(0, SAMPLE_BYTES * 4)
			.replaceAll(/(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/giu, "$1?…")
			.replaceAll(SECRET_HEADER, "$1 …")
			.replaceAll(/\b(bearer|basic|token)\s+[\w.~+/=-]+/giu, "$1 …")
			.replaceAll(SECRET_PAIR, "$1=…")
			.replaceAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, "…")
			.replaceAll(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/gu, "…")
			.replaceAll(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abp])[-_][\w-]{8,}/giu, "…")
			.replaceAll(/[\w+/-]{32,}={0,2}/gu, "…"),
		SAMPLE_BYTES,
	)
