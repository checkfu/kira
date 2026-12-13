import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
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

	it.effect("sends the key to its own address alone, following no redirect, and reads a page", () =>
		Effect.gen(function* () {
			const sent: Array<{ url: string; redirect: string | undefined; key: string | null }> = []
			vi.stubGlobal("fetch", (input: Request | string | URL, init?: RequestInit) => {
				// as the Workers runtime does: "follow" and "manual" only, and a throw on any other
				if (
					init?.redirect !== undefined &&
					init.redirect !== "follow" &&
					init.redirect !== "manual"
				) {
					return Promise.reject(new TypeError(`Invalid redirect value: ${init.redirect}`))
				}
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
			assert.deepStrictEqual(sent, [{ url: ENDPOINT.href, redirect: "manual", key: KEY }])
		}),
	)

	it.effect("reads a page of documents, asking for no more than it brings in", () =>
		Effect.gen(function* () {
			const asked: Array<string> = []
			vi.stubGlobal("fetch", async (input: Request | string | URL, init?: RequestInit) => {
				const body: unknown = await new Request(input, init).json()
				asked.push(JSON.stringify(body))
				return Response.json({
					data: {
						documents: {
							nodes: [
								{
									id: "d1",
									title: "Plan",
									content: null,
									createdAt: "2026-01-02T00:00:00.000Z",
									creator: { id: "u1" },
									project: null,
									issue: { id: "i1" },
									team: null,
								},
							],
							pageInfo: { hasNextPage: true, endCursor: "c2" },
						},
					},
				})
			})
			const source = trackerApi(ENDPOINT)(KEY)
			const page = yield* source?.page("documents", "c1") ?? Effect.never
			assert.deepStrictEqual(page, {
				items: [
					{
						id: "d1",
						title: "Plan",
						content: "",
						createdAt: Date.parse("2026-01-02T00:00:00.000Z"),
						creatorId: "u1",
						projectId: null,
						issueId: "i1",
						teamId: null,
					},
				],
				next: "c2",
			})
			assert.strictEqual(asked.length, 1)
			assert.isTrue(
				asked[0]?.includes(
					"nodes { id title content createdAt creator { id } project { id } issue { id } team { id } }",
				) === true,
			)
			assert.isTrue(asked[0]?.includes('"after":"c1"') === true)
		}),
	)

	it.effect("says what failed in its own words, never the answer's", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => Promise.resolve(new Response(`bad key ${KEY}`, { status: 401 })))
			const failed = yield* Effect.flip(trackerApi(ENDPOINT)(KEY)?.teams ?? Effect.never)
			assert.strictEqual(failed.why, "The source answered 401.")
		}),
	)

	it.effect("fails a read the source never answers once its time is up, as one to try again", () =>
		Effect.gen(function* () {
			vi.stubGlobal("fetch", () => new Promise<Response>(() => {}))
			const source = trackerApi(ENDPOINT)(KEY)
			const reading = yield* Effect.forkChild(Effect.flip(source?.teams ?? Effect.die("no source")))
			yield* TestClock.adjust("46 seconds")
			const failed = yield* Fiber.join(reading)
			assert.deepStrictEqual(
				[failed.why, failed.refused === true],
				["The source didn't answer in time.", false],
			)
		}),
	)
})
