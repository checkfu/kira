import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import type * as Schema from "effect/Schema"
import { DatabaseSync } from "node:sqlite"
import { makeFontRoutes } from "../src/FontRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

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

const family = (name: string, popularity: number, isOpenSource = true, isBrandFont = false) => ({
	family: name,
	popularity,
	isOpenSource,
	isBrandFont,
})
const ref = (filename: string, file: string) => ({
	filename,
	url: `https://fonts.gstatic.com/s/${file}`,
})
const guarded = (value: Schema.Json) => () => new Response(`)]}'\n${JSON.stringify(value)}`)

const GOOGLE = new Map(
	Object.entries({
		"https://fonts.google.com/metadata/fonts": guarded({
			familyMetadataList: [
				family("Lobster Two", 40),
				family("Inter", 5),
				family("Shop Sans", 1, true, true),
				family("Not Free", 2, false),
			],
		}),
		"https://fonts.google.com/download/list?family=Inter": guarded({
			manifest: {
				fileRefs: [
					ref("static/Inter-Thin.ttf", "inter/v1/thin.ttf"),
					ref("Inter[wght].ttf", "inter/v1/whole.ttf"),
					{ filename: "Inter-Other.ttf", url: "https://elsewhere.example.com/s/inter/v1/a.ttf" },
				],
			},
		}),
		"https://fonts.google.com/download/list?family=Lobster+Two": guarded({
			manifest: {
				fileRefs: [ref("LobsterTwo-Bold.ttf", "lobstertwo/v2/b.ttf"), ref("OFL.txt", "x.txt")],
			},
		}),
		"https://fonts.gstatic.com/s/inter/v1/whole.ttf": () =>
			new Response(new Uint8Array([0, 1, 0, 0, 7])),
		"https://fonts.gstatic.com/s/inter/v1/page.ttf": () => new Response("<html></html>"),
	}),
)

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const asked: Array<string> = []
	const routes = builtOf(makeFontRoutes(board))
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
			return { status: response.status, bytes, text: new TextDecoder().decode(bytes) }
		}).pipe(
			Effect.provideService(FetchHttpClient.Fetch, (async (input: URL | string | Request) => {
				const address = new Request(input).url
				asked.push(address)
				return GOOGLE.get(address)?.() ?? new Response("", { status: 404 })
			}) satisfies typeof fetch),
		)
	return { asked, get, routes }
}

describe("Google's fonts, read by the server", () => {
	it.effect("are listed once, those free to pass on, the most used first", () =>
		Effect.gen(function* () {
			const { asked, get } = setUp()
			const first = yield* get("/api/fonts/google")
			assert.deepStrictEqual(JSON.parse(first.text), ["Inter", "Lobster Two"])
			yield* get("/api/fonts/google")
			assert.strictEqual(asked.length, 1)
		}),
	)

	it.effect("give a family's variable file, or each weight's, by kira's own address", () =>
		Effect.gen(function* () {
			const { get } = setUp()
			assert.deepStrictEqual(JSON.parse((yield* get("/api/fonts/google/Inter")).text), [
				{ name: "Inter[wght].ttf", uri: "/api/fonts/google-file/s/inter/v1/whole.ttf" },
			])
			assert.deepStrictEqual(JSON.parse((yield* get("/api/fonts/google/Lobster%20Two")).text), [
				{ name: "LobsterTwo-Bold.ttf", uri: "/api/fonts/google-file/s/lobstertwo/v2/b.ttf" },
			])
			const file = yield* get("/api/fonts/google-file/s/inter/v1/whole.ttf")
			assert.deepStrictEqual([file.status, ...file.bytes], [200, 0, 1, 0, 0, 7])
		}),
	)

	it.effect("are no way to anything else, nor for anyone but a member", () =>
		Effect.gen(function* () {
			const { asked, get, routes } = setUp()
			const statuses = []
			for (const path of [
				"/api/fonts/google/Not%20Free",
				"/api/fonts/google-file/s/inter/v1/..%2f..%2fmetadata/fonts",
				"/api/fonts/google-file/https://elsewhere.example.com/a.ttf",
				"/api/fonts/google-file/s/inter/v1/page.ttf",
			]) {
				statuses.push((yield* get(path)).status)
			}
			assert.deepStrictEqual(statuses, [404, 404, 404, 502])
			assert.isFalse(asked.some((address) => address.includes("elsewhere")))
			// a name written wrong (a bad escape) is no font: said so to a member, and 401 to anyone outside
			for (const path of ["/api/fonts/google/%E0%A4%A", "/api/fonts/google-file/%E0%A4%A"]) {
				assert.deepStrictEqual(
					[(yield* get(path)).status, (yield* get(path, null)).status],
					[404, 401],
				)
			}
			const before = asked.length
			assert.strictEqual((yield* get("/api/fonts/google", null)).status, 401)
			assert.strictEqual(asked.length, before)
			assert.isTrue(
				Option.isNone(
					yield* answeredBy(
						routes,
						new Request("http://kira/api/fonts/google", { method: "POST" }),
					),
				),
			)
			assert.isTrue(
				Option.isNone(yield* answeredBy(routes, new Request("http://kira/api/files/one"))),
			)
		}),
	)
})
