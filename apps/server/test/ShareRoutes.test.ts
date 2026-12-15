import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeShareRoutes } from "../src/ShareRoutes.ts"

// A link anyone with the address may open: a member turns it on and off, and what the address shows
// is the one record and nothing around it.

const ADA = "ada@example.com"
const Said = Schema.Struct({
	secret: Schema.optional(Schema.String),
	on: Schema.optional(Schema.Boolean),
})
const said = Schema.decodeUnknownSync(Schema.fromJsonString(Said))

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.docs.create(
		{ id: "doc_design", title: "Launch screens", kind: "design" },
		person(ADA, 2),
		"k1",
	)
	board.docs.create({ id: "doc_board", title: "Plan", kind: "whiteboard" }, person(ADA, 3), "k2")
	board.docs.create({ id: "doc_text", title: "Notes", kind: "doc" }, person(ADA, 4), "k3")
	// the bucket: a picture's bytes under its key
	const bytes = new Map<string, Uint8Array>([["blob-logo", new Uint8Array([137, 80, 78, 71])]])
	const routes = makeShareRoutes(board, {
		get: (key) =>
			Effect.succeed(
				bytes.has(key) ? { body: Stream.make(bytes.get(key) ?? new Uint8Array()) } : null,
			),
	})
	const call = (who: string | null, method: string, path: string) =>
		Option.match(routes(path, method), {
			onNone: () => Effect.succeed({ status: 0, said: "", headers: {} as Record<string, string> }),
			onSome: (answer) =>
				Effect.flatMap(
					Effect.provideService(
						answer,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}`, {
								method,
								headers: who === null ? {} : { [ACTOR_HEADER]: who },
							}),
						),
					),
					(response) =>
						Effect.promise(async () => {
							const web = HttpServerResponse.toWeb(response)
							return {
								status: web.status,
								said: await web.text(),
								headers: Object.fromEntries(web.headers.entries()),
							}
						}),
				),
		})
	return { board, call }
}

describe("a link to a design or a whiteboard", () => {
	it.effect("is turned on by a member, shown once, and opens the record with no sign-in", () =>
		Effect.gen(function* () {
			const { call } = setUp()
			assert.strictEqual(
				said((yield* call(ADA, "GET", "/api/docs/doc_design/share")).said).on,
				false,
			)
			const on = yield* call(ADA, "PUT", "/api/docs/doc_design/share")
			assert.strictEqual(on.status, 200)
			const secret = said(on.said).secret ?? ""
			assert.match(secret, /^[0-9a-f]{64}$/u)
			// the state afterwards says there is one, and never the secret
			const after = yield* call(ADA, "GET", "/api/docs/doc_design/share")
			assert.strictEqual(said(after.said).on, true)
			assert.notInclude(after.said, secret)
			// anyone: no sign-in at all
			const seen = yield* call(null, "GET", `/api/share/${secret}`)
			assert.strictEqual(seen.status, 200)
			const body = JSON.parse(seen.said)
			assert.deepStrictEqual([body.kind, body.title], ["design", "Launch screens"])
			// never cached, never found by a search
			assert.strictEqual(seen.headers["cache-control"], "no-store")
			assert.include(seen.headers["x-robots-tag"] ?? "", "noindex")
			assert.strictEqual(seen.headers["referrer-policy"], "no-referrer")
		}),
	)

	it.effect("shows a whiteboard's shapes, and nothing else of the workspace", () =>
		Effect.gen(function* () {
			const { call } = setUp()
			const secret = said((yield* call(ADA, "PUT", "/api/docs/doc_board/share")).said).secret ?? ""
			const seen = JSON.parse((yield* call(null, "GET", `/api/share/${secret}`)).said)
			assert.deepStrictEqual(Object.keys(seen).toSorted(), ["kind", "mark", "shapes", "title"])
			assert.strictEqual(seen.kind, "whiteboard")
		}),
	)

	it.effect("opens nothing once it is turned off, nor for a new link's old address", () =>
		Effect.gen(function* () {
			const { call } = setUp()
			const first = said((yield* call(ADA, "PUT", "/api/docs/doc_design/share")).said).secret ?? ""
			const second = said((yield* call(ADA, "PUT", "/api/docs/doc_design/share")).said).secret ?? ""
			assert.notStrictEqual(first, second)
			assert.strictEqual((yield* call(null, "GET", `/api/share/${first}`)).status, 404)
			assert.strictEqual((yield* call(null, "GET", `/api/share/${second}`)).status, 200)
			const off = yield* call(ADA, "DELETE", "/api/docs/doc_design/share")
			assert.strictEqual(said(off.said).on, false)
			assert.strictEqual((yield* call(null, "GET", `/api/share/${second}`)).status, 404)
		}),
	)

	it.effect(
		"is for a member to turn on, for a design or a whiteboard only, and a guess opens nothing",
		() =>
			Effect.gen(function* () {
				const { call } = setUp()
				assert.strictEqual((yield* call(null, "PUT", "/api/docs/doc_design/share")).status, 401)
				assert.strictEqual((yield* call(null, "DELETE", "/api/docs/doc_design/share")).status, 401)
				assert.strictEqual((yield* call(ADA, "PUT", "/api/docs/doc_text/share")).status, 404)
				assert.strictEqual((yield* call(null, "GET", `/api/share/${"0".repeat(64)}`)).status, 404)
				assert.strictEqual((yield* call(null, "GET", "/api/share/short")).status, 404)
				// the address is a read: nothing else is done through it
				assert.strictEqual((yield* call(null, "POST", `/api/share/${"0".repeat(64)}`)).status, 0)
			}),
	)

	it.effect(
		"serves a picture only to the link whose pages name it, at the link's own address",
		() =>
			Effect.gen(function* () {
				const { board, call } = setUp()
				const at = person(ADA, 20)
				board.files.begin(
					{ id: "logo", name: "logo.png", kind: "image/png", size: 4, digest: "a".repeat(64) },
					"blob-logo",
					at,
				)
				board.files.attach("logo", "doc", "doc_design", at, "a-logo")
				board.files.begin(
					{ id: "other", name: "other.png", kind: "image/png", size: 4, digest: "b".repeat(64) },
					"blob-other",
					at,
				)
				board.files.attach("other", "doc", "doc_text", at, "a-other")
				// the design shows the logo, and the page also names a file of another record
				const page = board.designs.html("doc_design")[0]?.id ?? ""
				board.designs.edit(
					"doc_design",
					0,
					[
						{
							_tag: "AddLayer",
							id: "o0",
							layer: "card",
							kind: "frame",
							home: { page },
							place: "a",
							styles: {},
						},
						{
							_tag: "AddLayer",
							id: "o1",
							layer: "pic",
							kind: "image",
							home: { parent: "card" },
							place: "a",
							content: "/api/files/logo",
							styles: {},
						},
						{
							_tag: "AddLayer",
							id: "o2",
							layer: "pic2",
							kind: "image",
							home: { parent: "card" },
							place: "b",
							content: "/api/files/other",
							styles: {},
						},
					],
					at,
					"e1",
				)
				const secret =
					said((yield* call(ADA, "PUT", "/api/docs/doc_design/share")).said).secret ?? ""
				// what the visitor reads names the logo at the link's address, never the workspace's
				const body = (yield* call(null, "GET", `/api/share/${secret}`)).said
				assert.include(body, `/share/${secret}/file/logo`)
				assert.notInclude(body, "/api/files/")
				const picture = yield* call(null, "GET", `/api/share/${secret}/file/logo`)
				assert.strictEqual(picture.status, 200)
				assert.strictEqual(picture.headers["content-type"], "image/png")
				assert.strictEqual(picture.headers["x-content-type-options"], "nosniff")
				assert.include(picture.headers["content-security-policy"] ?? "", "sandbox")
				// a file of another record, though the page names it, and one nobody named, are not served
				assert.strictEqual(
					(yield* call(null, "GET", `/api/share/${secret}/file/other`)).status,
					404,
				)
				assert.strictEqual(
					(yield* call(null, "GET", `/api/share/${secret}/file/nothing`)).status,
					404,
				)
				// and none without the link that shows it
				assert.strictEqual(
					(yield* call(null, "GET", `/api/share/${"0".repeat(64)}/file/logo`)).status,
					404,
				)
			}),
	)
})
