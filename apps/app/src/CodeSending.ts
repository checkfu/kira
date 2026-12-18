import { Effect, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"
import { call } from "./CodeRun.ts"
import { give } from "./CodeStartFiles.ts"
import { picturesOf } from "./bots/Pictures.ts"

// What is sent to a session on the agents' host: words, each picture for the agent to see and kept as
// a file of the session too, or a stop.

/** What a message to a session is sent as. */
export const sendCode =
	(http: HttpClient.HttpClient) =>
	({
		id,
		text,
		files = [],
		how,
	}: {
		readonly id: string
		readonly text: string | null
		readonly files?: ReadonlyArray<globalThis.File> | undefined
		readonly how?: "steer" | "queue" | undefined
	}) =>
		text === null
			? call(
					http,
					HttpClientRequest.post(`/api/code/sessions/${id}/interrupt`),
					Schema.Unknown,
				).pipe(Effect.as(null))
			: Effect.gen(function* () {
					const pictures = files.length === 0 ? [] : yield* picturesOf(files)
					// a picture goes in the message for the agent to see, and is kept as a file of the session
					// too, which the conversation shows again
					const given = yield* Effect.forEach(files, (file) => give(http, id, null, file))
					const attached = given.flatMap((one) =>
						one === null || one.size === undefined
							? []
							: [{ name: one.name, path: one.path, size: one.size }],
					)
					const answered = yield* call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/messages`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								text,
								...(pictures.length === 0 ? {} : { pictures }),
								...(attached.length === 0 ? {} : { attached }),
								...(how === undefined ? {} : { mode: how }),
							}),
						),
						Schema.Unknown,
					)
					return Schema.is(Schema.Struct({ note: Schema.String }))(answered) ? answered.note : null
				})
