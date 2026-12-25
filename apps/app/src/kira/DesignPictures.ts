import { FileHome, SHOWN_PICTURES } from "@kira/board/Files"
import { Id } from "@kira/board/Values"
import { WEB_PICTURE_PATH } from "@kira/board/WebPage"
import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { UiRpc, UiSchema } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { KiraClient } from "./Client.ts"
import { bytesOf, FilesOf, GivenFile, makeUpload, uploadRefused } from "./Messages.ts"
import { failureText } from "./Selectors.ts"

// Pictures brought to a design, from this computer or from another site, kept with it: a canvas
// shows only files attached to its own design. A doc and a description bring theirs the same way.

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

/** A picture's bytes from where it is, and its kind: the one known, else what the answer says. */
const got = (
	http: HttpClient.HttpClient,
	request: HttpClientRequest.HttpClientRequest,
	known: string,
) =>
	http.execute(request).pipe(
		Effect.flatMap(HttpClientResponse.filterStatusOk),
		Effect.flatMap((answer) =>
			Effect.map(answer.arrayBuffer, (bytes) => ({
				bytes,
				type:
					known === ""
						? (answer.headers["content-type"] ?? "").replace(/;.*$/u, "").trim().toLowerCase()
						: known,
			})),
		),
		// a header of ours makes another site's server refuse a read it would have allowed
		Effect.provideService(HttpClient.TracerPropagationEnabled, false),
		Effect.timeout(WAITS),
	)

/**
 * Reads each picture from where it is and keeps it with the design, or the record `homeType` says. Never fails: one that could
 * not be read or kept is said so, in its place, and the rest are kept.
 */
export class BringPictures extends AppCommand.Service<BringPictures>()("kira/BringPictures", {
	args: {
		id: Id,
		/** a design's and a doc's files hang on a doc, which it is when left out */
		homeType: Schema.optional(FileHome),
		pictures: Schema.Array(GivenFile),
	},
	success: Schema.Array(Brought),
	error: Schema.Never,
	invalidates: ({ id, homeType = "doc" }) => [FilesOf.entry({ homeType, home: id })],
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
				if (!("uri" in picture)) {
					return Effect.map(bytesOf(picture), (bytes) => ({ bytes, type }))
				}
				const { uri } = picture
				const here = got(http, HttpClientRequest.get(uri), type)
				// most sites let no other site's page read their pictures: the server asks for those
				const read = uri.startsWith("https://")
					? here.pipe(
							Effect.catch(() =>
								got(
									http,
									HttpClientRequest.post(WEB_PICTURE_PATH).pipe(
										HttpClientRequest.bodyJsonUnsafe({ url: uri }),
									),
									"",
								),
							),
						)
					: here
				return Effect.mapError(read, () => uploadRefused(`${name} couldn't be read.`))
			}
			const bring = (homeType: FileHome, id: string, picture: GivenFile) => {
				const { name } = picture
				const uri = "uri" in picture ? picture.uri : ""
				return Effect.gen(function* () {
					const answer = yield* readFrom(picture)
					if (answer.type === "image/svg+xml") {
						return Brought.Drawing({ uri, name, svg: new TextDecoder().decode(answer.bytes) })
					}
					if (!SHOWN_PICTURES.has(answer.type)) {
						return yield* uploadRefused(`${name} isn't a kind of picture kira can show.`)
					}
					const size = yield* sizeOf(answer.bytes, answer.type)
					const file = yield* upload(name, answer.type, answer.bytes)
					const key = yield* random.uuidV4()
					yield* UiRpc.wrap(client.FileAttach({ id: file, homeType, home: id, key }))
					return Brought.Stored({ uri, name, file, size })
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(Brought.Missed({ uri, reason: failureText(error) })),
					),
				)
			}
			return ({ id, homeType = "doc", pictures }) =>
				Effect.forEach(pictures, (picture) => bring(homeType, id, picture), { concurrency: 4 })
		}),
	)
}
