import type * as Cloudflare from "@alchemy.run/cloudflare"
import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { isRefused } from "@kira/board/Refused"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { SecureRandom } from "effect/crypto"

/**
 * A file's bytes, which are not the board's to hold:
 *
 *   PUT /api/files/:id?name=&kind=&digest=   the bytes, with their length; → the file
 *   GET /api/files/:id                       the bytes, to a member
 *
 * The board decides everything: whether the upload is allowed, under which
 * key the bytes are kept, and who may read them. The bucket has no public
 * address; a key is random, belongs to one file, and never leaves the server.
 * An upload is attached to a task, a project or a message by a command on
 * the board; one nobody attaches within the hour is deleted.
 */

class Refused extends Data.TaggedError("Refused")<{
	readonly status: number
	readonly message: string
}> {}

type Bucket = Cloudflare.R2.ReadWriteBucketClient
const FILE_ROUTE = /^\/api\/files\/([A-Za-z0-9_-]{1,64})$/u
/** Kinds a browser may show in the page: pictures that cannot run script. Everything else downloads. */
const SHOWN = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"])
const STATUS = new Map([
	["NotFound", 404],
	["NotAMember", 403],
	["SignedOut", 401],
	["IdTaken", 409],
])

/** A name safe inside a header: what is left is letters, digits and a few marks. */
const headerName = (name: string) => encodeURIComponent(name).replaceAll("'", "%27")

const asking = <A>(work: () => A) =>
	Effect.try({
		try: work,
		catch: (error) =>
			isRefused(error)
				? new Refused({ status: STATUS.get(error.tag) ?? 400, message: error.message })
				: new Refused({ status: 500, message: "Files couldn't do that." }),
	})

export const makeFileRoutes = (board: Board, bucket: Bucket) => {
	/** The member calling: the gate named them, and the board knows them. */
	const caller = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Refused({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* asking(() => board.agents.admit(email, null, "screen", at))
	})

	/** Deletes the bytes nothing points at any more. Runs behind an upload and after a purge. */
	const sweep = Effect.gen(function* () {
		const gone = board.files.sweep(yield* Clock.currentTimeMillis)
		if (gone.length > 0) {
			yield* bucket.delete([...gone])
		}
	}).pipe(Effect.ignore)

	const upload = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* caller
			const request = yield* HttpServerRequest
			const asked = new URL(request.url, "http://kira").searchParams
			const size = Number(
				Option.getOrElse(Headers.get(request.headers, "content-length"), () => ""),
			)
			const blob = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const key = yield* asking(() =>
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
							return yield* new Refused({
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
			const { file, blob } = yield* asking(() => board.files.bytesOf(id, actor))
			const object = yield* Effect.mapError(
				bucket.get(blob),
				() => new Refused({ status: 502, message: "The file's bytes couldn't be read." }),
			)
			if (object === null) {
				return yield* new Refused({ status: 404, message: "The file's bytes are gone." })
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
					"cache-control": "private, max-age=3600",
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
					Effect.catchTag("Refused", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					Effect.catchCause(() =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: "Files couldn't do that." }, { status: 500 }),
						),
					),
				),
			)
		},
	}
}
