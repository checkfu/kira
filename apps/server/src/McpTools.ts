import * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import type * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { publicHttps } from "./ConnectionSignInRoutes.ts"

/**
 * The tools a server lists, asked of the server itself, with no key: for one that needs none. kira says hello
 * the way an MCP client does (initialize, then initialized, then tools/list), over https to a public address
 * only (the rule the account sign-in holds to), and reads names alone. A server that wants a key, answers
 * badly or is not reachable is none: undefined, never a guess. What it says is data, shown as text.
 */

/** What one call of the asking came to: the server's words, that it asks for a key, or none. */
type Said =
	| { readonly text: string; readonly session: string | undefined }
	| "key"
	| { readonly refused: number }
	| undefined

const ANSWER_MOST = 256 * 1024
const PAGES_MOST = 5
const NAMES_MOST = 500

const Result = Schema.Struct({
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

/** A reply's JSON, whether the server sent it plain or as an event stream. */
const jsonOf = (text: string): string | undefined => {
	const trimmed = text.trim()
	if (trimmed.startsWith("{")) {
		return trimmed
	}
	const data = trimmed
		.split("\n")
		.filter((line) => line.startsWith("data:"))
		.map((line) => line.slice(5).trim())
		.find((line) => line.startsWith("{") && line.includes('"result"'))
	return data
}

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
): Effect.Effect<ReadonlyArray<Listed> | "key" | Refused | undefined> => {
	if (publicHttps(server) === undefined) {
		return Effect.undefined
	}
	const post = (body: unknown, session: string | undefined) => {
		const hello = HttpClientRequest.post(server).pipe(
			HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
			HttpClientRequest.bodyJsonUnsafe(body),
		)
		return web
			.execute(
				session === undefined
					? hello
					: HttpClientRequest.setHeader(hello, "mcp-session-id", session),
			)
			.pipe(
				Effect.flatMap((response): Effect.Effect<Said, HttpClientError.HttpClientError> => {
					if (response.status >= 200 && response.status < 300) {
						return Effect.map(response.text, (text): Said => ({
							text: text.length > ANSWER_MOST ? "" : text,
							session: response.headers["mcp-session-id"],
						}))
					}
					// the server asks for a key, which is not the same as one that could not be reached, nor
					// as one that answered and said no
					return Effect.succeed(
						response.status === 401 || response.status === 403
							? "key"
							: response.status >= 400
								? { refused: response.status }
								: undefined,
					)
				}),
				Effect.timeout("10 seconds"),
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
		if (hello === undefined || jsonOf(hello.text) === undefined) {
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
			const json = listed === undefined ? undefined : jsonOf(listed.text)
			const read = json === undefined ? Option.none() : decodeResult(json)
			if (Option.isNone(read) || read.value.result?.tools === undefined) {
				return undefined
			}
			names.push(
				...read.value.result.tools
					.filter((tool) => NAME.test(tool.name))
					.map((tool) => ({
						name: tool.name,
						description: (tool.description ?? "").slice(0, 2000),
						readOnly: tool.annotations?.readOnlyHint === true,
						inputSchema: (tool.inputSchema ?? {}) as import("effect").Schema.Json,
					})),
			)
			cursor = read.value.result.nextCursor
			if (cursor === undefined || names.length >= NAMES_MOST) {
				break
			}
		}
		return names.slice(0, NAMES_MOST)
	})
}
