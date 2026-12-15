import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { assert, describe, it } from "vitest"
import { outlastingPage } from "../src/kira/LastCall.ts"

// Words typed a moment before a tab is closed are sent as the page hides, and the page is gone
// before the answer: the browser lets only a call marked `keepalive` go on.

/** How the browser was asked for a call of `size` letters, made from a page hidden or not. */
const keptAlive = (hidden: boolean, size: number) => {
	const asked: Array<boolean> = []
	const fetched: typeof fetch = (_, init) => {
		asked.push(init?.keepalive === true)
		return Promise.resolve(new Response("{}"))
	}
	return Effect.gen(function* () {
		const client = outlastingPage(yield* HttpClient.HttpClient, () => hidden)
		yield* client.execute(
			HttpClientRequest.post("https://kira.test/api/rpc").pipe(
				HttpClientRequest.bodyText("a".repeat(size)),
			),
		)
		return asked
	}).pipe(
		Effect.provide(
			FetchHttpClient.layer.pipe(Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, fetched))),
		),
		Effect.runPromise,
	)
}

describe("a call made as the page goes", () => {
	it("outlasts the page once it is hidden", async () => {
		assert.deepStrictEqual(await keptAlive(true, 100), [true])
	})

	it("is an ordinary call while the page shows", async () => {
		assert.deepStrictEqual(await keptAlive(false, 100), [false])
	})

	it("is an ordinary call when it is more than a browser lets outlast a page", async () => {
		assert.deepStrictEqual(await keptAlive(true, 60_000), [false])
	})
})
