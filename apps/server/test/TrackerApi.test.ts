import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { afterEach, vi } from "vitest"
import { trackerApi } from "../src/TrackerApi.ts"

const KEY = "fake-tracker-key-7Q2"
const ENDPOINT = new URL("https://tracker.example.com/graphql")

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("the tracker's API", () => {
	it("is https only", () => {
		assert.strictEqual(trackerApi(new URL("http://tracker.example.com/graphql"))(KEY), undefined)
	})

	it.effect("sends the key to its own address alone, refusing redirects, and reads a page", () =>
		Effect.gen(function* () {
			const sent: Array<{ url: string; redirect: string | undefined; key: string | null }> = []
			vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
				const request = new Request(input, init)
				sent.push({
					url: request.url,
					redirect: init?.redirect,
					key: request.headers.get("authorization"),
				})
				return Promise.resolve(
					Response.json({
						data: {
							users: {
								nodes: [{ id: "u1", name: "Ada", email: "ada@example.com" }],
								pageInfo: { hasNextPage: false, endCursor: null },
							},
						},
					}),
				)
			})
			const source = trackerApi(ENDPOINT)(KEY)
			assert.isDefined(source)
			const people = yield* source?.people ?? Effect.succeed([])
			assert.deepStrictEqual(people, [{ id: "u1", name: "Ada", email: "ada@example.com" }])
			assert.deepStrictEqual(sent, [{ url: ENDPOINT.href, redirect: "error", key: KEY }])
		}),
	)

	it.effect("says what failed in its own words, never the answer's", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => Promise.resolve(new Response(`bad key ${KEY}`, { status: 401 })))
			const failed = yield* Effect.flip(trackerApi(ENDPOINT)(KEY)?.teams ?? Effect.never)
			assert.strictEqual(failed.why, "The source answered 401.")
		}),
	)
})
