import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import type * as Schema from "effect/Schema"
import { CHANGE_EVENTS_READ, makeCheckfu, PAGES_MOST } from "../src/Checkfu.ts"

// The host's lists come a page at a time. Each read has its own rule for when to stop, and every
// one of them stops: a host that always names a next page must not be read for ever.

/**
 * The host, answering a path with `answer(page)` (null for the first page), and keeping the pages
 * it was asked for, by path, as the requests named them.
 */
const serving = (answer: (path: string, page: string | null) => Schema.Json) => {
	const asked: Array<string> = []
	const checkfu = makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const url = Option.getOrThrow(HttpClientRequest.toUrl(request))
					const page = url.searchParams.get("page")
					asked.push(`${url.pathname}@${page ?? "first"}`)
					return HttpClientResponse.fromWeb(
						request,
						new Response(JSON.stringify(answer(url.pathname, page)), { status: 200 }),
					)
				}),
			),
		),
	)
	return { checkfu, asked }
}

/** The page after this one, as a host that never runs out names it. */
const after = (page: string | null) => `p${Number((page ?? "p0").slice(1)) + 1}`

const receipt = (turn: number) => ({
	turn,
	started_at: "2026-01-01T00:00:00Z",
	settled_at: "2026-01-01T00:00:01Z",
	cost: { micro_usd: 100 },
})

const event = (seq: number) => ({ id: `evt_${seq}`, seq, type: "agent.tool_use" })

describe("a list read a page at a time", () => {
	it.effect("is read to its last page, and not past it", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) =>
				page === null
					? { data: [{ id: "env_1", name: "one" }], next_page: "p1" }
					: { data: [{ id: "env_2", name: "two" }], next_page: null },
			)
			const found = yield* (yield* checkfu).environments
			assert.deepStrictEqual(
				found.map((each) => each.id),
				["env_1", "env_2"],
			)
			assert.deepStrictEqual(asked, ["/v1/environments@first", "/v1/environments@p1"])
		}),
	)

	it.effect("is read no further than PAGES_MOST pages, from a host that never ends it", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) => ({
				data: [{ id: `env_${after(page)}`, name: "x" }],
				next_page: after(page),
			}))
			const found = yield* (yield* checkfu).environments
			assert.strictEqual(asked.length, PAGES_MOST)
			assert.strictEqual(found.length, PAGES_MOST)
		}),
	)
})

describe("a session's turns' costs, read newest first", () => {
	it.effect("stop at the page that reaches the turns before the one asked from", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) =>
				page === null
					? { data: [receipt(5), receipt(4)], next_page: "p1" }
					: page === "p1"
						? { data: [receipt(3), receipt(2)], next_page: "p2" }
						: { data: [receipt(1)], next_page: "p3" },
			)
			const costs = yield* (yield* checkfu).turnCosts("s1", 3)
			// the page with turn 2 is older than from: the page after it is never asked for
			assert.deepStrictEqual(asked, [
				"/v1/sessions/s1/usage/requests@first",
				"/v1/sessions/s1/usage/requests@p1",
			])
			assert.deepStrictEqual(
				costs.map((turn) => turn.turn),
				[3, 4, 5],
			)
			// all of them were read: nothing is said to be missing
			assert.isTrue(costs.every((turn) => turn.unpriced === 0))
		}),
	)

	it.effect("stop at PAGES_MOST pages when no older turn comes, and say what was missed", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) => ({
				data: [receipt(1000 - Number((page ?? "p0").slice(1)))],
				next_page: after(page),
			}))
			const costs = yield* (yield* checkfu).turnCosts("s1", null)
			assert.strictEqual(asked.length, PAGES_MOST)
			assert.strictEqual(costs.length, PAGES_MOST)
			// more came than was read: the oldest turn read is said to have cost at least this
			assert.strictEqual(costs[0]?.unpriced, 1)
		}),
	)
})

describe("what was said in a session, read newest first", () => {
	const said = (seq: number, type: string) => ({
		...event(seq),
		type,
		content: [{ type: "text", text: `words ${seq}` }],
	})
	it.effect("stops at the message that opened the turn it had come to, and is told in order", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) =>
				page === null
					? { data: [said(9, "agent.message"), said(8, "user.message")], next_page: "p1" }
					: page === "p1"
						? { data: [said(6, "agent.message"), said(4, "user.message")], next_page: "p2" }
						: { data: [said(1, "user.message")], next_page: null },
			)
			const words = yield* (yield* checkfu).wordsSaid("s1", 6)
			assert.strictEqual(asked.length, 2)
			assert.deepStrictEqual(
				words.map(({ seq, text }) => [seq, text]),
				[
					[4, "words 4"],
					[6, "words 6"],
					[8, "words 8"],
					[9, "words 9"],
				],
			)
		}),
	)
})

describe("a session's tool calls, read oldest first", () => {
	it.effect("stop once CHANGE_EVENTS_READ events are read, and say there were more", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving((_, page) => {
				const first = Number((page ?? "p0").slice(1)) * 100
				return {
					data: Array.from({ length: 100 }, (_unused, at) => event(first + at + 1)),
					next_page: after(page),
				}
			})
			const read = yield* (yield* checkfu).calls("s1")
			assert.strictEqual(read.events.length, CHANGE_EVENTS_READ)
			assert.isTrue(read.more)
			assert.strictEqual(asked.length, CHANGE_EVENTS_READ / 100)
		}),
	)

	it.effect("are all read, and nothing said to be missing, when the host has fewer", () =>
		Effect.gen(function* () {
			const { checkfu, asked } = serving(() => ({ data: [event(1), event(2)], next_page: null }))
			const read = yield* (yield* checkfu).calls("s1")
			assert.strictEqual(read.events.length, 2)
			assert.isFalse(read.more)
			assert.strictEqual(asked.length, 1)
		}),
	)
})
