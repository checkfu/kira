import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClientRequest } from "effect/http"
import type { HttpClient } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { call, callAgain } from "../CodeRun.ts"
import { sentAs, wordsFor } from "../SentFiles.ts"
import type { GivenFile } from "../SentFiles.ts"
import { picturesOf } from "./Pictures.ts"

// What a person sends to a chat's bot: each file given to the chat, and the words with the pictures.

/** The biggest file a chat takes: the server checks it again. */
const FILE_BYTES_MOST = 20 * 1024 * 1024

/** Gives one file to a chat, begun or not: where its bot finds it. */
export const give = (http: HttpClient.HttpClient, chat: string, file: globalThis.File) =>
	Effect.flatMap(
		HtmlFiles.readAsBytes(file).pipe(
			Effect.mapError(() => `${file.name} couldn't be read. Pick it again.`),
		),
		(bytes) =>
			call(
				http,
				HttpClientRequest.post(`/api/bots/chats/${chat}/files`).pipe(
					HttpClientRequest.setHeader("x-file-name", encodeURIComponent(file.name)),
					HttpClientRequest.bodyUint8Array(
						bytes,
						file.type === "" ? "application/octet-stream" : file.type,
					),
				),
				Schema.Struct({ path: Schema.String, size: Schema.optional(Schema.Int) }),
			).pipe(Effect.map(({ path, size }): GivenFile => ({ name: file.name, path, size }))),
	)

/** The first of these too big for a chat, said as the server would. */
export const tooBig = (files: ReadonlyArray<globalThis.File>) => {
	const big = files.find((file) => file.size > FILE_BYTES_MOST)
	return big === undefined ? undefined : `${big.name} is too big: a chat takes files up to 20 MB.`
}

/** A name for a message no composer named: words said in a call, or an answer put again. */
const newName = Effect.provide(
	Effect.flatMap(SecureRandom.SecureRandom, (random) => random.uuidV4()),
	SecureRandom.layerWebCrypto,
)

/** What a message to a bot is sent as: its words, each file given to the chat first, pictures too. */
export const sendToBot =
	(http: HttpClient.HttpClient) =>
	({
		id,
		text,
		files = [],
		interrupt = false,
		how,
		said,
	}: {
		readonly id: string
		readonly text: string | null
		readonly files?: ReadonlyArray<globalThis.File> | undefined
		readonly interrupt?: boolean | undefined
		readonly how?: "steer" | "queue" | "spoken" | undefined
		readonly said?: string | undefined
	}) =>
		text === null
			? call(http, HttpClientRequest.post(`/api/bots/chats/${id}/interrupt`), Schema.Unknown).pipe(
					Effect.asVoid,
				)
			: Effect.gen(function* () {
					if (interrupt) {
						yield* call(
							http,
							HttpClientRequest.post(`/api/bots/chats/${id}/interrupt`),
							Schema.Unknown,
						)
					}
					const others = files.filter((file) => !file.type.startsWith("image/"))
					const big = tooBig(files)
					if (big !== undefined) {
						return yield* Effect.fail(big)
					}
					const pictures = yield* picturesOf(files.filter((file) => file.type.startsWith("image/")))
					// a picture goes in the message for the bot to see, and is kept as a file too, so
					// the conversation can show it again
					const given = yield* Effect.forEach(files, (file) => give(http, id, file))
					const { text: words, attached } = sentAs(wordsFor(text, others.length), given)
					// a yes or a no may have answered an ask: again, with nothing asked, it is a message
					const isAnswer = /^(yes|no)[.!]*$/iu.test(words.trim())
					// one that stopped the run first has no name: sent again, it would be no new message
					const name = said ?? (interrupt ? undefined : yield* newName)
					yield* callAgain(
						http,
						HttpClientRequest.post(`/api/bots/chats/${id}/messages`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								text: words,
								pictures,
								...(attached.length === 0 ? {} : { attached }),
								...(how === undefined ? {} : { mode: how }),
								...(name === undefined ? {} : { said: name }),
							}),
						),
						Schema.Unknown,
						name !== undefined && !isAnswer,
					)
				})
