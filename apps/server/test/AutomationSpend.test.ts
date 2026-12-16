import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import type * as Schema from "effect/Schema"
import { spendsOf, spentBy } from "../src/AutomationSpend.ts"
import { makeCheckfu } from "../src/Checkfu.ts"

// What a run spent: an agent step's session as the agent service priced it, and everything the
// service has no price for at the stated rate, output tokens as well as input.

/** The service, answering each path with what it is given, and "not found" for the rest. */
const serving = (answers: Readonly<Record<string, Schema.Json>>) =>
	makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const answer = answers[new URL(request.url).pathname]
					return HttpClientResponse.fromWeb(
						request,
						new Response(JSON.stringify(answer ?? {}), {
							status: answer === undefined ? 404 : 200,
						}),
					)
				}),
			),
		),
	)

const usage = (known: number | null, unpriced: number, input: number, output: number) => ({
	type: "session_usage",
	unpriced_requests: unpriced,
	known_cost_micro_usd: known,
	recorded_usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 0 },
})

describe("what a run spent", () => {
	it.effect("is its sessions' cost as priced there, and the rest at the stated rate", () =>
		Effect.gen(function* () {
			const checkfu = yield* serving({
				"/v1/sessions/priced/usage": usage(125_000, 0, 9000, 1000),
				"/v1/sessions/mixed/usage": usage(20_000, 1, 3000, 1000),
				"/v1/sessions/mixed/usage/requests": {
					data: [
						{ usage: { input_tokens: 2000, output_tokens: 0 }, cost: { micro_usd: 20_000 } },
						{ usage: { input_tokens: 1000, output_tokens: 1000 }, cost: { micro_usd: null } },
						{ usage: null, cost: { micro_usd: null } },
					],
					next_page: null,
				},
			})
			const run = {
				id: "r",
				status: "succeeded",
				steps: [
					// worked in twice, its session is counted once, at the last
					{ node: "draft", session_id: "priced" },
					{ node: "draft", session_id: "priced" },
					{ node: "reply", session_id: "mixed", guard: { input_tokens: 100 } },
					{ node: "pick", input_tokens: 1000, output_tokens: 10 },
					// a session the service no longer has
					{ node: "gone", session_id: "gone" },
					{ node: "post" },
				],
			}
			const spends = yield* spendsOf(checkfu, run)
			assert.deepStrictEqual(spends, [
				{ tokens: 0, micros: 0 },
				{ tokens: 10_000, micros: 125_000 },
				{ tokens: 4100, micros: 20_000 + 3000 + 15_000 + 300 },
				{ tokens: 1010, micros: 3150 },
				{ tokens: 0, micros: 0 },
				{ tokens: 0, micros: 0 },
			])
			// 16.645 cents: any part of a cent counts as one
			assert.strictEqual(
				(yield* spentBy(checkfu, { ...run, working: [] }, (_, micros) => micros)).cents,
				17,
			)
			assert.strictEqual(
				(yield* spentBy(
					checkfu,
					{ id: "none", status: "succeeded", steps: [], working: [] },
					(_, micros) => micros,
				)).cents,
				0,
			)
		}),
	)
})
