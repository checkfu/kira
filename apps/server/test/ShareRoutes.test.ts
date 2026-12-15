import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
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
	const routes = makeShareRoutes(board)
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
})
