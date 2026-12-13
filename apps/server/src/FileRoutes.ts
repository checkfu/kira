import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import type * as Stream from "effect/Stream"
import { SecureRandom } from "effect/crypto"
import { Answered, askBoard } from "./Answered.ts"
import { answeringFault, recovering } from "./Recover.ts"

/**
 * A file's bytes, which are not the board's to hold:
 *
 *   PUT /api/files/:id?name=&kind=&digest=   the bytes, with their length; → the file
 *   GET /api/files/:id                       the bytes, to a member
 *
 * The board decides everything: whether the upload is allowed, under which
 * key the bytes are kept, and who may read them. The bucket has no public
 * address; a key is random, belongs to one file, and never leaves the server.
 * An upload is attached to an issue, a project or a message by a command on
 * the board; one nobody attaches within the hour is deleted.
 */

/** What the routes need of the bucket: to keep bytes under a key, read them back, and delete them. */
export interface FileBucket<E, R, BodyE> {
	readonly put: (
		key: string,
		bytes: HttpServerRequest["stream"],
		how: {
			readonly contentLength: number
			readonly sha256: string
			readonly httpMetadata: { readonly contentType: string }
		},
	) => Effect.Effect<{ readonly size: number }, E, R>
	readonly get: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, BodyE> } | null, E, R>
	readonly delete: (keys: Array<string>) => Effect.Effect<void, E, R>
}
const FILE_ROUTE = /^\/api\/files\/([A-Za-z0-9_-]{1,64})$/u
/** Kinds a browser may show in the page: pictures that cannot run script. Everything else downloads. */
const SHOWN = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"])
/** A name safe inside a header: what is left is letters, digits and a few marks. */
const headerName = (name: string) => encodeURIComponent(name).replaceAll("'", "%27")

export const makeFileRoutes = <E, R, BodyE>(board: Board, bucket: FileBucket<E, R, BodyE>) => {
	/** The member calling: the gate named them, and the board knows them. */
	const caller = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	/** Deletes the bytes nothing points at any more. Runs behind an upload and after a purge. */
	const sweep = Effect.gen(function* () {
		const gone = board.files.sweep(yield* Clock.currentTimeMillis)
		if (gone.length > 0) {
			yield* bucket.delete([...gone])
			// forgotten only now: a delete that failed leaves the keys for the next sweep
			board.files.swept(gone)
		}
	}).pipe(recovering("files: bytes nothing points at could not be deleted", undefined, "Warn"))

	const upload = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			const request = yield* HttpServerRequest
			const asked = new URL(request.url, "http://kira").searchParams
			const size = Number(
				Option.getOrElse(Headers.get(request.headers, "content-length"), () => ""),
			)
			const blob = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const key = yield* askBoard(() =>
				board.files.begin(
					{
						id,
						name: asked.get("name") ?? "",
						kind: asked.get("kind") ?? "",
						size,
						digest: asked.get("digest") ?? "",
					},
					`files/${blob}`,
					actor,
				),
			)
			// The bucket refuses bytes that don't hash to what was said, and stores no more
			// than the length said: nothing is kept unless it is what the board allowed.
			const stored = yield* bucket
				.put(key, request.stream, {
					contentLength: size,
					sha256: asked.get("digest") ?? "",
					httpMetadata: { contentType: asked.get("kind") ?? "application/octet-stream" },
				})
				.pipe(
					Effect.filterOrFail(
						(object) => object.size === size,
						() => "wrong size",
					),
					Effect.catch(() =>
						Effect.gen(function* () {
							board.files.abandon(id)
							yield* sweep
							return yield* new Answered({
								status: 400,
								message: "The bytes didn't arrive whole, or aren't what was described.",
							})
						}),
					),
				)
			yield* sweep
			return HttpServerResponse.jsonUnsafe(
				{ ...board.files.get(id), size: stored.size },
				{ status: 201 },
			)
		})

	const download = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			const { file, blob } = yield* askBoard(() => board.files.bytesOf(id, actor))
			const object = yield* Effect.mapError(
				bucket.get(blob),
				() => new Answered({ status: 502, message: "The file's bytes couldn't be read." }),
			)
			if (object === null) {
				return yield* new Answered({ status: 404, message: "The file's bytes are gone." })
			}
			const shown = SHOWN.has(file.kind)
			return HttpServerResponse.stream(object.body, {
				contentType: shown ? file.kind : "application/octet-stream",
				headers: {
					"content-length": String(file.size),
					// never run as a page of ours: no sniffing, no script, and a download unless a picture
					"x-content-type-options": "nosniff",
					"content-security-policy": "default-src 'none'; sandbox",
					"content-disposition": `${shown ? "inline" : "attachment"}; filename*=UTF-8''${headerName(file.name)}`,
					"cache-control": "private, no-store",
				},
			})
		})

	return {
		sweep,
		/** Answers a file route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const [, id] = FILE_ROUTE.exec(path) ?? []
			const answer =
				id === undefined
					? undefined
					: method === "PUT"
						? upload(id)
						: method === "GET"
							? download(id)
							: undefined
			return Option.map(Option.fromUndefinedOr(answer), (found) =>
				found.pipe(
					Effect.catchTag("Answered", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					answeringFault(`files: ${method} ${path} failed`, "Files couldn't do that."),
				),
			)
		},
	}
}
