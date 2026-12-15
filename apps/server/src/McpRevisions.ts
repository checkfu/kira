import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as ServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

// The door speaks MCP 2026-07-28, which needs no session: each request carries who is asking.
// Apps on the two revisions before it (2025-11-25, 2025-06-18, and 2025-03-26 too) open with
// `initialize` and then send plain calls. Kira answers those without a session as well: it
// answers `initialize` from the door's own discovery, answers a ping and a notification itself,
// and hands every other call to the door as a 2026 request, then answers it in the older shape.
// No session id is ever made or sent, and GET is still answered 405 by the door.

/** The revision the door itself serves. */
export const CURRENT = "2026-07-28"

/** The older revisions answered without a session, newest first. */
export const OLDER = ["2025-11-25", "2025-06-18", "2025-03-26"] as const

const PROTOCOL_HEADER = "mcp-protocol-version"

/** One JSON-RPC message as an older app sends it. */
const Message = Schema.Struct({
	jsonrpc: Schema.Literal("2.0"),
	id: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
	method: Schema.String,
	params: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
})
type Message = typeof Message.Type

/** What the door answers, read back. */
const Reply = Schema.Struct({
	jsonrpc: Schema.Literal("2.0"),
	id: Schema.optional(Schema.Json),
	result: Schema.optional(Schema.Record(Schema.String, Schema.Json)),
	error: Schema.optional(Schema.Json),
})
type Reply = typeof Reply.Type

const decodeMessage = Schema.decodeUnknownOption(Message)
const decodeReply = Schema.decodeUnknownOption(Schema.fromJsonString(Reply))

/** JSON-RPC's codes for a body that isn't JSON, isn't one request, or couldn't be answered. */
const NOT_JSON = -32_700
const NOT_ONE_REQUEST = -32_600
const NOT_ANSWERED = -32_603

/** A JSON-RPC answer, as JSON with no session header. */
const answer = (body: Schema.Json, status = 200) => HttpServerResponse.jsonUnsafe(body, { status })

const refused = (id: Schema.Json | undefined, code: number, message: string) =>
	answer({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, 400)

/** A message's own `_meta`, when it sent one as an object. */
const metaOf = (meta: Schema.Json | undefined): Readonly<Record<string, Schema.Json>> =>
	isJsonObject(meta) ? meta : {}

const isJsonObject = Schema.is(Schema.Record(Schema.String, Schema.Json))

/** The revision an app asked for, if Kira answers it; otherwise the newest older one. */
export const revisionFor = (asked: unknown): string =>
	OLDER.find((each) => each === asked) ?? OLDER[0]

/** A name as a header holds it: printable ASCII only, or not at all. */
const headerName = (name: unknown) =>
	typeof name === "string" && /^[\u0020-\u007e]{1,200}$/u.test(name) ? { "mcp-name": name } : {}

/**
 * What the door serves, as an older app is told it: not logging, whose logging/setLevel is gone
 * from 2026 and so is never answered here, nor completions, for the prompts and resources the
 * door has none of.
 */
/** The server's own words about itself, as a result's `_meta` carries them. */
const decodeMeta = Schema.decodeUnknownOption(
	Schema.Struct({ "io.modelcontextprotocol/serverInfo": Schema.Json }),
)

const servedBefore = (capabilities: Schema.Json | undefined): Schema.Json => {
	if (!isJsonObject(capabilities)) {
		return { tools: { listChanged: false } }
	}
	return Object.fromEntries(
		Object.entries(capabilities).filter(([name]) => name !== "logging" && name !== "completions"),
	)
}

/** The fields only a 2026 answer has, taken off for an older app. */
const older = (result: Readonly<Record<string, Schema.Json>>): Schema.Json => {
	const { resultType: _type, ttlMs: _ttl, cacheScope: _scope, _meta, ...rest } = result
	const meta =
		typeof _meta === "object" && _meta !== null
			? Object.fromEntries(
					Object.entries(_meta).filter(([key]) => key !== "io.modelcontextprotocol/serverInfo"),
				)
			: {}
	return Object.keys(meta).length === 0 ? rest : { ...rest, _meta: meta }
}

/**
 * The door, answering older revisions as well as its own. `door` reads the request it is given
 * from the context, so a call from an older app is handed to it as the 2026 request it means.
 */
export const withOlderRevisions = <E, R>(
	door: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const version = Headers.get(request.headers, PROTOCOL_HEADER)
		if (request.method !== "POST" || (version._tag === "Some" && version.value === CURRENT)) {
			return yield* door
		}
		const body = yield* Effect.option(request.json)
		if (body._tag === "None") {
			return refused(null, NOT_JSON, "The request is not JSON.")
		}
		const message = decodeMessage(body.value)
		if (message._tag === "None") {
			return refused(null, NOT_ONE_REQUEST, "Send one JSON-RPC request at a time.")
		}
		const { id, method, params } = message.value

		/** One call put to the door as 2026, and its answer read back. */
		const ask = (called: string, given: Message["params"]) =>
			Effect.gen(function* () {
				const sent = {
					jsonrpc: "2.0",
					id: id ?? 0,
					method: called,
					params: {
						...given,
						_meta: {
							...metaOf(given?.["_meta"]),
							"io.modelcontextprotocol/protocolVersion": CURRENT,
							"io.modelcontextprotocol/clientCapabilities": {},
						},
					},
				}
				// the request's own headers, but for its length, which the new body sets itself
				const forwarded = Object.fromEntries(
					Object.entries(request.headers).filter(([name]) => name !== "content-length"),
				)
				const headers = {
					...forwarded,
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
					[PROTOCOL_HEADER]: CURRENT,
					"mcp-method": called,
					// 2026 names what a call is for in a header too: a tool or prompt, or a resource's address
					...(called === "tools/call" || called === "prompts/get"
						? headerName(given?.["name"])
						: called === "resources/read"
							? headerName(given?.["uri"])
							: {}),
				}
				const asked = ServerRequest.fromWeb(
					new Request(new URL(request.url, "http://kira").href, {
						method: "POST",
						headers,
						body: JSON.stringify(sent),
					}),
				)
				const response = yield* door.pipe(Effect.provideService(HttpServerRequest, asked))
				const text = yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())
				return { status: response.status, reply: decodeReply(text) }
			})

		if (id === undefined) {
			// a notification, such as notifications/initialized: nothing to answer
			return HttpServerResponse.empty({ status: 202 })
		}
		if (method === "ping") {
			return answer({ jsonrpc: "2.0", id, result: {} })
		}
		if (method === "initialize") {
			const found = yield* ask("server/discover", {})
			const result = found.reply._tag === "Some" ? found.reply.value.result : undefined
			// the door's own refusal, such as an origin it doesn't take, is answered as it said it
			const error = found.reply._tag === "Some" ? found.reply.value.error : undefined
			if (result === undefined && error !== undefined) {
				return answer({ jsonrpc: "2.0", id, error }, found.status)
			}
			if (result === undefined) {
				return refused(id, NOT_ANSWERED, "Kira couldn't say what it serves just now. Try again.")
			}
			const meta = result["_meta"]
			const serverInfo = Option.match(decodeMeta(meta), {
				onNone: () => ({ name: "kira", version: "0.1.0" }),
				onSome: (found) => found["io.modelcontextprotocol/serverInfo"],
			})
			return answer({
				jsonrpc: "2.0",
				id,
				result: {
					protocolVersion: revisionFor(params?.["protocolVersion"]),
					capabilities: servedBefore(result["capabilities"]),
					serverInfo,
					...(typeof result["instructions"] === "string"
						? { instructions: result["instructions"] }
						: {}),
				},
			})
		}
		const done = yield* ask(method, params)
		if (done.reply._tag === "None") {
			return refused(id, NOT_ANSWERED, "Kira couldn't answer that just now. Try again.")
		}
		const reply: Reply = done.reply.value
		return answer(
			reply.result === undefined
				? { jsonrpc: "2.0", id, error: reply.error ?? null }
				: { jsonrpc: "2.0", id, result: older(reply.result) },
			done.status,
		)
	})
