import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Redacted from "effect/Redacted"
import { makeCheckfu } from "../src/Checkfu.ts"
import { Host } from "../src/Services.ts"

// KIR-616: the agents' host as a service, a partial one in a test, and a span of each call named by its route.
describe("the agents' host as a service", () => {
	it.effect(
		"is given in part to a test, which reads its members as the plain Effects they are",
		() =>
			Effect.gen(function* () {
				const host = yield* Host
				assert.deepStrictEqual(yield* host.models, ["first"])
				// a member the test did not give fails loudly when it is used
				const flipped = yield* Effect.exit(host.vaults)
				assert.strictEqual(flipped._tag, "Failure")
			}).pipe(Effect.provide(Layer.mock(Host)({ models: Effect.succeed(["first"]) }))),
	)

	it.effect("names a call's span by its route: ids are :id, so one route is one name", () =>
		Effect.gen(function* () {
			const spans: Array<string> = []
			const client = Layer.succeed(
				HttpClient.HttpClient,
				HttpClient.make((request) =>
					Effect.map(Effect.option(Effect.currentSpan), (span) => {
						// the client's own span is a child of the one the call named
						const named = Option.flatMap(span, (own) => own.parent)
						if (Option.isSome(named) && named.value._tag === "Span") {
							spans.push(named.value.name)
						}
						return HttpClientResponse.fromWeb(
							request,
							new Response(JSON.stringify({ data: [], next_page: null }), { status: 200 }),
						)
					}),
				),
			)
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("made-up") },
				client,
			)
			yield* Effect.exit(checkfu.credentials("vlt_0123456789"))
			yield* Effect.exit(checkfu.catalogEntry("cat_0123456789abc"))
			yield* Effect.exit(checkfu.catalogEntries({ kind: "mcp", query: "notes" }))
			assert.deepStrictEqual(spans, [
				"Checkfu GET /v1/vaults/:id/credentials",
				"Checkfu GET /v1/catalog_entries/:id",
				"Checkfu GET /v1/catalog_entries",
			])
		}),
	)
})
