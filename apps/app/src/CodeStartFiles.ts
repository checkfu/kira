import { SecureRandom } from "effect/crypto"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { HtmlFiles } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { withAttached } from "./bots/Chat.ts"
import { call } from "./CodeRun.ts"

// Files given to a session with its first words: each sent ahead of it, for the id the page chose, so
// the first message can say where they are. A file that cannot go is named with why, and the first
// words go without it: the agent is told only of the files it has.

/** The biggest file a session takes: the server checks it again. */
const FILE_BYTES_MOST = 20 * 1024 * 1024

/** A file that did not go, and why in the server's words. */
export const NotGiven = Schema.Struct({ name: Schema.String, why: Schema.String })
export type NotGiven = typeof NotGiven.Type

/** Gives one file to a session that has not begun: where its agent finds it. */
const give = (http: HttpClient.HttpClient, session: string, file: globalThis.File) =>
	file.size > FILE_BYTES_MOST
		? Effect.fail(`${file.name} is too big: a session takes files up to 20 MB.`)
		: Effect.flatMap(
				HtmlFiles.readAsBytes(file).pipe(
					Effect.mapError(() => `${file.name} couldn't be read. Pick it again.`),
				),
				(bytes) =>
					call(
						http,
						HttpClientRequest.post(`/api/code/sessions/${session}/uploads`).pipe(
							HttpClientRequest.setHeader("x-file-name", encodeURIComponent(file.name)),
							HttpClientRequest.bodyUint8Array(
								bytes,
								file.type === "" ? "application/octet-stream" : file.type,
							),
						),
						Schema.Struct({ path: Schema.String }),
					).pipe(Effect.map(({ path }) => path)),
			)

/**
 * Gives files to a session about to begin: its id made here, each file sent ahead of it. Answers
 * with the id to start it with, its first words (with where each file that went is) and each file
 * that did not. Pictures go as files too: a first message to the host is words alone.
 */
export class HoldForNewSession extends AppCommand.Service<HoldForNewSession>()(
	"kira/HoldForNewSession",
	{
		args: { text: Schema.String, files: Schema.Array(Schema.instanceOf(globalThis.File)) },
		success: Schema.Struct({
			id: Schema.String,
			text: Schema.String,
			failed: Schema.Array(NotGiven),
		}),
		error: Schema.String,
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.all([
				Effect.service(HttpClient.HttpClient),
				Effect.service(SecureRandom.SecureRandom),
			]),
			([http, random]) =>
				({ text, files }) =>
					Effect.gen(function* () {
						const id = `code_${(yield* random.uuidV4()).replaceAll("-", "")}`
						const paths: Array<string> = []
						const failed: Array<NotGiven> = []
						for (const file of files) {
							const given = yield* Effect.result(give(http, id, file))
							if (given._tag === "Success") {
								paths.push(given.success)
							} else {
								failed.push({ name: file.name, why: given.failure })
							}
						}
						return { id, text: withAttached(text.trim(), paths), failed }
					}),
		),
	)
}
