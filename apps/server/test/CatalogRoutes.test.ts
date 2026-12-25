import { makeBoard } from "@kira/board/Board"
import { CatalogDetail } from "@kira/board/Catalog"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as UrlParams from "effect/http/UrlParams"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import { CATALOG_KEPT_FOR, detailOf, makeCatalog, makeCatalogRoutes } from "../src/CatalogRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// The apps a bot can be connected to are the agent service's own list, read live and kept an hour.
// Every name here is made up: none is in the code.

const ADA = "ada@example.com"

/** What the list route answers, read as a list of rows. */
const ListedRows = Schema.Struct({
	_tag: Schema.String,
	rows: Schema.Array(Schema.Struct({ id: Schema.String, how: Schema.NullOr(Schema.String) })),
	popular: Schema.Array(Schema.Struct({ id: Schema.String, how: Schema.NullOr(Schema.String) })),
})
const listOf = Schema.decodeUnknownSync(Schema.fromJsonString(ListedRows))
const detailRead = Schema.decodeUnknownSync(Schema.fromJsonString(CatalogDetail))

interface Entry {
	readonly id: string
	readonly name: string
	readonly kinds: ReadonlyArray<string>
	/** what kind of app it is, as the service says; "made-up" where a test says none */
	readonly categories?: ReadonlyArray<string>
	readonly mcp?: unknown
}

const ENTRIES: ReadonlyArray<Entry> = [
	{
		id: "keyed",
		name: "Keyed App",
		kinds: ["mcp", "api"],
		mcp: {
			url: "https://keyed.example/mcp",
			authentication: [
				{ kind: "header", label: "Key", header: "X-Keyed", permissions: "read only is enough" },
			],
		},
	},
	{
		id: "signs",
		name: "Signing App",
		kinds: ["mcp"],
		mcp: {
			url: "https://{region}.signs.example/mcp",
			settings: [{ id: "region", label: "Region" }],
			authentication: [{ kind: "oauth", label: "Sign in" }],
		},
	},
	{ id: "open", name: "Open App", kinds: ["mcp"], mcp: { url: "https://open.example/mcp" } },
	{ id: "apionly", name: "Api Only", kinds: ["api"] },
]

const setUp = (
	options: {
		readonly catalogue?: boolean
		readonly broken?: ReadonlyArray<string>
		readonly leading?: ReadonlyArray<string>
		/** how many apps the service lists a page: all of them where none is said */
		readonly pageSize?: number
		readonly entries?: ReadonlyArray<Entry>
	} = {},
) =>
	Effect.gen(function* () {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		const sent: Array<string> = []
		const broken = new Set(options.broken ?? [])
		const catalogued = options.entries ?? ENTRIES
		const client = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const url = new URL(request.url)
					const asked = new URLSearchParams(UrlParams.toString(request.urlParams))
					sent.push(`${request.method} ${url.pathname}?${asked.toString()}`)
					const answer = (status: number, said: unknown) =>
						HttpClientResponse.fromWeb(request, new Response(JSON.stringify(said), { status }))
					if (options.catalogue === false) {
						return answer(404, { error: { message: "no" } })
					}
					if (url.pathname === "/v1/catalog_entries") {
						const text = (asked.get("query") ?? "").toLowerCase()
						const listed = catalogued.flatMap((each) =>
							each.kinds.includes(asked.get("kind") ?? "mcp") &&
							each.name.toLowerCase().includes(text)
								? [
										{
											id: each.id,
											type: "catalog_entry",
											name: each.name,
											domain: null,
											kinds: each.kinds,
											tier: "curated",
											categories: each.categories ?? ["made-up"],
										},
									]
								: [],
						)
						// a page of them, as the service gives one: after the token it named, if it names one
						const from = Number(asked.get("page") ?? "0")
						const size = options.pageSize ?? listed.length
						return answer(200, {
							data: listed.slice(from, from + size),
							next_page: from + size < listed.length ? String(from + size) : null,
						})
					}
					const id = /^\/v1\/catalog_entries\/(.+)$/u.exec(url.pathname)?.[1]
					const found = catalogued.find((each) => each.id === id)
					if (id !== undefined && broken.has(id)) {
						return answer(503, { error: { message: "later" } })
					}
					return found === undefined
						? answer(404, { error: { message: "no" } })
						: answer(200, {
								...found,
								domain: null,
								tier: "curated",
								categories: found.categories ?? ["made-up"],
							})
				}),
			),
		)
		const checkfu = yield* makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, client)
		const routes = builtOf(makeCatalogRoutes(board, makeCatalog(checkfu, options.leading)))
		const call = (who: string | null, target: string) => {
			return Effect.flatMap(
				answeredBy(
					routes,
					new Request(`http://kira${target}`, {
						headers: who === null ? {} : { [ACTOR_HEADER]: who },
					}),
				),
				Option.match({
					onNone: () => Effect.succeed({ status: 0, said: "" }),
					onSome: (response) =>
						Effect.promise(async () => ({
							status: response.status,
							said: await HttpServerResponse.toWeb(response).text(),
						})),
				}),
			)
		}
		return { board, sent, call, none: builtOf(makeCatalogRoutes(board, makeCatalog(undefined))) }
	})

describe("the list of apps", () => {
	it.effect("is the service's own, servers only, each saying how it signs in", () =>
		Effect.gen(function* () {
			const { sent, call } = yield* setUp()
			const listed = yield* call(ADA, "/api/catalog")
			assert.strictEqual(listed.status, 200)
			const body = listOf(listed.said)
			assert.strictEqual(body._tag, "Listed")
			// an app that only has an api is not a server to connect
			assert.deepStrictEqual(
				body.rows.map((row) => [row.id, row.how]),
				[
					["keyed", "key"],
					["signs", "sign_in"],
					["open", "open"],
				],
			)
			assert.include(sent[0] ?? "", "kind=mcp")
		}),
	)

	it.effect(
		"leads the first page of the plain list with the apps most teams use, and only that page",
		() =>
			Effect.gen(function* () {
				const { call } = yield* setUp({ leading: ["signs", "gone"] })
				const first = listOf((yield* call(ADA, "/api/catalog")).said)
				// the one the service has leads, once; one it does not have is left out
				assert.deepStrictEqual(
					first.popular.map((row) => row.id),
					["signs"],
				)
				assert.deepStrictEqual(
					first.rows.map((row) => row.id),
					["keyed", "open"],
				)
				// a search lists what it finds, with nothing ahead of it
				const searched = listOf((yield* call(ADA, "/api/catalog?query=keyed")).said)
				assert.deepStrictEqual(searched.popular, [])
			}),
	)

	it.effect("passes the search on, and is kept an hour: asked once, again after it", () =>
		Effect.gen(function* () {
			const { sent, call } = yield* setUp()
			const first = yield* call(ADA, "/api/catalog?query=keyed")
			assert.deepStrictEqual(
				listOf(first.said).rows.map((row) => row.id),
				["keyed"],
			)
			const before = sent.length
			yield* call(ADA, "/api/catalog?query=keyed")
			yield* call(ADA, "/api/catalog?query=keyed")
			assert.strictEqual(sent.length, before)
			yield* TestClock.adjust(CATALOG_KEPT_FOR + 1000)
			yield* call(ADA, "/api/catalog?query=keyed")
			assert.isAbove(sent.length, before)
		}),
	)

	// KIR-844: a kind lists every app of it, not only those of the page shown
	describe("of one kind", () => {
		const open = (id: string, name: string, categories: ReadonlyArray<string>): Entry => ({
			id,
			name,
			kinds: ["mcp"],
			categories,
			mcp: { url: `https://${id}.example/mcp` },
		})
		const CATALOGUE = [
			open("alpha", "Alpha Pay", ["payments"]),
			open("beta", "Beta Files", ["files"]),
			open("gamma", "Gamma Pay", ["payments", "analytics"]),
			open("delta", "Delta Chat", ["communications"]),
			open("epsilon", "Epsilon Pay", ["payments"]),
		]

		it.effect(
			"is every app of it, from every page of the service's list, the popular ones first",
			() =>
				Effect.gen(function* () {
					const { call, sent } = yield* setUp({
						entries: CATALOGUE,
						pageSize: 2,
						leading: ["epsilon"],
					})
					const body = listOf((yield* call(ADA, "/api/catalog?kind=payments")).said)
					assert.deepStrictEqual(
						body.rows.map((row) => row.id),
						["epsilon", "alpha", "gamma"],
					)
					// not paged and not led again: it is all of them
					assert.deepStrictEqual(body.popular, [])
					assert.isNull(JSON.parse((yield* call(ADA, "/api/catalog?kind=payments")).said).next)
					// every page of the list was read to find them
					assert.strictEqual(sent.filter((each) => each.includes("/v1/catalog_entries?")).length, 3)
				}),
		)

		it.effect(
			"keeps the whole list an hour, so a second kind asks the service for no list again",
			() =>
				Effect.gen(function* () {
					const { call, sent } = yield* setUp({ entries: CATALOGUE, pageSize: 2 })
					yield* call(ADA, "/api/catalog?kind=payments")
					const lists = () => sent.filter((each) => each.includes("/v1/catalog_entries?")).length
					const before = lists()
					const files = listOf((yield* call(ADA, "/api/catalog?kind=files")).said)
					assert.deepStrictEqual(
						files.rows.map((row) => row.id),
						["beta"],
					)
					assert.strictEqual(lists(), before)
					yield* TestClock.adjust(CATALOG_KEPT_FOR + 1000)
					yield* call(ADA, "/api/catalog?kind=files")
					assert.isAbove(lists(), before)
				}),
		)

		it.effect("narrows to a search too, and says none where none of that kind matches", () =>
			Effect.gen(function* () {
				const { call } = yield* setUp({ entries: CATALOGUE, pageSize: 2 })
				const found = listOf((yield* call(ADA, "/api/catalog?kind=payments&query=gamma")).said)
				assert.deepStrictEqual(
					found.rows.map((row) => row.id),
					["gamma"],
				)
				const none = listOf((yield* call(ADA, "/api/catalog?kind=design")).said)
				assert.deepStrictEqual(none.rows, [])
			}),
		)

		it.effect("is refused for a kind that is no kind's name", () =>
			Effect.gen(function* () {
				const { call } = yield* setUp({ entries: CATALOGUE })
				assert.strictEqual((yield* call(ADA, "/api/catalog?kind=Not%20A%20Kind")).status, 400)
			}),
		)
	})

	it.effect("says so when the service has no catalogue, or the workspace has no service", () =>
		Effect.gen(function* () {
			const none = yield* setUp({ catalogue: false })
			assert.deepStrictEqual(JSON.parse((yield* none.call(ADA, "/api/catalog")).said), {
				_tag: "Unavailable",
			})
			const bare = yield* setUp()
			const response = Option.getOrThrow(
				yield* answeredBy(
					bare.none,
					new Request("http://kira/api/catalog", { headers: { [ACTOR_HEADER]: ADA } }),
				),
			)
			assert.deepStrictEqual(
				JSON.parse(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())),
				{
					_tag: "Unavailable",
				},
			)
		}),
	)

	it.effect(
		"leaves how one signs in unsaid when its entry can't be read, and asks again next time",
		() =>
			Effect.gen(function* () {
				const { sent, call } = yield* setUp({ broken: ["signs"] })
				// the entry that fails is tried a few times before it is left unsaid
				const listed = Effect.gen(function* () {
					const listing = yield* Effect.forkChild(call(ADA, "/api/catalog"))
					yield* TestClock.adjust("5 seconds")
					return yield* Fiber.join(listing)
				})
				const rows = listOf((yield* listed).said).rows
				assert.deepStrictEqual(
					rows.map((row) => [row.id, row.how]),
					[
						["keyed", "key"],
						["signs", null],
						["open", "open"],
					],
				)
				const before = sent.length
				yield* listed
				assert.isAbove(sent.length, before)
			}),
	)

	it.effect("is for a member only, and a search that can't be read is refused", () =>
		Effect.gen(function* () {
			const { sent, call } = yield* setUp()
			assert.strictEqual((yield* call(null, "/api/catalog")).status, 401)
			assert.strictEqual((yield* call(ADA, `/api/catalog?query=${"x".repeat(101)}`)).status, 400)
			assert.strictEqual((yield* call(ADA, "/api/catalog?page=a b")).status, 400)
			assert.deepStrictEqual(sent, [])
		}),
	)
})

describe("one app", () => {
	it.effect("gives its address, its settings, and the header its key goes in", () =>
		Effect.gen(function* () {
			const { call } = yield* setUp()
			const keyed = detailRead((yield* call(ADA, "/api/catalog/keyed")).said)
			assert.strictEqual(keyed.how, "key")
			assert.strictEqual(keyed.url, "https://keyed.example/mcp")
			assert.strictEqual(keyed.header, "X-Keyed")
			assert.strictEqual(keyed.permissions, "read only is enough")
			const signs = detailRead((yield* call(ADA, "/api/catalog/signs")).said)
			assert.strictEqual(signs.url, "https://{region}.signs.example/mcp")
			assert.deepStrictEqual(
				signs.settings.map((setting) => setting.id),
				["region"],
			)
		}),
	)

	it.effect("is not found for an app with no server, or none by that name", () =>
		Effect.gen(function* () {
			const { call } = yield* setUp()
			assert.strictEqual((yield* call(ADA, "/api/catalog/apionly")).status, 404)
			assert.strictEqual((yield* call(ADA, "/api/catalog/nothing")).status, 404)
			// an id may hold slashes: it is asked of the service, and is none there
			assert.strictEqual((yield* call(ADA, "/api/catalog/some/app:1")).status, 404)
			// a path that is no id at all is not the catalogue's
			assert.strictEqual((yield* call(ADA, "/api/catalog/a%zz")).status, 0)
		}),
	)
})

describe("what an entry says", () => {
	it("is turned into what a form needs, and none for an entry with no server", () => {
		assert.isUndefined(
			detailOf({ id: "a", name: "A", domain: null, kinds: ["api"], categories: [] }),
		)
		const made = detailOf({
			id: "a",
			name: "A",
			domain: null,
			kinds: ["mcp"],
			categories: [],
			mcp: { url: "https://a.example/mcp" },
		})
		assert.strictEqual(made?.how, "open")
		assert.isNull(made?.header)
	})
})
