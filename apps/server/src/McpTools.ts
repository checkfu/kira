import * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { publicHttps } from "./ConnectionSignInRoutes.ts"

/**
 * The tools a server lists, asked of the server itself, with no key: for one that needs none. Kira says hello
 * the way an MCP client does (initialize, then initialized, then tools/list), over https to a public address
 * only (the rule the account sign-in holds to), and reads names alone. A server that wants a key, answers
 * badly or is not reachable is none: undefined, never a guess. What it says is data, shown as text.
 */

const ANSWER_MOST = 256 * 1024
const PAGES_MOST = 5
const NAMES_MOST = 500

const Result = Schema.Struct({
	result: Schema.optional(
		Schema.Struct({
			tools: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String }))),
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

export const askTools = (
	web: HttpClient.HttpClient,
	server: string,
): Effect.Effect<ReadonlyArray<string> | undefined> => {
	if (publicHttps(server) === undefined) {
		return Effect.succeed(undefined)
	}
	const post = (body: unknown, session: string | undefined) =>
		web
			.execute(
				HttpClientRequest.post(server).pipe(
					HttpClientRequest.setHeader("accept", "application/json, text/event-stream"),
					...(session === undefined
						? []
						: [HttpClientRequest.setHeader("mcp-session-id", session)]),
					HttpClientRequest.bodyJsonUnsafe(body),
				),
			)
			.pipe(
				Effect.flatMap((response) =>
					response.status >= 200 && response.status < 300
						? Effect.map(response.text, (text) => ({
								text: text.length > ANSWER_MOST ? "" : text,
								session: response.headers["mcp-session-id"],
							}))
						: Effect.succeed(undefined),
				),
				Effect.timeout("10 seconds"),
				Effect.orElseSucceed(() => undefined),
			)
	return Effect.gen(function* () {
		const hello = yield* post(
			{
				jsonrpc: "2.0",
				id: 1,
				method: "initialize",
				params: {
					protocolVersion: "2025-03-26",
					capabilities: {},
					clientInfo: { name: "Kira", version: "1" },
				},
			},
			undefined,
		)
		if (hello === undefined || jsonOf(hello.text) === undefined) {
			return undefined
		}
		const session = hello.session
		yield* post({ jsonrpc: "2.0", method: "notifications/initialized" }, session)
		const names: Array<string> = []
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
			const json = listed === undefined ? undefined : jsonOf(listed.text)
			const read = json === undefined ? Option.none() : decodeResult(json)
			if (Option.isNone(read) || read.value.result?.tools === undefined) {
				return undefined
			}
			names.push(...read.value.result.tools.map((tool) => tool.name))
			cursor = read.value.result.nextCursor
			if (cursor === undefined || names.length >= NAMES_MOST) {
				break
			}
		}
		return names.slice(0, NAMES_MOST)
	})
}
