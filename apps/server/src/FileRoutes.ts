// This file keeps its own path matching, where the other route files use HttpRouter (SRV-7). A
// router adds each handler's requirements to the layer it is built from, and these handlers take
// the bucket's, the gate's and the fallback's as type parameters, which a router's requirement
// markers cannot carry; the route is also shared with KiraServer, and its bodies are streamed
// raw, which the issue leaves out.
import { beginsAsPdf, PDF, SHOWN_PICTURES } from "@kira/board/Files"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { SecureRandom } from "effect/crypto"
import { Answered } from "./Answered.ts"
import type { Decided, FileGate, GateUnanswered } from "./FileGate.ts"
import { answeringFault } from "./Recover.ts"

/**
 * A file's bytes, which are not the board's to hold:
 *
 *   PUT /api/files/:id?name=&kind=&digest=   the bytes, with their length; → the file
 *   GET /api/files/:id                       the bytes, to a member
 *   GET /api/files/:id/pdf                   the same bytes to show in a page of Kira's, if a PDF
 *
 * The workspace decides everything (FileGate.ts): whether the upload is allowed, under which
 * key the bytes are kept, and who may read them. The bucket has no public
 * address; a key is random, belongs to one file, and never leaves the server.
 * An upload is attached to an issue, a project or a message by a command on
 * the board; one nobody attaches within the hour is deleted.
 */

/** What the routes need of the bucket: to keep bytes under a key, and read them back. */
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
	/** the whole of it, or only its first bytes */
	readonly get: (
		key: string,
		part?: { readonly range: { readonly offset: number; readonly length: number } },
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, BodyE> } | null, E, R>
}
const FILE_ROUTE = /^\/api\/files\/([A-Za-z0-9_-]{1,64})(\/pdf)?$/u
/** How far into a file its kind is read. */
const FIRST = { range: { offset: 0, length: 5 } } as const
/** Kinds a browser may show in the page: pictures that cannot run script. Everything else downloads. */
const SHOWN = SHOWN_PICTURES
/** A name safe inside a header: what is left is letters, digits and a few marks. */
const headerName = (name: string) => encodeURIComponent(name).replaceAll("'", "%27")

/**
 * What a browser may keep of a file. A picture shown in a page is kept by its reader's browser, which
 * asks before each use whether they may still see it and is answered without the bytes. Any other
 * file is not kept at all: on a computer others use, a document would stay on its disk.
 */
const keeping = (shown: boolean, digest: string) =>
	shown
		? { etag: `"${digest}"`, "cache-control": "private, no-cache" }
		: { "cache-control": "private, no-store" }

/** Whether the browser says it holds these bytes: whichever of its tags, weakened on the way or not. */
const hasAlready = (headers: Headers.Headers, digest: string) =>
	Option.getOrElse(Headers.get(headers, "if-none-match"), () => "")
		.split(",")
		.some((tag) => tag.trim().replace(/^W\//u, "") === `"${digest}"`)

export const makeFileRoutes = <E, R, BodyE, RG, RO = never>(
	gate: FileGate<RG>,
	bucket: FileBucket<E, R, BodyE>,
	/** Answers instead when the workspace could not be asked, before any byte was read. */
	otherwise: (
		why: GateUnanswered,
	) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, RO> = Effect.die,
) => {
	/** The member calling, as the gate before this named them: whether they may is the workspace's to say. */
	const caller = Effect.flatMap(HttpServerRequest, (request) =>
		Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		),
	)
	/** What the workspace decided, or its refusal as the answer. */
	const allowed = <A>(asked: Effect.Effect<Decided<A>, GateUnanswered, RG>) =>
		Effect.flatMap(asked, (said) =>
			said.ok
				? Effect.succeed(said.value)
				: Effect.fail(new Answered({ status: said.status, message: said.message })),
		)

	/** Told once the bytes are sent: too late to ask anyone else, so no answer here is a fault. */
	const arrived = (id: string, whole: boolean) => Effect.orDie(gate.arrived(id, whole))

	const upload = (id: string) =>
		Effect.gen(function* () {
			const email = yield* caller
			const request = yield* HttpServerRequest
			const asked = new URL(request.url, "http://kira").searchParams
			const size = Number(
				Option.getOrElse(Headers.get(request.headers, "content-length"), () => ""),
			)
			const blob = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const { key } = yield* allowed(
				gate.writing(
					{
						id,
						name: asked.get("name") ?? "",
						kind: asked.get("kind") ?? "",
						size,
						digest: asked.get("digest") ?? "",
					},
					blob,
					email,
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
							yield* arrived(id, false)
							return yield* new Answered({
								status: 400,
								message: "The bytes didn't arrive whole, or aren't what was described.",
							})
						}),
					),
				)
			return HttpServerResponse.jsonUnsafe(
				{ ...(yield* arrived(id, true)), size: stored.size },
				{ status: 201 },
			)
		})

	/** A file this member may read, and how to read its bytes or only the first of them. */
	const readable = (id: string) =>
		Effect.gen(function* () {
			const { file, blob } = yield* allowed(gate.reading(id, yield* caller))
			const read = (part?: typeof FIRST) =>
				bucket.get(blob, part).pipe(
					Effect.mapError(
						() => new Answered({ status: 502, message: "The file's bytes couldn't be read." }),
					),
					Effect.filterOrFail(
						(object) => object !== null,
						() => new Answered({ status: 404, message: "The file's bytes are gone." }),
					),
				)
			return { file, read }
		})

	const download = (id: string) =>
		Effect.gen(function* () {
			const { file, read } = yield* readable(id)
			const shown = SHOWN.has(file.kind)
			const kept = keeping(shown, file.digest)
			const { headers } = yield* HttpServerRequest
			// asked only once this member was let in: a picture's bytes never change under its id
			if (shown && hasAlready(headers, file.digest)) {
				return HttpServerResponse.empty({ status: 304, headers: kept })
			}
			const object = yield* read()
			return HttpServerResponse.stream(object.body, {
				contentType: shown ? file.kind : "application/octet-stream",
				headers: {
					"content-length": String(file.size),
					// never run as a page of ours: no sniffing, no script, and a download unless a picture
					"x-content-type-options": "nosniff",
					"content-security-policy": "default-src 'none'; sandbox",
					"content-disposition": `${shown ? "inline" : "attachment"}; filename*=UTF-8''${headerName(file.name)}`,
					...kept,
				},
			})
		})

	/**
	 * A PDF for the browser's own viewer. It is one only if it was stored as one and its first bytes
	 * say the same; anything else is refused here and stays a download. The type sent is always a
	 * PDF's and never guessed at, so nothing at this address runs as a page. The download's sandbox
	 * stays on it too: a browser's viewer opens under it.
	 */
	const view = (id: string) =>
		Effect.gen(function* () {
			const { file, read } = yield* readable(id)
			const notOne = new Answered({ status: 415, message: "This file isn't a PDF." })
			if (file.kind !== PDF) {
				return yield* notOne
			}
			const first = yield* Effect.mapError(
				Stream.runCollect((yield* read(FIRST)).body),
				() => new Answered({ status: 502, message: "The file's bytes couldn't be read." }),
			)
			if (!beginsAsPdf(Uint8Array.from([...first].flatMap((part) => [...part])))) {
				return yield* notOne
			}
			return HttpServerResponse.stream((yield* read()).body, {
				contentType: PDF,
				headers: {
					"content-length": String(file.size),
					"x-content-type-options": "nosniff",
					// only a page of Kira's own may frame it (the Worker frames nothing that doesn't say)
					"content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'self'",
					"x-frame-options": "SAMEORIGIN",
					"content-disposition": `inline; filename*=UTF-8''${headerName(file.name)}`,
					"cache-control": "private, no-store",
				},
			})
		})

	return {
		/** Answers a file route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const [, id, pdf] = FILE_ROUTE.exec(path) ?? []
			const answer =
				id === undefined
					? undefined
					: method === "GET"
						? pdf === undefined
							? download(id)
							: view(id)
						: method === "PUT" && pdf === undefined
							? upload(id)
							: undefined
			return Option.map(Option.fromUndefinedOr(answer), (found) =>
				found.pipe(
					Effect.catchTags({
						Answered: (refused) =>
							Effect.succeed(
								HttpServerResponse.jsonUnsafe(
									{ error: refused.message },
									{ status: refused.status },
								),
							),
						GateUnanswered: otherwise,
					}),
					answeringFault("files: a request failed", "Files couldn't do that.", { method, path }),
				),
			)
		},
	}
}
