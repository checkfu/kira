import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import type { ScriptKey } from "./ScriptKey.ts"

// Calls to kira on a key for scripts (ScriptKey.ts): what the bot and session commands share.

export class KeyCallError extends Data.TaggedError("KeyCallError")<{
	readonly message: string
	/** nothing was decided: the same call may do later */
	readonly again: boolean
}> {}

/** Whether kira answered that it could not say just now, rather than no. */
export const isPassing = (status: number): boolean => status === 429 || status >= 500

/**
 * A call to the door, its answer as `read` takes it: asked again a few times where kira could not be
 * reached or could not answer, so what changes something carries a key of its own.
 */
export const keyCall = <A>(
	{ door, key }: ScriptKey,
	request: HttpClientRequest.HttpClientRequest,
	read: (status: number, body: string) => Effect.Effect<A, KeyCallError>,
) => {
	const unreached = () =>
		new KeyCallError({ message: `kira could not be reached at ${door}.`, again: true })
	return Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const response = yield* Effect.mapError(
			http.execute(request.pipe(HttpClientRequest.bearerToken(key))),
			unreached,
		)
		return yield* read(response.status, yield* Effect.mapError(response.text, unreached))
	}).pipe(
		Effect.retry({
			while: ({ again }) => again,
			times: 4,
			schedule: Schedule.exponential("1 second"),
		}),
	)
}

/** An answer as the shape it should have. */
export const understood = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	body: string,
) =>
	Effect.mapError(
		Schema.decodeEffect(Schema.fromJsonString(schema))(body),
		() => new KeyCallError({ message: "kira's answer was not understood.", again: false }),
	)

/** Words from kira as a terminal may show them: nothing in them moves its cursor or sets its title. */
export const plainly = (text: string): string => text.replaceAll(/(?![\n\t])\p{Cc}/gu, "")
