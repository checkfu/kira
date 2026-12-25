import * as Effect from "effect/Effect"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { readAgents } from "./Agents.ts"
import { projectsAt } from "./Folders.ts"
import { machineHere } from "./Here.ts"
import { isPassing, keyCall, KeyCallError, understood } from "./KeyCalls.ts"
import type { ScriptKey } from "./ScriptKey.ts"

/**
 * Coding sessions in kira, from a terminal or a script, on a key (ScriptKey.ts). Each command is one of
 * the door's own tools, called as an agent calls it, so a script may do exactly what its key may: what
 * waits for a yes, and how many starts a day do without one, is the server's to say.
 */

/** Where a key calls the door's tools. */
const TOOLS = "/bot/mcp"
/** The revision these calls are written in: one message, answered whole, with nothing kept between them. */
const REVISION = "2025-11-25"

const Reply = Schema.Struct({
	result: Schema.optionalKey(
		Schema.Struct({
			isError: Schema.optionalKey(Schema.Boolean),
			structuredContent: Schema.optionalKey(Schema.Json),
			content: Schema.optionalKey(
				Schema.Array(Schema.Struct({ text: Schema.optionalKey(Schema.String) })),
			),
		}),
	),
	error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
})
const replyOf = Schema.decodeOption(Schema.fromJsonString(Reply))
/** Why a tool did nothing: the refusal's name, and its words. */
const refusalOf = Schema.decodeOption(
	Schema.fromJsonString(Schema.Struct({ refused: Schema.String, reason: Schema.String })),
)

/** What a tool answered, or that what was asked waits for the key's person. */
type Answered =
	| { readonly _tag: "Done"; readonly said: Schema.Json }
	| { readonly _tag: "Waits"; readonly why: string }

const no = (message: string, again = false) => Effect.fail(new KeyCallError({ message, again }))

const toolCall = (held: ScriptKey, name: string, given: Schema.Json) =>
	keyCall(
		held,
		HttpClientRequest.post(`${held.door}${TOOLS}`).pipe(
			HttpClientRequest.setHeaders({
				accept: "application/json, text/event-stream",
				"mcp-protocol-version": REVISION,
			}),
			HttpClientRequest.bodyJsonUnsafe({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: { name, arguments: given },
			}),
		),
		(status, body): Effect.Effect<Answered, KeyCallError> => {
			const reply = Option.getOrUndefined(replyOf(body))
			const result = reply?.result
			if (status !== 200 || result === undefined) {
				const why = reply?.error?.message ?? (body.length < 200 ? body.trim() : "")
				return no(why === "" ? `kira would not do that (${status}).` : why, isPassing(status))
			}
			if (result.isError !== true) {
				return result.structuredContent === undefined
					? no("kira's answer was not understood.")
					: Effect.succeed({ _tag: "Done" as const, said: result.structuredContent })
			}
			const words = result.content?.[0]?.text ?? "kira would not do that."
			return Option.match(refusalOf(words), {
				onNone: () => no(words),
				onSome: ({ refused, reason }) =>
					refused === "NeedsApproval"
						? // its last words are for an agent, which is to tell its person: here they read it
							Effect.succeed({ _tag: "Waits" as const, why: reason.replace(/ Tell them\.$/u, "") })
						: no(reason),
			})
		},
	)

const read = (held: ScriptKey, given: Schema.Json) =>
	Effect.flatMap(toolCall(held, "get", given), (answer) =>
		answer._tag === "Done" ? Effect.succeed(answer.said) : no(answer.why),
	)

const Did = Schema.Struct({ done: Schema.String, code: Schema.optionalKey(Schema.String) })
/** What an act came to: done, with the session's id where there is one, or waiting for a yes. */
type Came =
	| Extract<Answered, { readonly _tag: "Waits" }>
	| ({ readonly _tag: "Did" } & typeof Did.Type)
const didOf = (answer: Answered): Effect.Effect<Came, KeyCallError> =>
	answer._tag === "Waits"
		? Effect.succeed(answer)
		: Effect.map(understood(Did, JSON.stringify(answer.said)), (did) => ({
				_tag: "Did" as const,
				...did,
			}))

/** What a session is started with, as it was typed: null for what was left out. */
export interface Starting {
	readonly prompt: string
	readonly title: string | null
	readonly project: string | null
	/** the folder whose project it is for, where none is named */
	readonly dir: string
	readonly place:
		| { readonly _tag: "Machine"; readonly name: string | null; readonly tool: string | null }
		| { readonly _tag: "Host"; readonly model: string | null }
		| { readonly _tag: "Unsaid" }
	readonly from:
		| { readonly kind: "branch"; readonly name: string }
		| { readonly kind: "pull"; readonly number: number }
		| null
	readonly issue: string | null
	/** the start's own key: sent again with the same one, nothing new starts */
	readonly once: string
}

/** Where a session runs, as the door takes it. On this machine it is one of the coding tools here. */
const placeOf = ({ place, dir }: Starting, door: string, isMapped: boolean) =>
	Effect.gen(function* () {
		if (place._tag === "Host") {
			return place.model === null ? {} : { model: place.model }
		}
		if (place._tag === "Unsaid" && !isMapped) {
			return yield* no(
				`No project keeps its folder at ${dir}, so say where it runs: --tool <coding tool> for your machine, or --host for kira's host.`,
			)
		}
		const { name, tool } = place._tag === "Machine" ? place : { name: null, tool: null }
		const machine = name ?? (yield* machineHere(door))
		const on = machine === undefined ? {} : { machine }
		if (tool !== null) {
			return { harness: "acp", agent: tool, ...on }
		}
		// another machine's tools are not known here
		const tools = name === null ? yield* readAgents : []
		const [only] = tools
		if (only === undefined || tools.length > 1) {
			return yield* no(
				tools.length === 0
					? "Say which coding tool starts it: --tool claude, or another set up on that machine."
					: `Say which coding tool starts it with --tool: ${tools.map(({ id }) => id).join(", ")}.`,
			)
		}
		return { harness: "acp", agent: only.id, ...on }
	})

/** Starts a session: in the project whose folder this is, on this machine, unless it was told otherwise. */
export const startSession = (held: ScriptKey, starting: Starting) =>
	Effect.gen(function* () {
		const here = yield* projectsAt(starting.dir)
		if (starting.project === null && here.length > 1) {
			return yield* no("More than one project keeps its folder here: name one with --project.")
		}
		const project = starting.project ?? here[0]
		const { from, issue, once, prompt, title } = starting
		return yield* Effect.flatMap(
			toolCall(held, "act", {
				command: "CodeStart",
				key: once,
				input: {
					prompt,
					...(yield* placeOf(starting, held.door, here.length > 0)),
					...(title === null ? {} : { title }),
					...(project === undefined ? {} : { project }),
					...(from === null ? {} : { base: from }),
					...(issue === null ? {} : { issue }),
				},
			}),
			didOf,
		)
	})

/** Says something more to a session. `once` is the message's own key, as a start's is. */
export const sayToSession = (held: ScriptKey, code: string, text: string, once: string) =>
	Effect.flatMap(
		toolCall(held, "act", { command: "CodeSay", key: once, input: { code, text } }),
		didOf,
	)

/** Stops what a session's agent is doing. Asked again with the same `once`, it is not stopped twice. */
export const stopSession = (held: ScriptKey, code: string, once: string) =>
	Effect.flatMap(toolCall(held, "act", { command: "CodeStop", key: once, input: { code } }), didOf)

/** `state` and `unread` are read as words: a kira newer than this program may have others. */
const Listed = Schema.Struct({
	codes: Schema.Struct({
		sessions: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				title: Schema.String,
				state: Schema.NullOr(Schema.String),
				project: Schema.optionalKey(Schema.String),
			}),
		),
		more: Schema.Boolean,
	}),
})
const Whole = Schema.Struct({ codes: Schema.Struct({ sessions: Schema.Array(Schema.Json) }) })

/** The key's person's sessions, the newest first: what a person reads of each, and all kira said. */
export const listSessions = (held: ScriptKey) =>
	Effect.gen(function* () {
		const said = JSON.stringify(yield* read(held, { codes: true }))
		const { codes } = yield* understood(Listed, said)
		return { ...codes, whole: (yield* understood(Whole, said)).codes.sessions }
	})

const Shown = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	state: Schema.NullOr(Schema.String),
	/** null on kira's host */
	machine: Schema.NullOr(Schema.String),
	unread: Schema.optionalKey(Schema.String),
	turn: Schema.optionalKey(Schema.String),
	/** when the host was last asked: two answers from one asking are one look */
	read: Schema.optionalKey(Schema.String),
	said: Schema.optionalKey(Schema.NullOr(Schema.String)),
	archived: Schema.Boolean,
	url: Schema.String,
})
export type Shown = typeof Shown.Type

/** One session as it stands, and all kira said of it. */
export const showSession = (held: ScriptKey, code: string) =>
	Effect.gen(function* () {
		const said = JSON.stringify(yield* read(held, { code }))
		const whole = yield* understood(Schema.Struct({ code: Schema.Json }), said)
		return { ...(yield* understood(Schema.Struct({ code: Shown }), said)).code, whole: whole.code }
	})

/**
 * Where a session stands, for one who waits for it: `asks` its person something, was told something
 * that is `held` until its person sends it, or `failed`, over before its agent said anything.
 */
export type Standing = "going" | "rests" | "asks" | "held" | "ended" | "failed"

export const standingOf = (shown: Shown): Standing => {
	const { archived, machine, said, state, turn, unread } = shown
	if (archived || state === "ended" || turn === "ended") {
		// a reply is left out where there is none on a machine, and where the host could not be read
		const isSilent = said === null || (said === undefined && machine !== null)
		return isSilent && !archived ? "failed" : "ended"
	}
	if (unread !== undefined) {
		return unread === "held" ? "held" : "going"
	}
	if (state === "waiting") {
		return "asks"
	}
	return state === "idle" || turn === "ready" ? "rests" : "going"
}

/** How long between two looks at a session that is followed. */
const LOOK_EVERY = "3 seconds"

/**
 * Looks at a session until its agent rests, or can't go on by itself, telling `each` what every look
 * found. A session just spoken to still rests for a moment, so rest is believed the second time.
 */
export const followSession = <E, R>(
	held: ScriptKey,
	code: string,
	each: (shown: Effect.Success<ReturnType<typeof showSession>>) => Effect.Effect<void, E, R>,
) =>
	Effect.gen(function* () {
		let rested: Shown | undefined
		while (true) {
			const shown = yield* showSession(held, code)
			yield* each(shown)
			const standing = standingOf(shown)
			if (standing !== "going" && standing !== "rests") {
				return { shown, standing }
			}
			if (standing === "going") {
				rested = undefined
			} else if (rested === undefined) {
				rested = shown
			} else if (shown.read === undefined || shown.read !== rested.read) {
				return { shown, standing }
			}
			yield* Effect.sleep(LOOK_EVERY)
		}
	})

/** What a reply has that was not printed yet: the rest of one that grew, or the whole of another. */
export const sinceThen = (printed: string, said: string): string =>
	said.startsWith(printed) ? said.slice(printed.length) : said
