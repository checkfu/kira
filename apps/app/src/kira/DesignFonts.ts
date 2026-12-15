import { FontRead, readFont } from "@kira/board/FontFile"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Command, UiRpc, UiSchema } from "effect/ui"
import { KiraClient } from "./Client.ts"
import { FilesOf, HeldFile, makeUpload, uploadRefused } from "./Messages.ts"
import { failureText } from "./Selectors.ts"

// Fonts brought to a design and kept with it, so everyone who opens it has them, and so has what
// is saved from it.

/** How a font file went. */
export const BroughtFont = UiSchema.TaggedEnum({
	/** kept, under this file's id; `read` is what the file says of itself, where it could be read */
	Stored: { name: Schema.String, file: Schema.String, read: Schema.NullOr(FontRead) },
	/** not kept, and why, in words for the person */
	Missed: { name: Schema.String, reason: Schema.String },
})
export type BroughtFont = typeof BroughtFont.Type

/**
 * Reads each font file, says what it is, and keeps it with the design. Never fails: one that
 * could not be read or kept is said so, in its place, and the rest are kept.
 */
export class BringFonts extends Command.Service<BringFonts>()("kira/BringFonts", {
	args: { id: Id, files: Schema.Array(HeldFile) },
	success: Schema.Array(BroughtFont),
	error: Schema.Never,
	invalidates: ({ id }) => [FilesOf.entry({ homeType: "doc", home: id })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			const bring = (id: string, { name, type, uri }: HeldFile) =>
				Effect.gen(function* () {
					const bytes = yield* http.get(uri).pipe(
						Effect.flatMap(HttpClientResponse.filterStatusOk),
						Effect.flatMap((got) => got.arrayBuffer),
						Effect.mapError(() => uploadRefused("It couldn't be read.")),
					)
					const read = yield* readFont(new Uint8Array(bytes))
					const file = yield* upload(name, type, bytes)
					const key = yield* random.uuidV4()
					yield* UiRpc.wrap(client.FileAttach({ id: file, homeType: "doc", home: id, key }))
					return BroughtFont.Stored({ name, file, read: read ?? null })
				}).pipe(
					Effect.catch((failure) =>
						Effect.succeed(BroughtFont.Missed({ name, reason: failureText(failure) })),
					),
				)
			return ({ id, files }) => Effect.forEach(files, (file) => bring(id, file), { concurrency: 4 })
		}),
	)
}
