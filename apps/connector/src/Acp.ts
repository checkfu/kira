import type { Scope } from "effect/Scope"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"

// An agent in ACP mode: JSON-RPC 2.0 over its stdio, one line a message. The
// connector starts it in the session's folder and speaks the protocol with it.
// Never through herdr; whatever this starts, it asks to stop kindly first, and
// kills only when it will not go.

/** Why a call to the agent did not do what was asked. */
class AcpError extends Schema.TaggedError<AcpError>()("AcpError", {
	kind: Schema.Literals(["lost", "refused", "gone"]),
	message: Schema.String,
	/** what the agent wrote last, for a word after it died */
	tail: Schema.optional(Schema.String),
}) {}

/** A block of what someone said: words, or a picture, or a file's place. */
type ContentBlock =
	| { readonly type: "text"; readonly text: string }
	| { readonly type: "image"; readonly data: string; readonly mimeType: string }
	| { readonly type: "resource_link"; readonly uri: string; readonly name: string }

/** How the protocol names a call's kind, as far as the feed reads it. */
const ToolKind = Schema.Literals([
	"read",
	"edit",
	"delete",
	"move",
	"search",
	"execute",
	"fetch",
	"think",
	"switch_mode",
	"other",
])

/** How a call stands: left out until the agent says. */
const ToolStatus = Schema.Literals(["pending", "in_progress", "completed", "failed"])

/** One diff entry: the text before and after, where old is null for a cut. */
const Diff = Schema.Struct({
	path: Schema.String,
	oldText: Schema.NullOr(Schema.String),
	newText: Schema.String,
})

/**
 * The one union of what an agent says while it works, decoded with the schema
 * (an unknown shape is dropped, not an error). `kind` and `rawInput` are the
 * protocol's own: the feed reads them, it does not guess from titles.
 */
export const Update = Schema.Union([
	Schema.TaggedStruct("message", { text: Schema.String }),
	Schema.TaggedStruct("thinking", { text: Schema.String }),
	Schema.TaggedStruct("tool_call", {
		id: Schema.String,
		title: Schema.optional(Schema.String),
		kind: Schema.optional(ToolKind),
		status: Schema.optional(ToolStatus),
		diffs: Schema.optional(Schema.Array(Diff)),
		output: Schema.optional(Schema.String),
		rawInput: Schema.optional(Schema.String),
	}),
	Schema.TaggedStruct("plan", { entries: Schema.Array(Schema.String) }),
	Schema.TaggedStruct("command", { commands: Schema.Array(Schema.String) }),
	Schema.TaggedStruct("mode", { mode: Schema.String }),
])
export type Update = typeof Update.Type

/** The agent asks to run something gated: the call it is on, and its own words for the choice. */
export interface PermissionAsk {
	readonly id: number | string
	readonly sessionId: string
	/** the call it belongs to, as the agent named it */
	readonly toolCallId: string | null
	readonly title: string
	readonly options: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly kind?: string | undefined
	}>
}

/** What the agent says of itself at hello. */
interface AgentAbout {
	readonly name: string | null
	readonly version: string | null
	readonly protocolVersion: number
	readonly authMethods: ReadonlyArray<string>
	readonly loadSession: boolean
}

/** How long hello or a session may take. A turn itself takes as long as it takes: its
 * person sees it move, and the agent's death ends a hung one. */
const HANDSHAKE_TAKES = Duration.seconds(15)

/** The most kept of what an agent wrote, for a word after it died. */
const TAIL_KEPT = 4 * 1024

/** How long a stop asked for kindly may take before it is killed. */
const STOP_TAKES = Duration.seconds(5)

/** The wire's own picture of a message: ids may be numbers or strings. */
interface WireMessage {
	readonly jsonrpc?: string
	readonly id?: number | string
	readonly method?: string
	readonly params?: Record<string, unknown>
	readonly result?: unknown
	readonly error?: { code: number; message: string }
}

/** The update's wire shape, decoded with the schema; null for an unknown kind. */
const decodeUpdate = (value: unknown): Update | null => decode(value)

const decode = (value: unknown): Update | null => {
	try {
		return decodeSaid(value)
	} catch {
		// an update this build does not know: said, and read as nothing
		return null
	}
}

const decodeSaid = (value: unknown): Update | null => {
	const one = value as { sessionUpdate?: string } | null
	const text = (each: unknown): string | null => {
		const block = each as { type?: string; text?: string } | undefined
		return block?.type === "text" && typeof block.text === "string" ? block.text : null
	}
	switch (one?.sessionUpdate) {
		case "agent_message_chunk": {
			// an echo of the person's own words is not said again: the connector sent those
			const said = text((one as { content?: unknown }).content)
			return said === null
				? null
				: Schema.decodeUnknownSync(Update)({ _tag: "message", text: said })
		}
		case "agent_thought_chunk": {
			const said = text((one as { content?: unknown }).content)
			return said === null
				? null
				: Schema.decodeUnknownSync(Update)({ _tag: "thinking", text: said })
		}
		case "tool_call":
		case "tool_call_update": {
			const call = one as {
				toolCallId?: string
				title?: string
				kind?: string
				status?: string
				rawInput?: unknown
				content?: unknown
			}
			if (typeof call.toolCallId !== "string") {
				return null
			}
			const diffs: Array<Schema.Schema.Type<typeof Diff>> = []
			let output: string | null = null
			if (Array.isArray(call.content)) {
				for (const each of call.content) {
					const part = each as {
						type?: string
						path?: string
						oldText?: unknown
						newText?: unknown
						content?: { type?: string; text?: string }
					}
					if (
						part?.type === "diff" &&
						typeof part.path === "string" &&
						typeof part.newText === "string" &&
						(part.oldText === null ||
							part.oldText === undefined ||
							typeof part.oldText === "string")
					) {
						diffs.push({ path: part.path, oldText: part.oldText ?? null, newText: part.newText })
					}
					// what a call printed, for the feed's tool result to say
					if (
						output === null &&
						part?.type === "content" &&
						part.content?.type === "text" &&
						typeof part.content.text === "string"
					) {
						output = part.content.text
					}
				}
			}
			// the command or path it ran, as the protocol says it, when it said one
			const rawInput =
				typeof call.rawInput === "string"
					? call.rawInput
					: call.rawInput !== undefined && call.rawInput !== null
						? JSON.stringify(call.rawInput)
						: undefined
			return Schema.decodeUnknownSync(Update)({
				_tag: "tool_call",
				id: call.toolCallId,
				...(typeof call.title === "string" ? { title: call.title } : {}),
				...(typeof call.kind === "string" ? { kind: call.kind } : {}),
				...(typeof call.status === "string" ? { status: call.status } : {}),
				...(diffs.length > 0 ? { diffs } : {}),
				...(output === null ? {} : { output }),
				...(rawInput === undefined ? {} : { rawInput }),
			})
		}
		case "plan": {
			const said = one as { entries?: Array<{ content?: string }> }
			const entries = Array.isArray(said.entries)
				? said.entries
						.filter((each) => typeof each.content === "string")
						.map((each) => each.content as string)
				: []
			return Schema.decodeUnknownSync(Update)({ _tag: "plan", entries })
		}
		case "available_commands_update": {
			const said = one as { commands?: Array<{ name?: string }> }
			const commands = Array.isArray(said.commands)
				? said.commands
						.filter((each) => typeof each.name === "string")
						.map((each) => each.name as string)
				: []
			return Schema.decodeUnknownSync(Update)({ _tag: "command", commands })
		}
		case "current_mode_update": {
			const said = one as { currentModeId?: string }
			return typeof said.currentModeId === "string"
				? Schema.decodeUnknownSync(Update)({ _tag: "mode", mode: said.currentModeId })
				: null
		}
		default:
			// an update this build does not know: said, and read as nothing
			return null
	}
}

/** A spoken line with the agent: a connection, for as long as its scope lasts. */
export interface AcpConnection {
	/** Says hello. The agent's answer, or why there was none. */
	readonly initialize: Effect.Effect<AgentAbout, AcpError>
	/** A session in a folder. */
	readonly newSession: (cwd: string) => Effect.Effect<string, AcpError>
	/** A session again, with what it kept; false where the agent cannot. */
	readonly loadSession: (sessionId: string, cwd: string) => Effect.Effect<boolean, AcpError>
	/** One turn: what is asked, as text. Answers how the turn ended. */
	readonly prompt: (sessionId: string, text: string) => Effect.Effect<string, AcpError>
	/** Stops the turn under way; every ask it left open is answered as taken back. */
	readonly cancel: (sessionId: string) => Effect.Effect<void>
	/** What it says while it works, in order. */
	readonly updates: Stream.Stream<Update>
	/** Where it asks to run something gated, and the ways it may be answered. */
	readonly permissionAsks: Stream.Stream<PermissionAsk>
	/** Answers one of those: the way picked, or null for no. */
	readonly answerPermission: (id: number | string, optionId: string | null) => Effect.Effect<void>
	/** When the agent is gone, and whether it went of itself. */
	readonly ended: Effect.Effect<"closed" | "died", never>
	/** What it wrote last, kept for a word after it died. */
	readonly whatItSaid: () => string
	/** Whether it ever wrote a line at all: a probe reads this to tell a tool from a talker. */
	readonly saidAnything: () => boolean
	/** Whether it wrote on its standard out a line that was not protocol: a normal app run. */
	readonly saidPlainly: () => boolean
	/** Stops the agent: asked first, then killed where it will not go. */
	readonly kill: Effect.Effect<void>
}

export interface AcpFactory {
	readonly run: (options: {
		readonly command: string
		readonly cwd: string
		readonly env?: Readonly<Record<string, string>> | undefined
	}) => Effect.Effect<AcpConnection, AcpError, Scope>
}

/** Starts agents in ACP mode, one connection a call, for as long as its scope lasts. */
export const makeAcp = Effect.gen(function* () {
	const spawner = yield* ChildProcessSpawner

	const run = (options: {
		/** the start command, as the machine's owner set it: run through the shell */
		readonly command: string
		readonly cwd: string
		readonly env?: Readonly<Record<string, string>> | undefined
	}): Effect.Effect<AcpConnection, AcpError, Scope> =>
		Effect.gen(function* () {
			const child = yield* spawner
				.spawn(
					ChildProcess.make("/bin/sh", ["-c", options.command], {
						cwd: options.cwd,
						env: options.env ?? {},
						extendEnv: true,
						stdin: "pipe",
						killSignal: "SIGKILL",
					}),
				)
				.pipe(
					Effect.mapError(
						() => new AcpError({ kind: "gone", message: "The agent could not be started." }),
					),
				)

			const outbox = yield* Queue.unbounded<string>()
			yield* Effect.forkScoped(
				Stream.run(
					// one protocol message a line: a frame without its newline is not a frame
					Stream.map(Stream.fromQueue(outbox), (line) => `${line}\n`).pipe(Stream.encodeText),
					child.stdin,
				).pipe(Effect.ignore),
			)

			const pending = new Map<number | string, Deferred.Deferred<unknown, AcpError>>()
			const updates = yield* Queue.unbounded<Update>()
			const asks = yield* Queue.unbounded<PermissionAsk>()
			/** the asks left open, by their wire id: a stop answers them as taken back */
			const openAsks = new Map<number | string, string>()
			const ended = yield* Deferred.make<"closed" | "died">()
			let nextId = 1
			let kept = ""
			let plainOut = false
			let words = false

			const note = (line: string, fromStdout: boolean) => {
				kept = `${kept}${line}\n`.slice(-TAIL_KEPT)
				if (line.trim() !== "") {
					words = true
					// a tool that talks but not in protocol lines, on its standard out: a normal app run
					if (fromStdout && !line.trim().startsWith("{")) {
						plainOut = true
					}
				}
			}

			const send = (message: unknown) =>
				Queue.offer(outbox, JSON.stringify(message)).pipe(Effect.asVoid)

			const settle = (
				id: number | string,
				answer: { result?: unknown } | { error: { code: number; message: string } },
			) => {
				const wait = pending.get(id)
				if (wait === undefined) {
					return Effect.void
				}
				pending.delete(id)
				return "error" in answer
					? Deferred.fail(
							wait,
							new AcpError({ kind: "refused", message: answer.error.message, tail: kept }),
						)
					: Deferred.succeed(wait, answer.result)
			}

			const call = <A>(
				method: string,
				params: unknown,
				/** how long the answer may take; a turn is unbounded, its agent's death ends it */
				takes: Duration.Input | null = HANDSHAKE_TAKES,
			): Effect.Effect<A, AcpError> => {
				const spoken = Effect.gen(function* () {
					const id = nextId++
					const wait = yield* Deferred.make<unknown, AcpError>()
					pending.set(id, wait)
					yield* send({ jsonrpc: "2.0", id, method, params })
					// what settle put in the Deferred is the answer's result itself
					return (yield* Deferred.await(wait)) as A
				})
				// the agent is gone, or went silent: the call is lost, not hung
				const answered = takes === null ? spoken : Effect.timeout(takes)(spoken)
				return answered.pipe(
					// what the agent refused is its own word: only silence becomes "lost"
					Effect.mapError((error) =>
						error instanceof AcpError
							? error
							: new AcpError({ kind: "lost", message: "The agent stopped answering.", tail: kept }),
					),
				)
			}

			const onLine = (line: string): Effect.Effect<void> =>
				Effect.gen(function* () {
					note(line, true)
					const trimmed = line.trim()
					if (trimmed === "" || !trimmed.startsWith("{")) {
						return
					}
					let message: WireMessage
					try {
						message = JSON.parse(trimmed) as WireMessage
					} catch {
						return
					}
					// an answer to one of ours
					if (message.id !== undefined && message.method === undefined) {
						yield* message.error !== undefined
							? settle(message.id, { error: message.error })
							: settle(message.id, { result: message.result })
						return
					}
					// it asks us for a thing
					if (message.id !== undefined && message.method !== undefined) {
						if (message.method === "session/request_permission") {
							const params = message.params as
								| {
										sessionId?: string
										toolCall?: { toolCallId?: string; title?: string }
										options?: Array<{ optionId?: string; name?: string; kind?: string }>
								  }
								| undefined
							const options = (params?.options ?? [])
								.filter(
									(each) => typeof each.optionId === "string" && typeof each.name === "string",
								)
								.map((each) => ({
									id: each.optionId as string,
									name: each.name as string,
									kind: typeof each.kind === "string" ? each.kind : undefined,
								}))
							const toolCall = params?.toolCall
							yield* Queue.offer(asks, {
								id: message.id,
								sessionId: typeof params?.sessionId === "string" ? params.sessionId : "",
								// the ask is said on the call it belongs to, so the gate lands on its card
								toolCallId: typeof toolCall?.toolCallId === "string" ? toolCall.toolCallId : null,
								title:
									typeof toolCall?.title === "string" ? toolCall.title : (options[0]?.name ?? ""),
								options,
							})
							openAsks.set(
								message.id,
								typeof params?.sessionId === "string" ? params.sessionId : "",
							)
							return
						}
						// a thing this build does not do: said so, in the protocol's own words
						yield* send({
							jsonrpc: "2.0",
							id: message.id,
							error: { code: -32601, message: `Method not found: ${message.method}` },
						})
						return
					}
					// it says a thing of the session
					if (message.method === "session/update") {
						const update = decodeUpdate(message.params?.update)
						if (update !== null) {
							yield* Queue.offer(updates, update)
						}
					}
				})

			// one line at a time: a cut at a read is joined with its rest before it is read
			let partial = ""
			yield* Effect.forkScoped(
				Stream.runForEach(Stream.decodeText(child.stdout), (chunk) =>
					Effect.gen(function* () {
						partial += chunk
						for (;;) {
							const at = partial.indexOf("\n")
							if (at === -1) {
								break
							}
							const line = partial.slice(0, at)
							partial = partial.slice(at + 1)
							yield* onLine(line)
						}
					}),
				).pipe(Effect.ignore),
			)
			yield* Effect.forkScoped(
				Stream.runForEach(Stream.decodeText(child.stderr), (chunk) =>
					Effect.gen(function* () {
						note(chunk, false)
					}),
				).pipe(Effect.ignore),
			)
			yield* Effect.forkScoped(
				Effect.flatMap(child.exitCode, (code) =>
					Effect.gen(function* () {
						// the agent is gone: what it left waiting is lost, not hung. An exit of 127 is
						// the shell saying the tool is not there, and the probe reads that word.
						for (const [id, wait] of pending) {
							pending.delete(id)
							yield* Deferred.fail(
								wait,
								new AcpError({
									kind: "gone",
									message: code === 0 ? "The agent closed." : `The agent stopped (exit ${code}).`,
									tail: kept,
								}),
							).pipe(Effect.exit, Effect.asVoid)
						}
						for (const id of openAsks.keys()) {
							// the asks it left open are taken back, in the protocol's own words
							yield* send({
								jsonrpc: "2.0",
								id,
								result: { outcome: { outcome: "cancelled" } },
							})
						}
						openAsks.clear()
						yield* Deferred.succeed(ended, code === 0 ? ("closed" as const) : ("died" as const))
					}),
				).pipe(Effect.ignore),
			)

			return {
				initialize: Effect.map(
					call<{
						protocolVersion?: number
						agentInfo?: { name?: string; version?: string }
						authMethods?: Array<{ name?: string }>
						agentCapabilities?: { loadSession?: boolean }
					}>("initialize", {
						protocolVersion: 1,
						clientCapabilities: {
							fs: { readTextFile: false, writeTextFile: false },
							terminal: false,
						},
						clientInfo: { name: "kira", version: "1" },
					}),
					(answer) => ({
						name: answer.agentInfo?.name ?? null,
						version: answer.agentInfo?.version ?? null,
						protocolVersion: answer.protocolVersion ?? 1,
						authMethods: (answer.authMethods ?? [])
							.filter((each) => typeof each?.name === "string")
							.map((each) => each.name as string),
						loadSession: answer.agentCapabilities?.loadSession === true,
					}),
				),
				newSession: (cwd: string) =>
					Effect.map(
						call<{ sessionId: string }>("session/new", { cwd, mcpServers: [] }),
						(answer) => answer.sessionId,
					),
				loadSession: (sessionId: string, cwd: string) =>
					call<unknown>("session/load", { sessionId, cwd, mcpServers: [] }).pipe(
						Effect.as(true),
						Effect.catch(() => Effect.succeed(false)),
					),
				prompt: (sessionId: string, text: string) =>
					Effect.map(
						call<{ stopReason?: string }>(
							"session/prompt",
							{ sessionId, prompt: [{ type: "text", text }] },
							// a turn takes as long as it takes
							null,
						),
						(answer) => answer.stopReason ?? "end_turn",
					),
				cancel: (sessionId: string) =>
					// the asks it left open are answered as taken back: the spec asks that much
					Effect.gen(function* () {
						for (const [id, openSession] of openAsks) {
							if (openSession === sessionId || openSession === "") {
								openAsks.delete(id)
								yield* send({
									jsonrpc: "2.0",
									id,
									result: { outcome: { outcome: "cancelled" } },
								})
							}
						}
						yield* send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } })
					}).pipe(Effect.asVoid),
				updates: Stream.fromQueue(updates),
				permissionAsks: Stream.fromQueue(asks),
				answerPermission: (id: number | string, optionId: string | null) =>
					Effect.gen(function* () {
						openAsks.delete(id)
						yield* send({
							jsonrpc: "2.0",
							id,
							result: {
								outcome:
									optionId === null ? { outcome: "cancelled" } : { outcome: "selected", optionId },
							},
						})
					}).pipe(Effect.asVoid),
				ended: Deferred.await(ended),
				whatItSaid: () => kept,
				saidAnything: () => words,
				saidPlainly: () => plainOut,
				kill: Effect.gen(function* () {
					// asked first: omp keeps its interrupted turn that way, and others may too
					yield* Effect.exit(child.kill({ killSignal: "SIGTERM" }))
					yield* Effect.sleep(Duration.seconds(5))
					yield* Effect.exit(child.kill({ killSignal: "SIGKILL" })).pipe(Effect.asVoid)
				}).pipe(Effect.ignore),
			}
		})

	return { run }
})

/** What a probe of a start command learned, in the words the app says to its person. */
export const ProbeResult = Schema.Union([
	Schema.TaggedStruct("Works", {
		name: Schema.NullOr(Schema.String),
		version: Schema.NullOr(Schema.String),
		authMethods: Schema.Array(Schema.String),
		loadSession: Schema.Boolean,
	}),
	Schema.TaggedStruct("NotInstalled", { detail: Schema.String }),
	Schema.TaggedStruct("NotAcp", { detail: Schema.String }),
	Schema.TaggedStruct("NoAnswer", { detail: Schema.String }),
	Schema.TaggedStruct("SignInFirst", { detail: Schema.String }),
])
export type ProbeResult = typeof ProbeResult.Type

/** Asks a start command whether it speaks the protocol, in a folder of its own. */
export const probeWith =
	(acp: AcpFactory) =>
	(
		command: string,
		cwd: string,
		env?: Readonly<Record<string, string>> | undefined,
	): Effect.Effect<ProbeResult, never, FileSystem.FileSystem> =>
		Effect.scoped(
			Effect.flatMap(FileSystem.FileSystem, (fs) =>
				fs.makeTempDirectoryScoped().pipe(
					Effect.flatMap((dir) =>
						acp.run({ command, cwd: dir, env }).pipe(
							Effect.flatMap((connection) =>
								connection.initialize.pipe(
									Effect.flatMap((about) =>
										connection.newSession(dir).pipe(
											Effect.map((): ProbeResult => ({
												_tag: "Works",
												name: about.name,
												version: about.version,
												authMethods: about.authMethods,
												loadSession: about.loadSession,
											})),
											// a session it will not open until its person signed in says so
											Effect.catch((error): Effect.Effect<ProbeResult, never> =>
												Effect.succeed(
													error.kind === "refused" && /auth|sign|log ?in/iu.test(error.message)
														? { _tag: "SignInFirst", detail: error.message }
														: { _tag: "NoAnswer", detail: error.message },
												),
											),
										),
									),
									Effect.catch((error): Effect.Effect<ProbeResult, never> =>
										Effect.succeed(classify(error, connection.saidPlainly())),
									),
									// the agent is stopped whichever way the probe ends
									Effect.ensuring(connection.kill),
								),
							),
						),
					),
					Effect.catch((error): Effect.Effect<ProbeResult, never> =>
						Effect.succeed(classify(error, false)),
					),
				),
			),
		)

/** Why a probe failed, said as one of the ways a person is told. */
const classify = (
	error: {
		readonly message: string
		readonly tail?: string | undefined
		readonly kind?: string | undefined
	},
	saidPlainly: boolean,
): ProbeResult => {
	const said = error.tail ?? ""
	// a tool that is not there: the shell says so, as exit 127 or its words
	if (error.kind === "gone" && /exit 127|command not found/u.test(`${error.message} ${said}`)) {
		return { _tag: "NotInstalled", detail: last(said) }
	}
	// something that talked on its standard out, but not in lines of JSON: a normal app run
	if (saidPlainly) {
		return { _tag: "NotAcp", detail: last(said) }
	}
	return { _tag: "NoAnswer", detail: last(said) || "The agent never answered." }
}

/** The end of what was written, for a person to read. */
const last = (said: string): string => said.slice(-400)
