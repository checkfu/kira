import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Option from "effect/Option"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import type { ScriptKey } from "./ScriptKey.ts"

/**
 * Bots in kira, from a terminal or a script, on a key (ScriptKey.ts): which there are, a message to
 * one, and its answer waited for. What each may do is the server's to say.
 */

const Bots = Schema.Struct({
	bots: Schema.Array(
		Schema.Struct({ id: Schema.String, name: Schema.String, purpose: Schema.String }),
	),
})
const Sent = Schema.Struct({ chat: Schema.String, url: Schema.String })
/** `state` is read as words: a kira newer than this program may have others. */
const Read = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	bot: Schema.String,
	state: Schema.String,
	why: Schema.optionalKey(Schema.String),
	said: Schema.Array(Schema.Struct({ text: Schema.String, at: Schema.NullOr(Schema.String) })),
	position: Schema.String,
	more: Schema.optionalKey(Schema.Boolean),
	url: Schema.String,
	outside: Schema.optionalKey(Schema.Boolean),
})
export type Read = typeof Read.Type
const Refusal = Schema.fromJsonString(Schema.Struct({ error: Schema.String }))

export class BotCallError extends Data.TaggedError("BotCallError")<{
	readonly message: string
	/** nothing was decided: the same call may do later */
	readonly again: boolean
}> {}

/** The most seconds one read waits, as the server allows. */
const WAIT = "50"

/** A call to the door, asked again a few times where kira could not be reached or could not answer. */
const call = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	{ door, key }: ScriptKey,
	request: (address: string) => HttpClientRequest.HttpClientRequest,
) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const unreached = () =>
			new BotCallError({ message: `kira could not be reached at ${door}.`, again: true })
		const response = yield* Effect.mapError(
			http.execute(request(`${door}/api/bots`).pipe(HttpClientRequest.bearerToken(key))),
			unreached,
		)
		const body = yield* Effect.mapError(response.text, unreached)
		if (response.status !== 200) {
			return yield* new BotCallError({
				message: Option.match(Schema.decodeOption(Refusal)(body), {
					onNone: () => `kira would not do that (${response.status}).`,
					onSome: ({ error }) => error,
				}),
				again: response.status === 429 || response.status >= 500,
			})
		}
		return yield* Effect.mapError(
			Schema.decodeEffect(Schema.fromJsonString(schema))(body),
			() => new BotCallError({ message: "kira's answer was not understood.", again: false }),
		)
	}).pipe(
		Effect.retry({
			while: ({ again }) => again,
			times: 4,
			schedule: Schedule.exponential("1 second"),
		}),
	)

export const listBots = (held: ScriptKey) =>
	Effect.map(call(Bots, held, HttpClientRequest.get), ({ bots }) => bots)

/**
 * Sends a message: to a bot, by its name or id, which starts a conversation, or into one, by its id.
 * `once` is the same each time this message is tried, so a lost answer never sends it twice.
 */
export const sayTo = (held: ScriptKey, to: string, message: string, once: string) =>
	call(Sent, held, (address) =>
		HttpClientRequest.post(
			`${address}/${to.startsWith("chat_") ? "chats/" : ""}${encodeURIComponent(to)}/messages`,
		).pipe(
			HttpClientRequest.setHeader("idempotency-key", once),
			HttpClientRequest.bodyJsonUnsafe({ message }),
		),
	)

/** Reads a conversation from a place in it until its bot is done, or waits on somebody else. */
export const waitFor = (held: ScriptKey, chat: string, after: string | null) =>
	Effect.gen(function* () {
		const said: Array<Read["said"][number]> = []
		let place = after
		let read: Read
		do {
			const from = place
			read = yield* call(Read, held, (address) =>
				HttpClientRequest.get(`${address}/chats/${encodeURIComponent(chat)}`).pipe(
					HttpClientRequest.setUrlParams({
						wait: WAIT,
						...(from === null ? {} : { after: from }),
					}),
				),
			)
			said.push(...read.said)
			place = read.position
		} while (read.more === true || read.state === "starting" || read.state === "working")
		return { ...read, said }
	})

/** Words from kira as a terminal may show them: nothing in them moves its cursor or sets its title. */
export const plainly = (text: string): string => text.replaceAll(/(?![\n\t])\p{Cc}/gu, "")
