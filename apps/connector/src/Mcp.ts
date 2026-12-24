import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import type { SignedIn } from "./SignIn.ts"

/**
 * kira's door for an agent that can only start a program and talk to it: each message the agent
 * writes, a line of JSON, goes to the door as its person's own app, and the answer comes back as a
 * line. It has no tools of its own, so the door's list stays the only one. Nothing else is ever
 * written to standard output: a stray word there breaks the agent's side.
 */

const Meta = Schema.Struct({
	"io.modelcontextprotocol/protocolVersion": Schema.optional(Schema.String),
})
const Message = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.optional(Schema.Union([Schema.String, Schema.Finite])),
		method: Schema.optional(Schema.String),
		params: Schema.optional(
			Schema.Struct({
				_meta: Schema.optional(Meta),
				name: Schema.optional(Schema.Unknown),
				uri: Schema.optional(Schema.Unknown),
			}),
		),
	}),
)
type Message = typeof Message.Type
const Json = Schema.fromJsonString(Schema.Json)

/** The most calls under way at once: an agent asks a handful together. */
const AT_ONCE = 16
/** JSON-RPC's codes for a line that isn't JSON, and for a call that got no answer. */
const NOT_JSON = -32_700
const NOT_ANSWERED = -32_603

/** What the newest revision says in headers as well: which it is, the call, and what it is for. */
const headersOf = ({ method, params }: Message): Record<string, string> => {
	const revision = params?._meta?.["io.modelcontextprotocol/protocolVersion"]
	const about = params?.name ?? params?.uri
	return revision === undefined || method === undefined
		? {}
		: {
				"mcp-protocol-version": revision,
				"mcp-method": method,
				...(typeof about === "string" && /^[\u0020-\u007E]{1,200}$/u.test(about)
					? { "mcp-name": about }
					: {}),
			}
}

const refusal = (id: Message["id"] | null, code: number, message: string) =>
	JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } })

/** Passes messages both ways until the agent closes its side. `again` says how to sign in again. */
export const passing = (signedIn: SignedIn, again: string) =>
	Effect.gen(function* () {
		const stdio = yield* Stdio.Stdio
		const http = yield* HttpClient.HttpClient

		/** One message put to the door: the line it is answered with, or none for a notification. */
		const pass = (line: string) =>
			Effect.gen(function* () {
				const read = Schema.decodeOption(Message)(line)
				if (Option.isNone(read)) {
					return refusal(null, NOT_JSON, "That line is not one JSON-RPC message.")
				}
				const { id } = read.value
				const unanswered = (why: string) =>
					id === undefined ? undefined : refusal(id, NOT_ANSWERED, why)
				return yield* Effect.gen(function* () {
					const { access } = yield* signedIn.current
					const response = yield* http.execute(
						HttpClientRequest.post(`${signedIn.door}/mcp`).pipe(
							HttpClientRequest.bearerToken(access),
							HttpClientRequest.setHeaders({
								accept: "application/json, text/event-stream",
								...headersOf(read.value),
							}),
							HttpClientRequest.bodyText(line, "application/json"),
						),
					)
					if (response.status === 401) {
						return unanswered(`This sign-in to kira has ended. ${again}`)
					}
					const said = Schema.decodeOption(Json)(yield* response.text)
					if (id === undefined) {
						return
					}
					// written again, so an answer spread over lines is still one
					return Option.isSome(said)
						? JSON.stringify(said.value)
						: unanswered(`kira answered ${response.status}, and not in a way an agent can read.`)
				}).pipe(
					Effect.catchTags({
						SignInError: (error) =>
							Effect.succeed(
								unanswered(error.ended === true ? `${error.message} ${again}` : error.message),
							),
						HttpClientError: () => Effect.succeed(unanswered("kira could not be reached.")),
					}),
				)
			})

		yield* stdio.stdin.pipe(
			Stream.decodeText(),
			Stream.splitLines,
			Stream.filter((line) => line.trim() !== ""),
			Stream.mapEffect(pass, { concurrency: AT_ONCE, unordered: true }),
			Stream.filter((line) => line !== undefined),
			Stream.map((line) => `${line}\n`),
			Stream.run(stdio.stdout()),
			// the agent went, or closed its side: there is nobody to tell
			Effect.catchTag("PlatformError", () => Effect.void),
		)
	})
