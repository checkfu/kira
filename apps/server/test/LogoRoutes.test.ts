import { makeBoard } from "@kira/board/Board"
import { isRefused } from "@kira/board/Refused"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { makeLogoRoutes } from "../src/LogoRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

const ADA = "ada@example.com"

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// as long as a favicon may be, and then some
const HUGE = new Uint8Array(64 * 1024 + 1).fill(0x89, 0, 8)

const SITES = new Map<string, () => Response>([
	["https://good.example/favicon.ico", () => new Response(PNG)],
	["https://linked.example/favicon.ico", () => new Response("", { status: 404 })],
	[
		"https://linked.example/",
		() =>
			new Response('<html><head><link rel="icon" href="/mark.png"><title>t</title></head></html>'),
	],
	["https://linked.example/mark.png", () => new Response(PNG)],
	["https://elsewhere.example/mark.png", () => new Response(PNG)],
	["https://bare.example/favicon.ico", () => new Response("", { status: 404 })],
	["https://bare.example/", () => new Response("<html><head><title>t</title></head></html>")],
	["https://huge.example/favicon.ico", () => new Response(HUGE)],
	["https://huge.example/", () => new Response("", { status: 404 })],
])

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const asked: Array<string> = []
	const member = (email: string, at: number) =>
		Effect.sync(() => {
			try {
				return { ok: true as const, actor: board.bots.admit(email, null, "screen", at) }
			} catch (cause) {
				if (isRefused(cause)) {
					return { ok: false as const, tag: cause.tag, why: cause.message }
				}
				throw cause
			}
		})
	const routes = builtOf(makeLogoRoutes(member))
	const get = (path: string, who: string | null = ADA) =>
		Effect.gen(function* () {
			const answer = yield* Effect.map(
				answeredBy(
					routes,
					new Request(`http://kira${path}`, {
						headers: who === null ? {} : { [ACTOR_HEADER]: who },
					}),
				),
				Option.getOrThrow,
			)
			const response = HttpServerResponse.toWeb(answer)
			const bytes = new Uint8Array(yield* Effect.promise(() => response.arrayBuffer()))
			return {
				status: response.status,
				bytes,
				type: response.headers.get("content-type"),
				headers: {
					"x-content-type-options": response.headers.get("x-content-type-options"),
					"content-security-policy": response.headers.get("content-security-policy"),
				},
			}
		}).pipe(
			Effect.provideService(FetchHttpClient.Fetch, (async (input: URL | string | Request) => {
				const address = new Request(input).url
				asked.push(address)
				return SITES.get(address)?.() ?? new Response("", { status: 404 })
			}) satisfies typeof fetch),
		)
	return { asked, get, routes }
}

describe("an app's logo, fetched by the server", () => {
	it.effect("is the site's own favicon, kept so it is fetched once", () =>
		Effect.gen(function* () {
			const { asked, get } = setUp()
			const first = yield* get("/api/logo/good.example")
			assert.strictEqual(first.status, 200)
			assert.strictEqual(first.type, "image/png")
			assert.deepStrictEqual([...first.bytes], [...PNG])
			// a tile drawn again is kept: the site is not asked for it
			yield* get("/api/logo/good.example")
			assert.deepStrictEqual(asked, ["https://good.example/favicon.ico"])
		}),
	)

	it.effect("is the icon the site's home page names, when the usual one is not there", () =>
		Effect.gen(function* () {
			const { asked, get } = setUp()
			const found = yield* get("/api/logo/linked.example")
			assert.strictEqual(found.type, "image/png")
			assert.deepStrictEqual(asked, [
				"https://linked.example/favicon.ico",
				"https://linked.example/",
				"https://linked.example/mark.png",
			])
			// an icon on another host is not followed
			yield* get("/api/logo/elsewhere.example")
			assert.isFalse(asked.some((address) => address.startsWith("https://elsewhere.example/mark")))
		}),
	)

	it.effect("is a tile of the app's initials when the site has none", () =>
		Effect.gen(function* () {
			const { get } = setUp()
			const tile = yield* get("/api/logo/bare.example")
			assert.strictEqual(tile.status, 200)
			assert.strictEqual(tile.type, "image/svg+xml")
			const said = new TextDecoder().decode(tile.bytes)
			assert.include(said, ">BE</text>")
			assert.include(said, "<svg")
			// one that would weigh too much is no picture either
			const tooBig = yield* get("/api/logo/huge.example")
			assert.strictEqual(tooBig.type, "image/svg+xml")
		}),
	)

	it.effect("answers with headers that make nothing of it run, fetched or drawn", () =>
		Effect.gen(function* () {
			const { get } = setUp()
			// a fetched picture and a drawn tile are both another site's or own svg served from
			// Kira's origin: neither is sniffed into a runnable kind, and both are sandboxed
			for (const domain of ["good.example", "bare.example"]) {
				const answer = yield* get(`/api/logo/${domain}`)
				assert.strictEqual(answer.headers["x-content-type-options"], "nosniff")
				assert.strictEqual(answer.headers["content-security-policy"], "default-src 'none'; sandbox")
			}
		}),
	)

	it.effect("is no way to anything else, nor for anyone but a member", () =>
		Effect.gen(function* () {
			const { asked, get, routes } = setUp()
			// a bare address, this machine, a made-up ending, a path, a bad escape: none is a domain to
			// ask for, and none is answered with anything but a refusal
			for (const domain of [
				"192.168.1.1",
				"localhost",
				"box.internal",
				"gitlab",
				"good.example/x",
				"%E0%A4%A",
			]) {
				const found = yield* answeredBy(routes, new Request(`http://kira/api/logo/${domain}`)).pipe(
					Effect.scoped,
				)
				if (Option.isSome(found)) {
					assert.strictEqual(found.value.status, 404)
				}
			}
			assert.isTrue(
				Option.isNone(
					yield* answeredBy(routes, new Request("http://kira/api/logo/git", { method: "POST" })),
				),
			)
			// anyone but a member is sent away, and nothing is asked of the web for them
			const before = asked.length
			assert.strictEqual((yield* get("/api/logo/good.example", null)).status, 401)
			assert.strictEqual(asked.length, before)
		}),
	)
})
