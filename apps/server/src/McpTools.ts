import type { Board } from "@kira/board/Board"
import type { Connection } from "@kira/board/Connections"
import { webAddress } from "@kira/board/FromWeb"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Sse from "effect/encoding/Sse"
import * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Sink from "effect/Sink"
import * as Stream from "effect/Stream"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { askBoard } from "./Answered.ts"

/**
 * The tools a server lists, asked of the server itself: with no key, for one that needs none, or with the one
 * its person gave a moment ago (`listSignedIn`), as kira keeps none to ask with later. kira says hello the way
 * an MCP client does (initialize, then initialized, then tools/list), over https to a public address only (the
 * rule the account sign-in holds to), and reads names alone. A server that wants a key, answers badly or is
 * not reachable is none: undefined, never a guess. What it says is data, shown as text.
 */

/** What one call of the asking came to: the server's words, that it asks for a key, or none. */
type Said =
	| {
			readonly result: NonNullable<typeof Result.Type.result>
			readonly session: string | undefined
	  }
	| "key"
	| { readonly refused: number }
	| undefined

const ANSWER_MOST = 256 * 1024
const PAGES_MOST = 5
const NAMES_MOST = 500

const Result = Schema.Struct({
	jsonrpc: Schema.Literal("2.0"),
	id: Schema.Int,
	error: Schema.optional(Schema.Json),
	result: Schema.optional(
		Schema.Struct({
			tools: Schema.optional(
				Schema.Array(
					Schema.Struct({
						name: Schema.String,
						description: Schema.optional(Schema.String),
						annotations: Schema.optional(
							Schema.Struct({ readOnlyHint: Schema.optional(Schema.Boolean) }),
						),
						inputSchema: Schema.optional(Schema.Json),
					}),
				),
			),
			nextCursor: Schema.optional(Schema.String),
		}),
	),
})
const decodeResult = Schema.decodeOption(Schema.fromJsonString(Result))

/** Some hosts serve events as text/plain. Read the first nonblank chunk to choose the decoder. */
const reply = (response: HttpClientResponse.HttpClientResponse, id: number) =>
	Effect.gen(function* () {
		let remaining = ANSWER_MOST
		const [first, rest] = yield* response.stream.pipe(
			Stream.mapEffect((chunk) => {
				remaining -= chunk.byteLength
				return remaining < 0 ? Effect.fail("Answer too large") : Effect.succeed(chunk)
			}),
			Stream.decodeText,
			Stream.dropWhile((text) => text.trim() === ""),
			Stream.peel(Sink.head<string>()),
		)
		if (Option.isNone(first)) {
			return undefined
		}
		const text = Stream.concat(Stream.succeed(first.value), rest)
		const messages = first.value.trimStart().startsWith("{")
			? Stream.fromEffect(Stream.mkString(text))
			: text.pipe(
					Stream.pipeThroughChannel(Sse.decode({ maxEventSize: ANSWER_MOST })),
					Stream.map((event) => event.data),
				)
		const match = yield* messages.pipe(
			Stream.map((data) => decodeResult(data)),
			Stream.filter((read) => Option.isSome(read) && read.value.id === id),
			Stream.runHead,
		)
		const message = Option.getOrUndefined(Option.flatten(match))
		return message?.error === undefined ? message?.result : undefined
	})

/** A server that answered and said no: the status it answered with. */
export interface Refused {
	readonly refused: number
}

/**
 * A tool as a server lists it: its name, its own words for it (outside text), whether it says it
 * only reads, and the schema of what it takes — the server's own words too, held to be shown as
 * data and never obeyed.
 */
export interface Listed {
	readonly name: string
	readonly description: string
	readonly readOnly: boolean
	readonly inputSchema: Schema.Json
}

/** What signs a request in: the header it goes in, and all that header says. */
interface SignedInWith {
	readonly header: string
	readonly value: Redacted.Redacted
}

/** A name kira can hold: letters, digits and . _ - only, up to 64 (a connection's tool). */
const NAME = /^[A-Za-z0-9_.-]{1,64}$/u

export const askTools = (
	web: HttpClient.HttpClient,
	server: string,
): Effect.Effect<ReadonlyArray<string> | undefined> =>
	Effect.map(listTools(web, server), (listed) =>
		listed === undefined || listed === "key" || "refused" in listed
			? undefined
			: listed.map((tool) => tool.name),
	)

/**
 * What a server lists, with its words for each: the same asking as `askTools`, which reads the names.
 * "key": the server answered that it wants a key (401, 403), which is not a server that could not be reached.
 */
export const listTools = (
	web: HttpClient.HttpClient,
	server: string,
	signIn?: SignedInWith,
): Effect.Effect<ReadonlyArray<Listed> | "key" | Refused | undefined> => {
	if (webAddress(server, { anyPort: true }) === undefined) {
		return Effect.undefined
	}
	const post = (
		body: {
			readonly id?: number
			readonly method: string
			readonly jsonrpc: string
			readonly params?: unknown
		},
		session: string | undefined,
	) => {
		const hello = HttpClientRequest.post(server).pipe(
			HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
			HttpClientRequest.bodyJsonUnsafe(body),
			(asking) =>
				signIn === undefined
					? asking
					: HttpClientRequest.setHeader(asking, signIn.header, Redacted.value(signIn.value)),
		)
		return HttpClient.withScope(web)
			.execute(
				session === undefined
					? hello
					: HttpClientRequest.setHeader(hello, "mcp-session-id", session),
			)
			.pipe(
				Effect.flatMap((response) => {
					if (response.status >= 200 && response.status < 300) {
						return body.id === undefined
							? Effect.undefined
							: Effect.map(reply(response, body.id), (result): Said =>
									result === undefined
										? undefined
										: { result, session: response.headers["mcp-session-id"] },
								)
					}
					// the server asks for a key, which is not the same as one that could not be reached, nor
					// as one that answered and said no
					return Effect.succeed<Said>(
						response.status === 401 || response.status === 403
							? "key"
							: response.status >= 400
								? { refused: response.status }
								: undefined,
					)
				}),
				Effect.timeout("10 seconds"),
				Effect.scoped,
				Effect.orElseSucceed((): Said => undefined),
			)
	}
	return Effect.gen(function* () {
		const hello = yield* post(
			{
				jsonrpc: "2.0",
				id: 1,
				method: "initialize",
				params: {
					protocolVersion: "2025-03-26",
					capabilities: {},
					clientInfo: { name: "kira", version: "1" },
				},
			},
			undefined,
		)
		if (hello === "key") {
			return "key" as const
		}
		if (hello !== undefined && "refused" in hello) {
			return hello
		}
		if (hello === undefined) {
			return undefined
		}
		const session = hello.session
		yield* post({ jsonrpc: "2.0", method: "notifications/initialized" }, session)
		const names: Array<Listed> = []
		let cursor: string | undefined
		for (let page = 0; page < PAGES_MOST; page += 1) {
			const listed = yield* post(
				{
					jsonrpc: "2.0",
					id: 2 + page,
					method: "tools/list",
					...(cursor === undefined ? {} : { params: { cursor } }),
				},
				session,
			)
			if (listed === "key") {
				return "key" as const
			}
			if (listed !== undefined && "refused" in listed) {
				return listed
			}
			if (listed?.result.tools === undefined) {
				return undefined
			}
			names.push(
				...listed.result.tools
					.filter((tool) => NAME.test(tool.name))
					.map((tool) => ({
						name: tool.name,
						description: (tool.description ?? "").slice(0, 2000),
						readOnly: tool.annotations?.readOnlyHint === true,
						inputSchema: tool.inputSchema ?? {},
					})),
			)
			cursor = listed.result.nextCursor
			if (cursor === undefined || names.length >= NAMES_MOST) {
				break
			}
		}
		return names.slice(0, NAMES_MOST)
	})
}

/** How long a person who gave a key, or came back from an app's page, waits for its tools to be listed. */
const LISTED_WITHIN = "10 seconds"

/**
 * Lists a connection's tools with the key or sign-in it was given just now, for a person to confirm: the
 * agent service, which holds it from here on, lists none. The key goes to the connection's own address, where
 * it was given to go. For one still being checked, or that broke and is checked again by this; a server that
 * won't list leaves it as it was, to have a tool typed by name. It never fails: the key is kept either way.
 */
export const listSignedIn = (
	board: Pick<Board, "connections">,
	web: HttpClient.HttpClient,
	{ id, server }: Pick<Connection, "id" | "server">,
	signIn: SignedInWith,
	actor: Actor,
): Effect.Effect<void> => {
	const waits = () => {
		const state = board.connections.get(id)?.state
		return state === "checking" || state === "broken"
	}
	return Effect.gen(function* () {
		if (!waits()) {
			return
		}
		const listed = yield* listTools(web, server, signIn).pipe(
			Effect.timeout(LISTED_WITHIN),
			Effect.orElseSucceed(() => undefined),
		)
		if (
			listed === undefined ||
			listed === "key" ||
			"refused" in listed ||
			listed.length === 0 ||
			!waits()
		) {
			return
		}
		const at = yield* Clock.currentTimeMillis
		yield* askBoard(() => {
			if (board.connections.get(id)?.state === "broken") {
				board.connections.reconnect(id, { ...actor, at }, `connection:${id}:signed-in:${at}`)
			}
			board.connections.listed(id, listed, at)
		})
	}).pipe(Effect.ignore)
}
