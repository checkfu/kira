import { Command, Query } from "effect/ui"
import { Context, Effect, Layer, Option, Ref, Schedule, Schema, Stream } from "effect"
import * as Sse from "effect/encoding/Sse"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { CodeFeedItem } from "@kira/board/CodeFeed"
import { CodeHarness } from "@kira/board/CodeSessions"
import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { MachineId } from "@kira/board/Machines"
import { SecureRandom } from "effect/crypto"
import { CodeSessions, KiraClient, Machines, TeamCodeSessions } from "./Kira.ts"
import type { ToolCall, ToolCallKind } from "./ui/uicontext/components/ToolCallGroup.ts"

// Code's side of the screen: start a session, talk to it, and follow what its agent does. Every call
// goes to Kira's server, which checks the session is yours and passes it on to the agent's host.

export { CodeHarness }
export { CodeEvent } from "@kira/board/CodeFeed"

export const HARNESSES: ReadonlyArray<{ readonly id: CodeHarness; readonly label: string }> = [
	{ id: "pi", label: "Pi" },
	{ id: "claude-code", label: "Claude Code" },
	{ id: "codex", label: "Codex" },
]

const PROVIDER_NAMES = new Map([
	["openrouter", "OpenRouter"],
	["cloudflare-ai-gateway", "AI Gateway"],
	["cloudflare-workers-ai", "Workers AI"],
	["vercel", "Vercel"],
])

/**
 * A model's name to show: "claude-sonnet-5-5" reads "Claude Sonnet 5.5", "gpt-6.2-sol" reads
 * "GPT-6.2 Sol", and a routed one names its route: "Claude Sonnet 5.5 · OpenRouter".
 */
export const modelLabel = (id: string) => {
	const parts = id.split("/")
	const name = parts.at(-1) ?? id
	const words = name
		.replaceAll(/(\d)-(\d)/gu, "$1.$2")
		.split("-")
		.map((word) => (word === "gpt" ? "GPT" : word.charAt(0).toUpperCase() + word.slice(1)))
	const shown =
		words[0] === "GPT" && words[1] !== undefined ? [`GPT-${words[1]}`, ...words.slice(2)] : words
	const route = parts.length > 1 ? parts[0] : undefined
	return route === undefined
		? shown.join(" ")
		: `${shown.join(" ")} · ${PROVIDER_NAMES.get(route) ?? route}`
}

/** The models a harness can run, as the server lists them; the first is the default. */
export class CodeModels extends Query.Service<CodeModels>()("kira/CodeModels", {
	args: { harness: CodeHarness },
	success: Schema.Array(Schema.String),
	error: Schema.String,
	staleTime: "5 minutes",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ harness }) =>
					call(
						http,
						HttpClientRequest.get("/api/code/models").pipe(
							HttpClientRequest.setUrlParam("harness", harness),
						),
						Schema.Struct({ models: Schema.Array(Schema.String) }),
					).pipe(Effect.map(({ models }) => models)),
		),
	)
}

export const harnessLabel = (harness: CodeHarness) =>
	HARNESSES.find((h) => h.id === harness)?.label ?? harness

/** What runs a session, in a word or two: its model, or on a person's machine its coding agent. */
export const runnerLabel = (session: {
	readonly model: string | null
	readonly harness: CodeHarness
}) => (session.model === null ? harnessLabel(session.harness) : modelLabel(session.model))

const Problem = Schema.Struct({ error: Schema.String })

/** Sends a request; a refusal becomes the server's words for it. */
export const call = <S extends Schema.Top & { readonly DecodingServices: never }>(
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	success: S,
) =>
	http.execute(request).pipe(
		Effect.mapError(() => "Couldn't reach the server."),
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.mapError(
						HttpClientResponse.schemaBodyJson(success)(response),
						() => "The server answered something unexpected.",
					)
				: Effect.flatMap(
						Effect.orElseSucceed(
							Effect.map(HttpClientResponse.schemaBodyJson(Problem)(response), (p) => p.error),
							() => `The server answered ${response.status}.`,
						),
						Effect.fail,
					),
		),
	)

export const CodeStarted = Schema.TaggedStruct("CodeStarted", {
	id: Schema.NullOr(Schema.String),
	error: Schema.NullOr(Schema.String),
})

/** A title from the first line of the prompt, as the session is first called. */
export const titleOf = (prompt: string) => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

/** Start a session: it is recorded as yours, then the server asks the host to run it. */
export class StartCode extends Command.Service<StartCode>()("kira/StartCode", {
	args: {
		prompt: Schema.String,
		project: Schema.NullOr(Schema.String),
		harness: CodeHarness,
		model: Schema.String,
	},
	success: CodeStarted,
	invalidates: () => [CodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			return ({ prompt, project, harness, model }) =>
				Effect.gen(function* () {
					const id = `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					const session = { id, title: titleOf(prompt), prompt, project, harness, model }
					yield* client.CodeStart({ session, key })
					return CodeStarted.make({ id, error: null })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(
							CodeStarted.make({
								id: null,
								error: error._tag === "Refused" ? error.message : "Couldn't reach the server.",
							}),
						),
					),
				)
		}),
	)
}

/** The harnesses that run on a person's machine, on their own sign-in there. */
export const MACHINE_HARNESSES = HARNESSES.filter((harness) => harness.id !== "pi")

/** Start a session in a terminal on one of your machines. Its first words go to its coding agent. */
export class OpenCode extends Command.Service<OpenCode>()("kira/OpenCode", {
	args: {
		prompt: Schema.String,
		project: Schema.NullOr(Schema.String),
		machine: Schema.String,
		harness: Schema.Literals(["claude-code", "codex"]),
	},
	success: CodeStarted,
	invalidates: () => [CodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const random = yield* SecureRandom.SecureRandom
			const decodeMachine = Schema.decodeUnknownOption(MachineId)
			return ({ prompt, project, machine, harness }) =>
				Effect.gen(function* () {
					const id = `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
					const key = yield* random.uuidV4()
					const on = decodeMachine(machine)
					if (Option.isNone(on)) {
						return CodeStarted.make({ id: null, error: "Pick a machine to run this on." })
					}
					const asked = prompt.trim()
					yield* client.CodeOpen({
						session: {
							id,
							title: titleOf(asked),
							project,
							machine: on.value,
							harness,
							...(asked === "" ? {} : { prompt: asked }),
						},
						key,
					})
					return CodeStarted.make({ id, error: null })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(
							CodeStarted.make({
								id: null,
								error: error._tag === "Refused" ? error.message : "Couldn't reach the server.",
							}),
						),
					),
				)
		}),
	)
}

/**
 * Reads the sessions again. How a session stands on its machine is a reading
 * the machine sends, not a change, so no pulse tells a page of it: the screens
 * that show it ask again while a session may still move.
 */
export class RefreshCode extends Command.Service<RefreshCode>()("kira/RefreshCode", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.asVoid(Effect.all([TeamCodeSessions.invalidate(), CodeSessions.invalidate()])),
		),
	)
}

/** How often a screen asks how the sessions on machines stand. */
export const CODE_WATCH = "5 seconds"

export const MachineRevoked = Schema.TaggedStruct("MachineRevoked", {
	error: Schema.NullOr(Schema.String),
})

/** Disconnect one of your machines: its sign-in ends, and its sessions close to everyone. */
export class RevokeMachine extends Command.Service<RevokeMachine>()("kira/RevokeMachine", {
	args: { id: Schema.String },
	success: MachineRevoked,
	invalidates: () => [Machines, MachinesOnline, CodeSessions, TeamCodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			const decodeMachine = Schema.decodeUnknownOption(MachineId)
			return ({ id }: { readonly id: string }) =>
				Option.match(decodeMachine(id), {
					onNone: () => Effect.succeed(MachineRevoked.make({ error: "No such machine." })),
					onSome: (machine) =>
						client.MachineRevoke({ id: machine }).pipe(
							Effect.as(MachineRevoked.make({ error: null })),
							Effect.catch((error) =>
								Effect.succeed(
									MachineRevoked.make({
										error: error._tag === "Refused" ? error.message : "Couldn't reach the server.",
									}),
								),
							),
						),
				})
		}),
	)
}

/** The machines whose line to Kira is up right now. */
export class MachinesOnline extends Query.Service<MachinesOnline>()("kira/MachinesOnline", {
	success: Schema.Array(Schema.String),
	error: Schema.String,
	staleTime: "15 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) => () =>
				call(
					http,
					HttpClientRequest.get("/api/machines/online"),
					Schema.Struct({ online: Schema.Array(Schema.String) }),
				).pipe(Effect.map(({ online }) => online)),
		),
	)
}

export const CodeSent = Schema.TaggedStruct("CodeSent", { error: Schema.NullOr(Schema.String) })

/** Send a message to a session, or (with no text) stop its turn. */
export class SendCode extends Command.Service<SendCode>()("kira/SendCode", {
	args: { id: Schema.String, text: Schema.NullOr(Schema.String) },
	success: CodeSent,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, text }) =>
					call(
						http,
						text === null
							? HttpClientRequest.post(`/api/code/sessions/${id}/interrupt`)
							: HttpClientRequest.post(`/api/code/sessions/${id}/messages`).pipe(
									HttpClientRequest.bodyJsonUnsafe({ text }),
								),
						Schema.Unknown,
					).pipe(
						Effect.match({
							onSuccess: () => CodeSent.make({ error: null }),
							onFailure: (error) => CodeSent.make({ error }),
						}),
					),
		),
	)
}

export const CodeRetried = Schema.TaggedStruct("CodeRetried", {
	error: Schema.NullOr(Schema.String),
})

/** Start a session's run again after a failed start. */
export class RetryCode extends Command.Service<RetryCode>()("kira/RetryCode", {
	args: { id: Schema.String },
	success: CodeRetried,
	invalidates: () => [CodeSessions],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const client = yield* KiraClient
			return ({ id }: { readonly id: string }) =>
				client.CodeRetry({ id }).pipe(
					Effect.as(CodeRetried.make({ error: null })),
					Effect.catch((error) =>
						Effect.succeed(
							CodeRetried.make({
								error: error._tag === "Refused" ? error.message : "Couldn't reach the server.",
							}),
						),
					),
				)
		}),
	)
}

/** Where a session's run stands before it has any events: starting, failed, or running. */
export const runStateOf = (card: {
	readonly checkfu: string | null
	readonly failure: "refused" | "unreachable" | null
	/** on a person's machine, it runs once its terminal has started there */
	readonly machine?: string | null
	readonly terminal?: string | null
}) =>
	card.checkfu !== null || (typeof card.machine === "string" && typeof card.terminal === "string")
		? "running"
		: card.failure === null
			? "starting"
			: "failed"

/** Why a start failed, in the person's words. */
export const failureWords = (failure: "refused" | "unreachable") =>
	failure === "refused"
		? "The agent host wouldn't start this run. The model may not be available to your keys."
		: "Couldn't reach the agent host to start this run."

/** What the screen hears from a session: the feed's items, or that it can't reach the session. */
export type CodeFeedNews = CodeFeedItem | { readonly _tag: "Lost" }

/**
 * Follows a session: stored events first, then live ones. The server ends a feed after a few
 * minutes, so it reconnects from the last event it saw; when the server can't be reached a few times
 * running, it says the feed is lost.
 */
export class CodeFeed extends Context.Service<
	CodeFeed,
	{ readonly follow: (id: string) => Stream.Stream<CodeFeedNews> }
>()("kira/CodeFeed") {
	static readonly layer = Layer.effect(
		CodeFeed,
		Effect.map(Effect.service(HttpClient.HttpClient), (client) => {
			const http = client.pipe(HttpClient.filterStatusOk)
			const once = (id: string, after: Ref.Ref<number>) =>
				Stream.unwrap(
					Effect.gen(function* () {
						const from = yield* Ref.get(after)
						const response = yield* http.get(`/api/code/sessions/${id}/feed`, {
							urlParams: { after: String(from) },
						})
						return response.stream.pipe(
							Stream.decodeText,
							Stream.pipeThroughChannel(Sse.decodeDataSchema(CodeFeedItem)),
							Stream.map(({ data }) => data),
							Stream.tap((item) =>
								item._tag === "Event"
									? Ref.update(after, (seen) => Math.max(seen, item.event.seq))
									: Effect.void,
							),
						)
					}),
				)
			return {
				follow: (id: string) =>
					Stream.unwrap(
						Effect.map(Ref.make(0), (after) =>
							once(id, after).pipe(
								Stream.repeat(Schedule.spaced("1 second")),
								Stream.retry(Schedule.max([Schedule.exponential("1 second"), Schedule.recurs(5)])),
							),
						),
					).pipe(Stream.catchCause(() => Stream.succeed<CodeFeedNews>({ _tag: "Lost" }))),
			}
		}),
	)
}

/** What the agent did with one message: its replies and its tool calls, in order. */
export type TurnItem =
	| { readonly _tag: "Text"; readonly id: string; readonly body: string }
	| { readonly _tag: "Tools"; readonly id: string; readonly calls: ReadonlyArray<ToolCall> }

export interface Turn {
	readonly id: string
	readonly prompt: string
	readonly startedAt: string
	readonly endedAt: string | null
	readonly lastAt: string
	readonly state: "running" | "done" | "stopped" | "failed"
	readonly items: ReadonlyArray<TurnItem>
	readonly tokens: number
}

/** The words a tool call reads with: what it is, by its name first and Checkfu's category second. */
const kindOf = (name: string | null, kind: string | null): ToolCallKind => {
	const n = (name ?? "").toLowerCase()
	if (/bash|shell|exec|run|terminal|command/u.test(n)) {
		return "run"
	}
	if (/web_search|grep|glob|search|find/u.test(n)) {
		return "search"
	}
	if (/fetch|web/u.test(n)) {
		return "fetch"
	}
	if (/edit|patch|replace/u.test(n)) {
		return "edit"
	}
	if (/write|create/u.test(n)) {
		return "create"
	}
	if (/read|view|cat|open/u.test(n)) {
		return "read"
	}
	if (/^ls$|list/u.test(n)) {
		return "list"
	}
	switch (kind) {
		case "read":
			return "read"
		case "search":
			return "search"
		case "write":
			return "edit"
		case "execute":
			return "run"
		case "web":
			return "fetch"
		default:
			return "other"
	}
}

/** The message as the person wrote it, without the project brief Kira put in front of the first one. */
const promptOf = (text: string) => {
	const at = text.lastIndexOf(BRIEF_END)
	return at === -1 ? text : text.slice(at + BRIEF_END.length)
}
const BRIEF_END = "\n\n---\n\n"

const stopState = (reason: string): Turn["state"] =>
	reason === "" || reason === "end_turn"
		? "done"
		: /interrupt|cancel/u.test(reason)
			? "stopped"
			: /retries|error|fail/u.test(reason)
				? "failed"
				: "done"

/** A session's events, as turns: each message the person sent and what the agent did with it. */
export const turnsOf = (
	events: ReadonlyArray<CodeEvent>,
	preview: { readonly id: string; readonly text: string } | null,
): ReadonlyArray<Turn> => {
	const turns: Array<{
		id: string
		prompt: string
		startedAt: string
		endedAt: string | null
		lastAt: string
		state: Turn["state"]
		items: Array<
			| { _tag: "Text"; id: string; body: string }
			| { _tag: "Tools"; id: string; calls: Array<ToolCall> }
		>
		tokens: number
	}> = []
	const results = new Map<string, CodeEvent>()
	for (const event of events) {
		if (
			(event.type === "agent.tool_result" || event.type === "agent.mcp_tool_result") &&
			event.toolId !== null
		) {
			results.set(event.toolId, event)
		}
	}
	for (const event of events) {
		if (event.type === "user.message") {
			turns.push({
				id: event.id,
				prompt: promptOf(event.text),
				startedAt: event.at,
				endedAt: null,
				lastAt: event.at,
				state: "running",
				items: [],
				tokens: 0,
			})
			continue
		}
		const turn = turns.at(-1)
		if (turn === undefined) {
			continue
		}
		turn.lastAt = event.at || turn.lastAt
		switch (event.type) {
			case "session.status_running":
				turn.state = "running"
				turn.endedAt = null
				break
			case "session.status_idle":
				if (event.text === "requires_action") {
					break
				}
				turn.state = turn.state === "failed" ? "failed" : stopState(event.text)
				turn.endedAt = event.at
				turn.tokens += event.tokens
				break
			case "session.status_terminated":
				turn.state = turn.state === "running" ? "stopped" : turn.state
				turn.endedAt = turn.endedAt ?? event.at
				break
			case "session.error":
				turn.items.push({
					_tag: "Text",
					id: event.id,
					body: `**Something went wrong.** ${event.text}`,
				})
				break
			case "agent.message":
				if (event.text.trim() !== "") {
					turn.items.push({ _tag: "Text", id: event.id, body: event.text })
				}
				break
			case "agent.tool_use":
			case "agent.mcp_tool_use": {
				const result = event.toolId === null ? undefined : results.get(event.toolId)
				const kind = kindOf(event.tool, event.kind)
				const call: ToolCall = {
					id: event.id,
					kind,
					target: event.text.length > 400 ? `${event.text.slice(0, 399)}…` : event.text,
					status: result === undefined ? "running" : result.isError ? "failed" : "succeeded",
					...(result === undefined
						? {}
						: {
								duration: Math.max(0, Date.parse(result.at) - Date.parse(event.at)),
								output: result.text.length > 4000 ? `${result.text.slice(0, 3999)}…` : result.text,
							}),
					...(kind === "other" && event.tool !== null ? { label: `Called ${event.tool}` } : {}),
				}
				const last = turn.items.at(-1)
				if (last?._tag === "Tools") {
					last.calls.push(call)
				} else {
					turn.items.push({ _tag: "Tools", id: event.id, calls: [call] })
				}
				break
			}
		}
	}
	const last = turns.at(-1)
	if (last !== undefined && last.state !== "running") {
		// a call that never answered stopped with its turn
		for (const item of last.items) {
			if (item._tag === "Tools") {
				for (const [i, call] of item.calls.entries()) {
					if (call.status === "running") {
						item.calls[i] = { ...call, status: "stopped" }
					}
				}
			}
		}
	}
	if (last !== undefined && preview !== null && preview.text !== "" && last.state === "running") {
		last.items.push({ _tag: "Text", id: preview.id, body: preview.text })
	}
	return turns
}

/** Whether the agent is working now: the last turn hasn't ended. */
export const isWorking = (turns: ReadonlyArray<Turn>) => turns.at(-1)?.state === "running"

/** "now", "5m", "3h", "2d" */
export const ageOf = (at: number, now: number) => {
	const minutes = Math.max(0, Math.round((now - at) / 60_000))
	if (minutes < 1) {
		return "now"
	}
	if (minutes < 60) {
		return `${minutes}m`
	}
	const hours = Math.round(minutes / 60)
	if (hours < 24) {
		return `${hours}h`
	}
	return `${Math.round(hours / 24)}d`
}

type SessionsResult = AsyncResult.AsyncResult<ReadonlyArray<CodeSessionListed>, unknown>

/** The signed-in person's sessions, the last changed first. */
export const codeSessionsOf = (result: SessionsResult): ReadonlyArray<CodeSessionListed> =>
	Option.match(AsyncResult.value(result), {
		onNone: () => [],
		onSome: (sessions) => sessions.toSorted((a, b) => b.updatedAt - a.updatedAt),
	})
