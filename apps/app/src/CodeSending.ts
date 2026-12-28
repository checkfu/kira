import { Effect, Schema } from "effect"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"
import { call, callAgain } from "./CodeRun.ts"
import { give } from "./CodeStartFiles.ts"
import { picturesOf } from "./bots/Pictures.ts"

// What is sent to a session: words, each picture for the agent to see and kept as
// a file of the session too, or a stop.

const selection = Symbol()

/** A preview selection stays removable in the composer until its owner sends it. */
export class PreviewPick extends File {
	readonly [selection]: string
	constructor(tag: string, words: string) {
		super([words], `Picked ${tag.replaceAll(/[^a-z0-9-]/gu, "")}.txt`, { type: "text/plain" })
		this[selection] = words
	}
}

/** What a message to a session is sent as. */
export const sendCode =
	(http: HttpClient.HttpClient) =>
	({
		id,
		text,
		files = [],
		local = false,
		how,
		said,
		again = false,
	}: {
		readonly id: string
		readonly text: string | null
		readonly local?: boolean | undefined
		readonly files?: ReadonlyArray<globalThis.File> | undefined
		readonly how?: "steer" | "queue" | undefined
		readonly said?: string | undefined
		readonly again?: boolean | undefined
	}) =>
		text === null
			? call(
					http,
					HttpClientRequest.post(`/api/code/sessions/${id}/interrupt`),
					Schema.Unknown,
				).pipe(Effect.as(null))
			: Effect.gen(function* () {
					const words = [text]
					const images: Array<File> = []
					for (const file of files) {
						if (local && selection in file && typeof file[selection] === "string") {
							words.push(file[selection])
						} else {
							images.push(file)
						}
					}
					const pictures = images.length === 0 ? [] : yield* picturesOf(images)
					// On the host, a picture goes in the message and is kept as a file of the session
					// too, which the conversation shows again
					const given = local
						? []
						: yield* Effect.forEach(files, (file) => give(http, id, null, file))
					const attached = given.flatMap((one) =>
						one === null || one.size === undefined
							? []
							: [{ name: one.name, path: one.path, size: one.size }],
					)
					const answered = yield* callAgain(
						http,
						HttpClientRequest.post(`/api/code/sessions/${id}/messages`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								text: words.filter(Boolean).join("\n\n"),
								...(pictures.length === 0 ? {} : { pictures }),
								...(attached.length === 0 ? {} : { attached }),
								...(how === undefined ? {} : { mode: how }),
								...(said === undefined ? {} : { said }),
							}),
						),
						Schema.Unknown,
						again && said !== undefined,
					)
					return Schema.is(Schema.Struct({ note: Schema.String }))(answered) ? answered.note : null
				})
