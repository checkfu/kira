import { SHOWN_PICTURES } from "@kira/board/Files"
import { Id } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientResponse } from "effect/http"
import { UiRpc, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient } from "./Client.ts"
import { bytesOf, FilesOf, GivenFile, makeUpload, uploadRefused } from "./Messages.ts"
import { failureText } from "./Selectors.ts"

// Pictures brought to a design, from this computer or from another site, kept with it: a canvas
// shows only files attached to its own design.

/** How a picture went, by the address it was read from; "" for one the browser gave itself. */
export const Brought = UiSchema.TaggedEnum({
	/** kept, under this file's id; `size` is its own, in pixels, where the browser could read it */
	Stored: {
		uri: Schema.String,
		name: Schema.String,
		file: Schema.String,
		size: Schema.NullOr(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
	},
	/** a drawing: its markup, which a layer holds itself. A stored one would not be shown */
	Drawing: { uri: Schema.String, name: Schema.String, svg: Schema.String },
	/** not kept, and why, in words for the person */
	Missed: { uri: Schema.String, reason: Schema.String },
})
export type Brought = typeof Brought.Type

/** How long another site has to send a picture. */
const WAITS = "20 seconds"

/** A picture's own size, or null where the browser cannot read it. */
const sizeOf = (bytes: ArrayBuffer, type: string) =>
	Effect.tryPromise({
		try: () => createImageBitmap(new Blob([bytes], { type })),
		catch: () => "unreadable" as const,
	}).pipe(
		Effect.map((picture) => {
			const { width, height } = picture
			picture.close()
			return { width, height }
		}),
		Effect.orElseSucceed(() => null),
	)

/**
 * Reads each picture from where it is and keeps it with the design. Never fails: one that could
 * not be read or kept is said so, in its place, and the rest are kept.
 */
export class BringPictures extends AppCommand.Service<BringPictures>()("kira/BringPictures", {
	args: { id: Id, pictures: Schema.Array(GivenFile) },
	success: Schema.Array(Brought),
	error: Schema.Never,
	invalidates: ({ id }) => [FilesOf.entry({ homeType: "doc", home: id })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const random = yield* SecureRandom.SecureRandom
			const client = yield* KiraClient
			const http = yield* HttpClient.HttpClient
			const upload = yield* makeUpload
			/** Its bytes and what kind they are: from the browser's own file, or from where it is. */
			const readFrom = (picture: GivenFile) => {
				const { name, type } = picture
				return "uri" in picture
					? http.get(picture.uri).pipe(
							Effect.flatMap(HttpClientResponse.filterStatusOk),
							Effect.flatMap((got) =>
								Effect.map(got.arrayBuffer, (bytes) => ({
									bytes,
									type:
										type === ""
											? (got.headers["content-type"] ?? "")
													.replace(/;.*$/u, "")
													.trim()
													.toLowerCase()
											: type,
								})),
							),
							// a header of ours makes another site's server refuse a read it would have allowed
							Effect.provideService(HttpClient.TracerPropagationEnabled, false),
							Effect.timeout(WAITS),
							Effect.mapError(() => uploadRefused(`${name} couldn't be read.`)),
						)
					: Effect.map(bytesOf(picture), (bytes) => ({ bytes, type }))
			}
			const bring = (id: string, picture: GivenFile) => {
				const { name } = picture
				const uri = "uri" in picture ? picture.uri : ""
				return Effect.gen(function* () {
					const answer = yield* readFrom(picture)
					if (answer.type === "image/svg+xml") {
						return Brought.Drawing({ uri, name, svg: new TextDecoder().decode(answer.bytes) })
					}
					if (!SHOWN_PICTURES.has(answer.type)) {
						return yield* uploadRefused(`${name} isn't a kind of picture a design can show.`)
					}
					const size = yield* sizeOf(answer.bytes, answer.type)
					const file = yield* upload(name, answer.type, answer.bytes)
					const key = yield* random.uuidV4()
					yield* UiRpc.wrap(client.FileAttach({ id: file, homeType: "doc", home: id, key }))
					return Brought.Stored({ uri, name, file, size })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(Brought.Missed({ uri, reason: failureText(error) })),
					),
				)
			}
			return ({ id, pictures }) =>
				Effect.forEach(pictures, (picture) => bring(id, picture), { concurrency: 4 })
		}),
	)
}
