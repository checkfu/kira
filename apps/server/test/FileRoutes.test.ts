import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { SecureRandom } from "effect/crypto"
import { createHash } from "node:crypto"
import { DatabaseSync } from "node:sqlite"
import { GateUnanswered, makeFileGate } from "../src/FileGate.ts"
import { makeFileRoutes } from "../src/FileRoutes.ts"

const ADA = "ada@example.com"
const EVE = "eve@example.com"

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

const bytesOf = (stream: HttpServerRequest.HttpServerRequest["stream"]) =>
	Effect.map(Stream.runCollect(stream), (chunks) => Buffer.concat([...chunks]))

/** A bucket in memory that, like the real one, refuses bytes that do not hash to what was said. */
const bucketOf = (held: Map<string, Buffer>) => ({
	put: (
		key: string,
		bytes: HttpServerRequest.HttpServerRequest["stream"],
		how: { readonly contentLength: number; readonly sha256: string },
	) =>
		Effect.flatMap(bytesOf(bytes), (all) =>
			createHash("sha256").update(all).digest("hex") === how.sha256
				? Effect.sync(() => {
						held.set(key, all)
						return { size: all.length }
					})
				: Effect.fail("wrong digest"),
		),
	get: (
		key: string,
		part?: { readonly range: { readonly offset: number; readonly length: number } },
	) =>
		Effect.sync(() => {
			const { offset, length } = part?.range ?? { offset: 0, length: Infinity }
			const all = held.get(key)?.subarray(offset, offset + length)
			return all === undefined ? null : { body: Stream.make(new Uint8Array(all)) }
		}),
	delete: (keys: Array<string>) =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		}),
})

/** How a test calls the routes: as a member or no one, with bytes or without. */
const askingOf = (files: {
	readonly route: (
		path: string,
		method: string,
	) => Option.Option<
		Effect.Effect<
			HttpServerResponse.HttpServerResponse,
			never,
			HttpServerRequest.HttpServerRequest | SecureRandom.SecureRandom
		>
	>
}) => {
	const ask = (
		method: string,
		path: string,
		as: string | undefined,
		body?: Buffer,
		held?: string,
	): Effect.Effect<HttpServerResponse.HttpServerResponse> =>
		Option.getOrThrow(files.route(new URL(path, "http://kira").pathname, method)).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method,
						headers: {
							...(as === undefined ? {} : { [ACTOR_HEADER]: as }),
							...(body === undefined ? {} : { "content-length": String(body.length) }),
							...(held === undefined ? {} : { "if-none-match": held }),
						},
						...(body === undefined ? {} : { body: new Uint8Array(body) }),
					}),
				),
			),
			Effect.provide(SecureRandom.layerWebCrypto),
		)
	const put = (id: string, name: string, kind: string, body: Buffer, as?: string, said = body) =>
		ask(
			"PUT",
			`/api/files/${id}?name=${encodeURIComponent(name)}&kind=${encodeURIComponent(kind)}&digest=${createHash("sha256").update(said).digest("hex")}`,
			as,
			body,
		)
	return { ask, put }
}

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const held = new Map<string, Buffer>()
	const bucket = bucketOf(held)
	const gate = makeFileGate(board, bucket.delete)
	const files = makeFileRoutes(gate, bucket)
	return { board, held, gate, bucket, files, ...askingOf(files) }
}

const PNG = Buffer.from("not really a picture")

describe("a file's bytes", () => {
	it.effect("are kept for a member under a key of the server's own, and read back the same", () =>
		Effect.gen(function* () {
			const { held, ask, put } = setUp()
			assert.strictEqual((yield* put("file_1", "shot.png", "image/png", PNG, ADA)).status, 201)
			assert.deepStrictEqual([...held.values()], [PNG])
			assert.isFalse([...held.keys()].some((key) => key.includes("file_1")))

			const read = yield* ask("GET", "/api/files/file_1", ADA)
			assert.strictEqual(read.status, 200)
			assert.strictEqual(read.headers["content-disposition"], "inline; filename*=UTF-8''shot.png")
			assert.strictEqual(read.headers["x-content-type-options"], "nosniff")
			assert.strictEqual(read.headers["content-security-policy"], "default-src 'none'; sandbox")
			assert.strictEqual(read.headers["cache-control"], "private, no-cache")
		}),
	)

	it.effect(
		"are not sent again for a picture the reader's browser holds, if they may still see it",
		() =>
			Effect.gen(function* () {
				const { ask, put } = setUp()
				yield* put("file_1", "shot.png", "image/png", PNG, ADA)
				const first = yield* ask("GET", "/api/files/file_1", ADA)
				const tag = first.headers["etag"] ?? ""
				assert.match(tag, /^"[0-9a-f]{64}"$/u)
				const again = (held: string, as = ADA) =>
					Effect.map(
						ask("GET", "/api/files/file_1", as, undefined, held),
						(answer) => answer.status,
					)
				const kept = yield* ask("GET", "/api/files/file_1", ADA, undefined, tag)
				assert.deepStrictEqual(
					[kept.status, kept.headers["etag"], kept.headers["cache-control"], kept.body._tag],
					[304, tag, "private, no-cache", "Empty"],
				)
				assert.strictEqual(yield* again(`"other", W/${tag}`), 304)
				assert.strictEqual(yield* again('"other"'), 200)
				// who may see it is asked each time: a stranger who knows the tag learns nothing
				assert.notInclude([200, 304], yield* again(tag, EVE))
				// anything else is never kept, so its tag is not given
				yield* put("file_2", "plan.txt", "text/plain", PNG, ADA)
				const plan = yield* ask("GET", "/api/files/file_2", ADA, undefined, tag)
				assert.deepStrictEqual(
					[plan.status, plan.headers["etag"], plan.headers["cache-control"]],
					[200, undefined, "private, no-store"],
				)
			}),
	)

	it.effect(
		"nothing points at are deleted the next time, when the bucket could not delete them",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				// an upload nobody attached, from long before now
				board.files.begin(
					{ id: "late", name: "late.png", kind: "image/png", size: 1, digest: "0".repeat(64) },
					"blob-late",
					person(ADA, 2),
				)
				const held = new Map([["blob-late", Buffer.from("x")]])
				let down = true
				const bucket = bucketOf(held)
				const files = makeFileGate(board, (keys) =>
					down ? Effect.fail("the bucket is down") : bucket.delete(keys),
				)
				yield* TestClock.adjust("2 hours")
				yield* files.sweep
				// the bytes are still there, and so is the word that they are to go
				assert.isTrue(held.has("blob-late"))
				down = false
				yield* files.sweep
				assert.isFalse(held.has("blob-late"))
				// deleted: the key is not handed over again
				assert.deepStrictEqual(board.files.sweep(3 * 3_600_000), [])
			}),
	)

	it.effect("that could run as a page are only ever downloaded", () =>
		Effect.gen(function* () {
			const { ask, put } = setUp()
			const page = Buffer.from("<script>alert(1)</script>")
			assert.strictEqual((yield* put("file_2", "a'b.html", "text/html", page, ADA)).status, 201)
			const read = yield* ask("GET", "/api/files/file_2", ADA)
			assert.strictEqual(
				read.headers["content-disposition"],
				"attachment; filename*=UTF-8''a%27b.html",
			)
			assert.strictEqual(read.headers["content-type"], "application/octet-stream")
		}),
	)

	it.effect("of a PDF are shown in a page of kira's own, beside the download as it was", () =>
		Effect.gen(function* () {
			const { ask, put } = setUp()
			const pdf = Buffer.from("%PDF-1.7\n…the rest")
			yield* put("file_6", "Q3 report.pdf", "application/pdf", pdf, ADA)
			const view = yield* ask("GET", "/api/files/file_6/pdf", ADA)
			assert.strictEqual(view.status, 200)
			const { date: _, ...headers } = view.headers
			assert.deepInclude(headers, {
				"content-type": "application/pdf",
				"x-content-type-options": "nosniff",
				"content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'self'",
				"x-frame-options": "SAMEORIGIN",
				"content-disposition": "inline; filename*=UTF-8''Q3%20report.pdf",
				"cache-control": "private, no-store",
			})
			const whole = yield* Effect.promise(() => HttpServerResponse.toWeb(view).text())
			assert.strictEqual(whole, pdf.toString())

			const download = yield* ask("GET", "/api/files/file_6", ADA)
			assert.strictEqual(download.headers["content-type"], "application/octet-stream")
			assert.match(download.headers["content-disposition"] ?? "", /^attachment/u)
			assert.strictEqual(download.headers["content-security-policy"], "default-src 'none'; sandbox")

			assert.strictEqual((yield* ask("GET", "/api/files/file_6/pdf", undefined)).status, 401)
			assert.notStrictEqual((yield* ask("GET", "/api/files/file_6/pdf", EVE)).status, 200)
		}),
	)

	it.effect.each([
		// renamed to .pdf, a browser calls it a PDF too: its bytes say what it is
		["a web page", "application/pdf", "<!doctype html><script>alert(1)</script>"],
		["a drawing", "application/pdf", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
		["a page with a PDF's mark further in", "application/pdf", "<script>1</script>%PDF-1.7"],
		["a page with a space before the mark", "application/pdf", " %PDF-1.7<script>1</script>"],
		["fewer bytes than the mark", "application/pdf", "%PD"],
		// and one stored as something else is not served as a PDF, whatever it begins with
		["a page that begins as a PDF", "text/html", "%PDF-<script>alert(1)</script>"],
		["a drawing that begins as a PDF", "image/svg+xml", "%PDF-<svg/>"],
		["a picture", "image/png", "not really a picture"],
	] as const)("of %s named .pdf are refused where PDFs are shown", ([, kind, bytes]) =>
		Effect.gen(function* () {
			const { ask, put } = setUp()
			const stored = yield* put("file_7", "report.pdf", kind, Buffer.from(bytes), ADA)
			assert.strictEqual(stored.status, 201)
			const view = yield* ask("GET", "/api/files/file_7/pdf", ADA)
			assert.strictEqual(view.status, 415)
			assert.match(view.headers["content-type"] ?? "", /^application\/json/u)
			// and it is still there to download
			assert.strictEqual((yield* ask("GET", "/api/files/file_7", ADA)).status, 200)
		}),
	)

	it.effect("are refused to someone signed out and to someone who is not a member", () =>
		Effect.gen(function* () {
			const { held, ask, put } = setUp()
			assert.strictEqual((yield* put("file_3", "shot.png", "image/png", PNG)).status, 401)
			assert.notStrictEqual((yield* put("file_3", "shot.png", "image/png", PNG, EVE)).status, 201)
			assert.strictEqual(held.size, 0)

			assert.strictEqual((yield* put("file_4", "shot.png", "image/png", PNG, ADA)).status, 201)
			assert.strictEqual((yield* ask("GET", "/api/files/file_4", undefined)).status, 401)
			assert.notStrictEqual((yield* ask("GET", "/api/files/file_4", EVE)).status, 200)
		}),
	)

	it.effect("that are not what was described are not kept, and the file is forgotten", () =>
		Effect.gen(function* () {
			const { board, held, ask, put } = setUp()
			const other = Buffer.from("something else")
			assert.strictEqual(
				(yield* put("file_5", "shot.png", "image/png", PNG, ADA, other)).status,
				400,
			)
			assert.strictEqual(held.size, 0)
			assert.isUndefined(board.files.get("file_5"))
			assert.strictEqual((yield* ask("GET", "/api/files/file_5", ADA)).status, 404)
		}),
	)

	it.effect("are carried past the workspace, which is asked who may and is never handed them", () =>
		Effect.gen(function* () {
			const { gate, bucket } = setUp()
			// all that crosses to the workspace and back, as a call to another object carries it
			const crossed: Array<unknown> = []
			const over =
				<Args extends ReadonlyArray<unknown>, A>(ask: (...args: Args) => Effect.Effect<A>) =>
				(...args: Args) =>
					Effect.map(ask(...structuredClone(args)), (said) => {
						crossed.push(args, said)
						return structuredClone(said)
					})
			const { put, ask } = askingOf(
				makeFileRoutes(
					{
						reading: over(gate.reading),
						writing: over(gate.writing),
						arrived: over(gate.arrived),
					},
					bucket,
				),
			)
			assert.strictEqual((yield* put("file_1", "shot.png", "image/png", PNG, ADA)).status, 201)
			const read = yield* ask("GET", "/api/files/file_1", ADA)
			const said = yield* Effect.promise(() => HttpServerResponse.toWeb(read).text())
			assert.strictEqual(said, PNG.toString())
			assert.strictEqual(crossed.length, 6, "asked before, told after, and asked to read")
			assert.notInclude(JSON.stringify(crossed), PNG.toString())
			assert.strictEqual((yield* ask("GET", "/api/files/file_1", EVE)).status, 403)
		}),
	)

	it.effect(
		"are left to a workspace from before it could be asked, with the request untouched",
		() =>
			Effect.gen(function* () {
				const { bucket } = setUp()
				const unanswered = () => Effect.fail(new GateUnanswered({ cause: "no such method" }))
				const { put, ask } = askingOf(
					makeFileRoutes(
						{ reading: unanswered, writing: unanswered, arrived: unanswered },
						bucket,
						() =>
							Effect.gen(function* () {
								const request = yield* HttpServerRequest.HttpServerRequest
								const bytes = yield* Effect.orDie(bytesOf(request.stream))
								return HttpServerResponse.text(`it has ${bytes.length}`, { status: 201 })
							}),
					),
				)
				const kept = yield* put("file_1", "shot.png", "image/png", PNG, ADA)
				const said = yield* Effect.promise(() => HttpServerResponse.toWeb(kept).text())
				assert.strictEqual(said, `it has ${PNG.length}`)
				assert.strictEqual((yield* ask("GET", "/api/files/file_1", ADA)).status, 201)
			}),
	)

	it("answers only its own paths and methods", () => {
		const { files } = setUp()
		assert.isTrue(Option.isNone(files.route("/api/files", "GET")))
		assert.isTrue(Option.isNone(files.route("/api/files/a/b", "GET")))
		assert.isTrue(Option.isNone(files.route("/api/files/file_1", "DELETE")))
		assert.isTrue(Option.isNone(files.route("/api/files/file_1/pdf", "PUT")))
	})
})
