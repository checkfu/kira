import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { DatabaseSync } from "node:sqlite"
import { makePageTitleRoutes } from "../src/PageTitleRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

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

const html =
	(head: string, headers: Record<string, string> = {}) =>
	() =>
		new Response(head, { headers: { "content-type": "text/html; charset=utf-8", ...headers } })
const REFUSES = { "x-frame-options": "SAMEORIGIN" }
const ASKS = (href: string) =>
	`<title>T</title><link rel="alternate" type="application/json+oembed" href="${href}">`
const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })
const WEB = new Map(
	Object.entries({
		"https://maps.example.com/7": html("<title>Area 7</title>"),
		"https://maps.example.com/moved": to("/7"),
		"https://maps.example.com/inside": to("https://10.0.0.1/admin"),
		"https://maps.example.com/local": to("https://printer.local/"),
		"https://maps.example.com/plain": to("http://maps.example.com/7"),
		"https://maps.example.com/gone": () => new Response("<title>Not here</title>", { status: 404 }),
		"https://tube.example.com/watch": html(
			'<title>T</title><meta property="og:video:url" content="/embed/9?a=1&amp;b=2">',
			REFUSES,
		),
		"https://tube.example.com/shut": html("<title>T</title>", REFUSES),
		"https://tube.example.com/asks": html(ASKS("/oembed?u=9"), REFUSES),
		"https://tube.example.com/oembed?u=9": () =>
			Response.json({
				html: '<b>hi</b><iframe width=2 src="https://tube.example.com/e/9"></iframe>',
			}),
		"https://tube.example.com/asks-inside": html(ASKS("https://10.0.0.1/oembed"), REFUSES),
		"https://tube.example.com/asks-away": html(ASKS("/sends-inside"), REFUSES),
		"https://tube.example.com/sends-inside": to("https://printer.local/oembed"),
		"https://tube.example.com/file": () =>
			new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } }),
	}),
)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const read: Array<string> = []
	const sent: Array<string> = []
	const routes = builtOf(makePageTitleRoutes(board))
	const ask = (body: unknown, who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* Effect.map(
				answeredBy(
					routes,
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
				Option.getOrThrow,
			)
			const response = HttpServerResponse.toWeb(answer)
			const text = yield* Effect.promise(() => response.text())
			return { status: response.status, body: JSON.parse(text) as unknown }
		}).pipe(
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
				// shown by its own address, as it was asked for: nothing on it says it may not be
				const frame = `https://maps.example.com/${path}`
				assert.deepStrictEqual(body, { title: "Area 7", frame })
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
				assert.deepStrictEqual((yield* ask({ url })).body, { title: null, frame: null }, url)
			}
			assert.deepStrictEqual(read, [])
			for (const path of ["inside", "local", "plain"]) {
				const { body } = yield* ask({ url: `https://maps.example.com/${path}` })
				assert.deepStrictEqual(body, { title: null, frame: null }, path)
			}
			assert.deepStrictEqual(
				read,
				["inside", "local", "plain"].map((path) => `https://maps.example.com/${path}`),
			)
		}),
	)

	it.effect("comes with the address that shows the page in a frame, when there is one", () =>
		Effect.gen(function* () {
			const { ask, read } = setUp()
			for (const [path, frame] of [
				["watch", "https://tube.example.com/embed/9?a=1&b=2"],
				["shut", null],
				["asks", "https://tube.example.com/e/9"],
				// what it says to ask is read by the same rules as any address
				["asks-inside", null],
				["asks-away", null],
				["file", null],
			] as const) {
				const { body } = yield* ask({ url: `https://tube.example.com/${path}` })
				assert.deepStrictEqual(body, { title: path === "file" ? null : "T", frame }, path)
			}
			assert.isTrue(read.every((url) => url.startsWith("https://tube.example.com/")))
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
				frame: null,
			})
			assert.isTrue(
				Option.isNone(yield* answeredBy(routes, new Request("http://kira/api/page-title"))),
			)
			assert.isTrue(
				Option.isNone(
					yield* answeredBy(
						routes,
						new Request("http://kira/api/page-title/x", { method: "POST" }),
					),
				),
			)
		}),
	)
})
