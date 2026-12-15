import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { DatabaseSync } from "node:sqlite"
import { makePageTitleRoutes } from "../src/PageTitleRoutes.ts"

// A member's page asks what another site's page is called. The server reads no address but one on
// the public web, wherever it is sent on to, and says nothing of why it could not.

const ADA = "ada@example.com"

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

const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })
const WEB = new Map(
	Object.entries({
		"https://maps.example.com/7": () => new Response("<title>Area 7</title>"),
		"https://maps.example.com/moved": to("/7"),
		"https://maps.example.com/inside": to("https://10.0.0.1/admin"),
		"https://maps.example.com/local": to("https://printer.local/"),
		"https://maps.example.com/plain": to("http://maps.example.com/7"),
		"https://maps.example.com/gone": () => new Response("<title>Not here</title>", { status: 404 }),
	}),
)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const read: Array<string> = []
	const sent: Array<string> = []
	const routes = makePageTitleRoutes(board)
	const ask = (body: unknown, who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* Option.getOrThrow(routes.route("/api/page-title", "POST"))
			const response = HttpServerResponse.toWeb(answer)
			const text = yield* Effect.promise(() => response.text())
			return { status: response.status, body: JSON.parse(text) as unknown }
		}).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request("http://kira/api/page-title", {
						method: "POST",
						body: JSON.stringify(body),
						headers: {
							"content-type": "application/json",
							cookie: "session=ada",
							...(who === null ? {} : { [ACTOR_HEADER]: who }),
						},
					}),
				),
			),
			Effect.provideService(FetchHttpClient.Fetch, (async (
				input: URL | string | Request,
				init?: RequestInit,
			) => {
				const asked = new Request(input, init)
				read.push(asked.url)
				sent.push(...asked.headers.keys())
				return WEB.get(asked.url)?.() ?? new Response("", { status: 404 })
			}) satisfies typeof fetch),
		)
	return { ask, read, routes, sent }
}

describe("a web page's title, read by the server", () => {
	it.effect("is given to a member, through a redirect too", () =>
		Effect.gen(function* () {
			const { ask, sent } = setUp()
			for (const path of ["7", "moved"]) {
				const { status, body } = yield* ask({ url: `https://maps.example.com/${path}` })
				assert.strictEqual(status, 200)
				assert.deepStrictEqual(body, { title: "Area 7" })
			}
			// nothing of the person's goes with it
			assert.notInclude(sent, "cookie")
			assert.notInclude(sent, ACTOR_HEADER)
		}),
	)

	it.effect("is never read from a private or local address, nor by a redirect to one", () =>
		Effect.gen(function* () {
			const { ask, read } = setUp()
			for (const url of [
				"http://maps.example.com/7",
				"https://localhost/",
				"https://127.0.0.1/",
				"https://2130706433/",
				"https://[::1]/",
				"https://169.254.169.254/latest",
				"https://router.lan/",
				"https://maps.example.com:8443/",
				"https://me:secret@maps.example.com/7",
				"file:///etc/passwd",
				"words",
			]) {
				assert.deepStrictEqual((yield* ask({ url })).body, { title: null }, url)
			}
			assert.deepStrictEqual(read, [])
			for (const path of ["inside", "local", "plain"]) {
				const { body } = yield* ask({ url: `https://maps.example.com/${path}` })
				assert.deepStrictEqual(body, { title: null }, path)
			}
			assert.deepStrictEqual(
				read,
				["inside", "local", "plain"].map((path) => `https://maps.example.com/${path}`),
			)
		}),
	)

	it.effect("is nothing to anyone but a member, and only by its own route", () =>
		Effect.gen(function* () {
			const { ask, read, routes } = setUp()
			const url = "https://maps.example.com/7"
			assert.strictEqual((yield* ask({ url }, null)).status, 401)
			assert.isAtLeast((yield* ask({ url }, "eve@example.com")).status, 400)
			assert.strictEqual((yield* ask({ address: url })).status, 400)
			assert.deepStrictEqual(read, [])
			assert.deepStrictEqual((yield* ask({ url: "https://maps.example.com/gone" })).body, {
				title: null,
			})
			assert.isTrue(Option.isNone(routes.route("/api/page-title", "GET")))
			assert.isTrue(Option.isNone(routes.route("/api/page-title/x", "POST")))
		}),
	)
})
