import { CARRY_ON } from "@kira/board/CarryOn"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import { makeCheckfu } from "../src/Checkfu.ts"

// What the agent service says when a turn ends at its own limit, as it was read from a real
// deployment (a session asked for 90 separate tool calls; the limit is 64): an error of type
// `tool_limit`, then the session idle with `retries_exhausted`, the session left open. The same stop
// reason is also given after repeated model errors, which are told apart by the error before it.

const AT = "2026-12-15T09:45:57.083Z"
const IDLE = {
	id: "e134",
	seq: 134,
	type: "session.status_idle",
	created_at: AT,
	stop_reason: { type: "retries_exhausted" },
}
const LIMIT = {
	id: "e133",
	seq: 133,
	type: "session.error",
	created_at: AT,
	error: {
		type: "tool_limit",
		message: "The harness reached its tool call limit.",
		retry_status: { type: "exhausted" },
	},
}
const FAILING = {
	...LIMIT,
	error: {
		type: "model_unavailable",
		message: "The model failed.",
		retry_status: { type: "exhausted" },
	},
}
const said = (seq: number, text: string) => ({
	id: `m${seq}`,
	seq,
	type: "user.message",
	created_at: AT,
	content: [{ type: "text", text }],
})

/** A host answering reads of a session's events by their types, and keeping what it is sent. */
const host = (ended: ReadonlyArray<unknown>, messages: ReadonlyArray<unknown>) => {
	const posts: Array<{ readonly key: string; readonly body: string }> = []
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				const answer = (data: ReadonlyArray<unknown>) =>
					HttpClientResponse.fromWeb(request, Response.json({ data, next_page: null }))
				if (request.method === "POST") {
					posts.push({
						key: request.headers["idempotency-key"] ?? "",
						body:
							request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
					})
					return HttpClientResponse.fromWeb(request, Response.json({ data: [] }))
				}
				const types = request.urlParams.params.flatMap(([key, value]) =>
					key === "types[]" ? [value] : [],
				)
				return answer(types.includes("user.message") ? messages : ended)
			}),
		),
	)
	return { layer, posts }
}
const client = (layer: Layer.Layer<HttpClient.HttpClient>) =>
	makeCheckfu({ url: "http://host.test", key: Redacted.make("k") }, layer)

describe("a turn that ended at the service's cap", () => {
	it.effect("reads as ready with the stop reason and the event that ended it", () =>
		Effect.gen(function* () {
			const { layer } = host([IDLE, LIMIT], [])
			const turn = yield* (yield* client(layer)).latest("sesn_1")
			assert.deepStrictEqual(
				[turn.turn, turn.stopped, turn.endedAt],
				["ready", "retries_exhausted", 134],
			)
		}),
	)

	it.effect(
		"is told from repeated errors by the error before it, and counts the carrying on since a person spoke",
		() =>
			Effect.gen(function* () {
				const capped = host(
					[IDLE, LIMIT],
					[said(130, CARRY_ON), said(120, CARRY_ON), said(100, "Build it")],
				)
				assert.deepStrictEqual(yield* (yield* client(capped.layer)).capRead("sesn_1"), {
					capped: true,
					carried: 2,
				})
				const failing = host([IDLE, FAILING], [])
				assert.deepStrictEqual(yield* (yield* client(failing.layer)).capRead("sesn_1"), {
					capped: false,
					carried: 0,
				})
				// an idle with no error before it is no cap
				const bare = host([IDLE], [])
				assert.isFalse((yield* (yield* client(bare.layer)).capRead("sesn_1")).capped)
			}),
	)

	it.effect(
		"is carried on with Kira's own words, under a key of its turn, so it is taken once",
		() =>
			Effect.gen(function* () {
				const { layer, posts } = host([IDLE, LIMIT], [])
				yield* (yield* client(layer)).carryOn("sesn_1", 134)
				assert.strictEqual(posts.length, 1)
				assert.strictEqual(posts[0]?.key, "kira-carry-on-sesn_1-134")
				assert.include(posts[0]?.body ?? "", CARRY_ON)
			}),
	)
})
