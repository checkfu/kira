import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { makeCheckfu } from "../src/Checkfu.ts"

// What each turn of a session cost, read from the agent service's own receipts: what has no price
// is said to have none, and no rate of kira's stands in for it.

interface Used {
	readonly input_tokens: number
	readonly output_tokens: number
	readonly cache_read_input_tokens?: number
	readonly cache_creation_input_tokens?: number
}

const receipt = (
	turn: number,
	micros: number | null,
	settled: string | null,
	usage: Used | null = null,
	id = "request",
) => ({
	id,
	provider: "ours",
	model: "big",
	turn,
	status: settled === null ? "pending" : "settled",
	started_at: T,
	settled_at: settled,
	usage,
	cost: { micro_usd: micros },
})

/** The service with these receipts, the newest first, two to a page; and what it was asked. */
const serving = (receipts: ReadonlyArray<ReturnType<typeof receipt>>, status = 200) => {
	const asked: Array<string> = []
	return {
		asked,
		made: makeCheckfu(
			{ url: "http://host.test", key: Redacted.make("k") },
			Layer.succeed(
				HttpClient.HttpClient,
				HttpClient.make((request, url) =>
					Effect.sync(() => {
						if (url.pathname === "/v1/models") {
							const data = [{ id: "ours/big", provider: "ours", context_window: 200_000 }]
							return HttpClientResponse.fromWeb(request, Response.json({ data, next_page: null }))
						}
						asked.push(`${url.pathname}?${url.searchParams.toString()}`)
						const from = Number(url.searchParams.get("page") ?? "0")
						const more = from + 2 < receipts.length
						return HttpClientResponse.fromWeb(
							request,
							new Response(
								JSON.stringify({
									data: receipts.slice(from, from + 2),
									next_page: more ? String(from + 2) : null,
								}),
								{ status },
							),
						)
					}),
				),
			),
		),
	}
}

const T = "2026-12-15T10:00:00.000Z"
const at = Date.parse(T)

describe("what a session's turns cost", () => {
	it.effect("adds up each turn's receipts, and counts those with no price apart", () =>
		Effect.gen(function* () {
			const { made } = serving([
				receipt(2, null, T),
				receipt(2, 300, T),
				receipt(1, null, T),
				receipt(1, null, T),
			])
			const checkfu = yield* made
			assert.deepStrictEqual(yield* checkfu.turnCosts("s", null), [
				{ turn: 1, micros: null, unpriced: 2, at },
				{ turn: 2, micros: 300, unpriced: 1, at },
			])
		}),
	)

	it.effect(
		"counts one with no end yet among those with no price: the turn came to at least this",
		() =>
			Effect.gen(function* () {
				const { made } = serving([
					receipt(2, null, null),
					receipt(1, null, null),
					receipt(1, 40, T),
				])
				const checkfu = yield* made
				assert.deepStrictEqual(yield* checkfu.turnCosts("s", null), [
					{ turn: 1, micros: 40, unpriced: 1, at },
					{ turn: 2, micros: null, unpriced: 1, at },
				])
			}),
	)

	it.effect("reads back only as far as the last turn kept, and that turn whole", () =>
		Effect.gen(function* () {
			const { asked, made } = serving([
				receipt(4, 1, T),
				receipt(3, 2, T),
				receipt(3, 4, T),
				receipt(2, 8, T),
				receipt(1, 16, T),
				receipt(1, 32, T),
			])
			const checkfu = yield* made
			assert.deepStrictEqual(yield* checkfu.turnCosts("s", 3), [
				{ turn: 3, micros: 6, unpriced: 0, at },
				{ turn: 4, micros: 1, unpriced: 0, at },
			])
			assert.strictEqual(asked.length, 2)
			assert.include(asked[0] ?? "", "order=desc")
		}),
	)

	it.effect(
		"counts each turn's tokens by kind, and says how full the last one left its context",
		() =>
			Effect.gen(function* () {
				const { made } = serving([
					// shortening the conversation is no request of the turn's own agent
					receipt(2, 9, T, { input_tokens: 90_000, output_tokens: 900 }, "compact_1"),
					receipt(2, 1, T, {
						input_tokens: 10,
						output_tokens: 20,
						cache_read_input_tokens: 41_000,
						cache_creation_input_tokens: 300,
					}),
					receipt(1, 1, T, { input_tokens: 5, output_tokens: 6 }),
				])
				const checkfu = yield* made
				const [first, second] = yield* checkfu.turnCosts("s", null)
				assert.deepStrictEqual(first?.spent, { input: 5, output: 6, cached: 0, model: "big" })
				assert.isUndefined(first?.context)
				assert.deepStrictEqual(second?.spent, {
					input: 90_310,
					output: 920,
					cached: 41_000,
					model: "big",
				})
				assert.deepStrictEqual(second?.context, { used: 41_330, size: 200_000 })
			}),
	)

	it.effect("fails for a session the service does not have: that is not a cost of nothing", () =>
		Effect.gen(function* () {
			const { made } = serving([], 404)
			const checkfu = yield* made
			const failed = yield* Effect.flip(checkfu.turnCosts("gone", null))
			assert.strictEqual(failed.status, 404)
		}),
	)
})
