import type { CodeEvent, CodeFeedItem } from "@kira/board/CodeFeed"
import { PLAN_TOOL } from "@kira/board/CodeFeed"
import { REVIEW_TOOL } from "@kira/board/CodeReviews"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"

import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Requests from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { CheckfuError } from "../src/Checkfu.ts"
import { boardHears, CODE_FEED, feedAnswer, feedOf } from "../src/Feeds.ts"
import type { FeedGate } from "../src/Feeds.ts"
import { GateUnanswered } from "../src/FileGate.ts"

// KIR-559. A run's feed goes from the host to the page without passing through the workspace, which
// says who may follow it and is told only what it acts on.

const ADA = "ada@example.com"
const SESSION = "code_a"
const NOW = Date.parse("2026-01-01T00:10:00Z")
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()

const eventOf = (seq: number, type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: ago(1),
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})
const item = (event: CodeEvent): CodeFeedItem => ({ _tag: "Event", event })

/** A workspace that says yes, and keeps what it was told. */
const workspace = (more: Partial<FeedGate<GateUnanswered, never>> = {}) => {
	const told: Array<string> = []
	const gate: FeedGate<GateUnanswered, never> = {
		following: () => Effect.succeed({ ok: true, value: { run: "cf_1" } }),
		heard: (id, run, event) => Effect.sync(() => void told.push(`${id} ${run} ${event.id}`)),
		gone: (id) => Effect.sync(() => void told.push(`${id} gone`)),
		...more,
	}
	return { gate, told }
}

const asked = (
	gate: FeedGate<GateUnanswered, never>,
	follow: (run: string, after: number) => Stream.Stream<CodeFeedItem, CheckfuError>,
	path = `/api/code/sessions/${SESSION}/feed`,
	headers: Readonly<Record<string, string>> = { [ACTOR_HEADER]: ADA },
) =>
	feedAnswer(CODE_FEED, gate, follow, SESSION).pipe(
		Effect.provideService(
			HttpServerRequest,
			Requests.fromWeb(new Request(`http://kira${path}`, { headers })),
		),
	)
/** The ids a page read, in order, and whether the feed ended by saying it broke. */
const readOf = (response: HttpServerResponse.HttpServerResponse) =>
	Effect.map(
		Effect.promise(() => HttpServerResponse.toWeb(response).text()),
		(text) => ({
			ids: [...text.matchAll(/^id: (\d+)$/gmu)].map(([, id]) => Number(id)),
			broke: /^event: Broke$/mu.test(text),
		}),
	)

describe("a run's feed", () => {
	it("is told to the workspace only where it acts on it", () => {
		const hears = (type: string, more: Partial<CodeEvent> = {}) =>
			boardHears(eventOf(1, type, more), NOW)
		assert.deepStrictEqual(
			{
				over: hears("session.status_terminated", { at: ago(9000) }),
				works: hears("session.status_running"),
				rests: hears("session.status_idle", { text: "end_turn" }),
				plan: hears("agent.custom_tool_use", { tool: PLAN_TOOL, at: ago(9000) }),
				review: hears("agent.custom_tool_use", { tool: REVIEW_TOOL, at: ago(9000) }),
				// a page that opens replays the run: how it stood then says nothing of now
				rested: hears("session.status_idle", { at: ago(61) }),
				noTime: hears("session.status_running", { at: "soon" }),
				// a turn the host ended at its cap may be carried on
				capped: hears("session.status_idle", { text: "retries_exhausted" }),
				says: hears("agent.message", { text: "Done" }),
				calls: hears("agent.tool_use", { tool: "bash" }),
			},
			{
				over: true,
				works: true,
				rests: true,
				plan: true,
				review: true,
				rested: false,
				noTime: false,
				capped: false,
				says: false,
				calls: false,
			},
		)
	})

	it.effect(
		"reaches the page whole, from after what it has, with the workspace told on the way",
		() =>
			Effect.gen(function* () {
				const { gate, told } = workspace()
				const from: Array<string> = []
				const response = yield* asked(
					gate,
					(run, after) => {
						from.push(`${run} ${after}`)
						return Stream.fromIterable<CodeFeedItem>([
							item(eventOf(5, "session.status_terminated")),
							{ _tag: "Preview", id: "e6", text: "Do" },
							item(eventOf(6, "agent.message", { text: "Done" })),
						])
					},
					`/api/code/sessions/${SESSION}/feed?after=4`,
				)
				assert.deepStrictEqual(yield* readOf(response), { ids: [5, 6], broke: false })
				assert.deepStrictEqual(from, ["cf_1 4"])
				assert.deepStrictEqual(told, [`${SESSION} cf_1 e5`])
			}),
	)

	it.effect(
		"ends before an event the workspace could not be told, so the page asks for it again",
		() =>
			Effect.gen(function* () {
				const { gate } = workspace({
					heard: () => Effect.fail(new GateUnanswered({ cause: "restarting" })),
				})
				const response = yield* asked(gate, () =>
					Stream.make(
						item(eventOf(1, "agent.message")),
						item(eventOf(2, "session.status_terminated")),
						item(eventOf(3, "agent.message")),
					),
				)
				assert.deepStrictEqual(yield* readOf(response), { ids: [1], broke: true })
			}),
	)

	it.effect(
		"tells the workspace when the host no longer has the run, not when it is only down",
		() =>
			Effect.gen(function* () {
				const { gate, told } = workspace()
				const failing = (status: number) =>
					Effect.flatMap(
						asked(gate, () => Stream.fail(new CheckfuError({ status, message: "no" }))),
						readOf,
					)
				assert.isTrue((yield* failing(503)).broke)
				assert.deepStrictEqual(told, [])
				assert.isTrue((yield* failing(404)).broke)
				assert.deepStrictEqual(told, [`${SESSION} gone`])
			}),
	)

	it.effect("asks the host nothing for who may not follow it, nor while there is no run", () =>
		Effect.gen(function* () {
			const never = () => Stream.die("the host was asked")
			const signedOut = yield* Effect.flip(asked(workspace().gate, never, undefined, {}))
			assert.include(signedOut, { _tag: "Answered", status: 401 })
			const refused = yield* Effect.flip(
				asked(
					workspace({
						following: () => Effect.succeed({ ok: false, status: 404, message: "No such session" }),
					}).gate,
					never,
				),
			)
			assert.include(refused, { _tag: "Answered", status: 404 })
			const none = yield* asked(
				workspace({ following: () => Effect.succeed({ ok: true, value: { run: null } }) }).gate,
				never,
			)
			assert.deepStrictEqual(yield* readOf(none), { ids: [], broke: false })
			// one from before it could be asked: whoever asked goes to it instead
			const older = yield* Effect.flip(
				asked(
					workspace({ following: () => Effect.fail(new GateUnanswered({ cause: "no method" })) })
						.gate,
					never,
				),
			)
			assert.strictEqual(older._tag, "GateUnanswered")
		}),
	)

	it("is known by its path: a session's, or a chat's with a bot", () => {
		const of = (path: string, method = "GET") => feedOf(path, method)
		assert.deepInclude(of("/api/code/sessions/code_a/feed"), {
			value: { of: "code", id: "code_a" },
		})
		assert.deepInclude(of("/api/bots/chats/chat_abcdefgh/feed"), {
			value: { of: "chat", id: "chat_abcdefgh" },
		})
		assert.strictEqual(of("/api/code/sessions/code_a/feed", "POST")._tag, "None")
		assert.strictEqual(of("/api/code/sessions/code_a/feedback")._tag, "None")
	})
})
