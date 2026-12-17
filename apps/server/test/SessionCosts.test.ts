import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { makeCheckfu } from "../src/Checkfu.ts"

// What each turn of a session cost, read from the agent service's own receipts: what has no price
// is said to have none, and no rate of kira's stands in for it.

const receipt = (turn: number, micros: number | null, settled: string | null) => ({
	turn,
	status: settled === null ? "pending" : "settled",
	started_at: T,
	settled_at: settled,
	usage: null,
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

	it.effect("fails for a session the service does not have: that is not a cost of nothing", () =>
		Effect.gen(function* () {
			const { made } = serving([], 404)
			const checkfu = yield* made
			const failed = yield* Effect.flip(checkfu.turnCosts("gone", null))
			assert.strictEqual(failed.status, 404)
		}),
	)
})
