import { makeBoard } from "@kira/board/Board"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { CheckfuError } from "../src/Checkfu.ts"
import { makeFeedOpening } from "../src/CodeFeedGate.ts"
import { feedMatters } from "../src/CodeFeedKeeping.ts"
import { GateUnanswered } from "../src/FileGate.ts"
import type { Decided } from "../src/FileGate.ts"
import { feedKinds, makeFeedRoutes } from "../src/FeedRoutes.ts"
import { chatFeedMatters } from "../src/BotFeedKeeping.ts"
import type { FeedGate } from "../src/FeedRoutes.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const SESSION = "code_a"

const event = (seq: number, type: string, tool: string | null = null): CodeFeedItem => ({
	_tag: "Event",
	event: {
		seq,
		id: `e${seq}`,
		type,
		at: "2026-01-01T00:00:00Z",
		text: "",
		tool,
		toolId: null,
		kind: null,
		isError: false,
		tokens: 0,
	},
})
const preview = (id: string): CodeFeedItem => ({ _tag: "Preview", id, text: "Wor" })

/** A gate that says what it was asked, and answers as a test sets it. */
const gateOf = (opened: Decided<{ readonly run: string | null; readonly own?: boolean }>) => {
	const asked: Array<string> = []
	const gate: FeedGate = {
		opening: (id, caller) =>
			Effect.sync(() => {
				asked.push(`opening ${id} ${caller}`)
				return opened
			}),
		saw: (id, item) =>
			Effect.sync(
				() => void asked.push(`saw ${id} ${item._tag === "Event" ? item.event.type : "?"}`),
			),
		gone: (id) => Effect.sync(() => void asked.push(`gone ${id}`)),
	}
	return { gate, asked }
}

/** The feeds' routes with a gate for the sessions' and none for the chats'. */
const sessionsOf = (gate: FeedGate, host: Parameters<typeof makeFeedRoutes>[1]) =>
	makeFeedRoutes(feedKinds(gate, gateOf({ ok: true, value: { run: null } }).gate), host)

const get = (
	routes: {
		readonly route: (
			path: string,
			method: string,
		) => Option.Option<
			Effect.Effect<
				HttpServerResponse.HttpServerResponse,
				never,
				HttpServerRequest.HttpServerRequest
			>
		>
	},
	path: string,
	as: string | undefined,
) =>
	Option.getOrThrow(routes.route(new URL(path, "http://kira").pathname, "GET")).pipe(
		Effect.provideService(
			HttpServerRequest.HttpServerRequest,
			HttpServerRequest.fromWeb(
				new Request(`http://kira${path}`, {
					headers: as === undefined ? {} : { [ACTOR_HEADER]: as },
				}),
			),
		),
		Effect.flatMap((response) =>
			// on the test's own clock, as its body is read
			Effect.flatMap(Effect.context<never>(), (context) =>
				Effect.promise(async () => ({
					status: response.status,
					text: await HttpServerResponse.toWeb(response, { context }).text(),
				})),
			),
		),
	)

describe("a session's feed, followed by the server's Worker", () => {
	it.effect("asks the workspace once, and tells it only of the items it keeps", () =>
		Effect.gen(function* () {
			const { gate, asked } = gateOf({ ok: true, value: { run: "cf_1" } })
			const followed: Array<string> = []
			const routes = sessionsOf(gate, {
				follow: (run, after, thoughts) => {
					followed.push(`${run} after ${after}${thoughts ? " with thoughts" : ""}`)
					return Stream.fromIterable([
						event(1, "agent.message"),
						preview("e2"),
						event(3, "session.status_running"),
						...Array.from({ length: 40 }, (_, at) => event(4 + at, "agent.message")),
						event(50, "agent.custom_tool_use", "update_plan"),
						event(51, "session.status_idle"),
						event(52, "session.status_terminated"),
					])
				},
			})
			const answer = yield* get(
				routes,
				`/api/code/sessions/${SESSION}/feed?thoughts=1&after=7`,
				ADA,
			)
			assert.strictEqual(answer.status, 200)
			assert.include(answer.text, "e51")
			assert.deepStrictEqual(followed, ["cf_1 after 7 with thoughts"])
			// one asking, then only the three that say something the board keeps
			assert.deepStrictEqual(asked, [
				`opening ${SESSION} ${ADA}`,
				`saw ${SESSION} session.status_running`,
				`saw ${SESSION} agent.custom_tool_use`,
				`saw ${SESSION} session.status_idle`,
				`saw ${SESSION} session.status_terminated`,
			])
		}),
	)

	it.effect(
		"tells the workspace when the host no longer has the run, and the feed says it broke",
		() =>
			Effect.gen(function* () {
				const { gate, asked } = gateOf({ ok: true, value: { run: "cf_1" } })
				const routes = sessionsOf(gate, {
					follow: () => Stream.fail(new CheckfuError({ status: 404, message: "gone" })),
				})
				const answer = yield* get(routes, `/api/code/sessions/${SESSION}/feed`, ADA)
				assert.include(answer.text, "Broke")
				assert.deepStrictEqual(asked, [`opening ${SESSION} ${ADA}`, `gone ${SESSION}`])
			}),
	)

	it.effect("does not tell it of a host that is only down", () =>
		Effect.gen(function* () {
			const { gate, asked } = gateOf({ ok: true, value: { run: "cf_1" } })
			const routes = sessionsOf(gate, {
				follow: () => Stream.fail(new CheckfuError({ status: 503, message: "down" })),
			})
			yield* get(routes, `/api/code/sessions/${SESSION}/feed`, ADA)
			assert.deepStrictEqual(asked, [`opening ${SESSION} ${ADA}`])
		}),
	)

	/** A run that says a word, and another six seconds after each. */
	const slowly = (words: number) =>
		Stream.fromIterable(Array.from({ length: words }, (_, at) => at + 1)).pipe(
			Stream.mapEffect((seq) =>
				Effect.as(
					seq === 1 ? Effect.void : TestClock.adjust("6 seconds"),
					event(seq, "agent.message"),
				),
			),
		)

	it.effect("ends while it is open, once the one who follows it may not any more", () =>
		Effect.gen(function* () {
			const { gate } = gateOf({ ok: true, value: { run: "cf_1" } })
			let left = 2
			const routes = sessionsOf(
				{
					...gate,
					opening: (id, caller) => {
						left -= 1
						return left < 0
							? Effect.succeed({ ok: false, status: 403, message: "Join the workspace first" })
							: gate.opening(id, caller)
					},
				},
				{ follow: () => slowly(5) },
			)
			const answer = yield* get(routes, `/api/code/sessions/${SESSION}/feed`, ADA)
			assert.strictEqual(answer.status, 200)
			// asked as it opened, and again before the second word: the no came before the third
			assert.include(answer.text, `"e2"`)
			assert.notInclude(answer.text, `"e3"`)
			assert.notInclude(answer.text, "Broke")
		}),
	)

	it.effect("goes on for whoever still may, and breaks where the workspace can't be asked", () =>
		Effect.gen(function* () {
			const { gate, asked } = gateOf({ ok: true, value: { run: "cf_1" } })
			const path = `/api/code/sessions/${SESSION}/feed`
			const whole = yield* get(sessionsOf(gate, { follow: () => slowly(3) }), path, ADA)
			assert.include(whole.text, `"e3"`)
			assert.lengthOf(asked, 3)
			let isFirst = true
			const deaf: FeedGate = {
				...gate,
				opening: (id, caller) => {
					const answers = isFirst
						? gate.opening(id, caller)
						: Effect.fail(new GateUnanswered({ cause: "asleep" }))
					isFirst = false
					return answers
				},
			}
			const broken = yield* get(sessionsOf(deaf, { follow: () => slowly(3) }), path, ADA)
			assert.include(broken.text, `"e1"`)
			assert.notInclude(broken.text, `"e2"`)
			// its page asks again after a break: ended alone, one read to its end would be taken as whole
			assert.include(broken.text, "Broke")
		}),
	)

	it.effect("follows nothing for a session with no run, and refuses one who is not signed in", () =>
		Effect.gen(function* () {
			const none = gateOf({ ok: true, value: { run: null } })
			const hostAsked: Array<string> = []
			const routes = sessionsOf(none.gate, {
				follow: (run) => {
					hostAsked.push(run)
					return Stream.empty
				},
			})
			const empty = yield* get(routes, `/api/code/sessions/${SESSION}/feed`, ADA)
			assert.deepStrictEqual([empty.status, empty.text, hostAsked], [200, "", []])
			const signedOut = yield* get(routes, `/api/code/sessions/${SESSION}/feed`, undefined)
			assert.strictEqual(signedOut.status, 401)
			assert.deepStrictEqual(none.asked, [`opening ${SESSION} ${ADA}`])
		}),
	)

	it.effect("answers as the workspace refuses, and in words when it can't be asked", () =>
		Effect.gen(function* () {
			const refused = gateOf({ ok: false, status: 404, message: "No such session" })
			const routes = sessionsOf(refused.gate, { follow: () => Stream.empty })
			const answer = yield* get(routes, `/api/code/sessions/${SESSION}/feed`, ADA)
			assert.deepStrictEqual(
				[answer.status, JSON.parse(answer.text)],
				[404, { error: "No such session" }],
			)
			// a workspace from before it could be asked this: a word, not the feed from another way
			const deaf = sessionsOf(
				{
					opening: () => Effect.fail(new GateUnanswered({ cause: "asleep" })),
					saw: () => Effect.void,
					gone: () => Effect.void,
				},
				{ follow: () => Stream.empty },
			)
			const waiting = yield* get(deaf, `/api/code/sessions/${SESSION}/feed`, ADA)
			assert.strictEqual(waiting.status, 503)
			assert.include(waiting.text, "being updated")
		}),
	)

	it.effect(
		"follows a bot chat's feed through its own gate, telling it only of how the bot stands",
		() =>
			Effect.gen(function* () {
				const chats = gateOf({ ok: true, value: { run: "sesn_1" } })
				const routes = makeFeedRoutes(
					feedKinds(gateOf({ ok: true, value: { run: null } }).gate, chats.gate),
					{
						follow: () =>
							Stream.fromIterable([
								event(1, "agent.message"),
								event(2, "agent.custom_tool_use", "update_plan"),
								event(3, "session.status_idle"),
								event(4, "session.status_terminated"),
							]),
					},
				)
				const answer = yield* get(routes, "/api/bots/chats/chat_00000001/feed", ADA)
				assert.strictEqual(answer.status, 200)
				assert.deepStrictEqual(chats.asked, [
					`opening chat_00000001 ${ADA}`,
					"saw chat_00000001 session.status_idle",
				])
			}),
	)

	it("keeps of a chat's feed only how its bot stands", () => {
		assert.isFalse(chatFeedMatters(preview("e1")))
		assert.isFalse(chatFeedMatters(event(1, "agent.custom_tool_use", "update_plan")))
		assert.isTrue(chatFeedMatters(event(2, "session.status_idle")))
	})

	it("leaves other paths and methods alone", () => {
		const routes = sessionsOf(gateOf({ ok: true, value: { run: null } }).gate, {
			follow: () => Stream.empty,
		})
		assert.isTrue(Option.isNone(routes.route(`/api/code/sessions/${SESSION}/messages`, "GET")))
		assert.isTrue(Option.isNone(routes.route(`/api/code/sessions/${SESSION}/feed`, "POST")))
	})
})

describe("what an agent asks, in its session's feed", () => {
	const asks: CodeFeedItem = {
		_tag: "Event",
		event: {
			seq: 1,
			id: "e1",
			type: "agent.tool_use",
			at: "2026-01-01T00:00:00Z",
			text: "deploy --token [hidden]",
			tool: "Terminal",
			toolId: "t1",
			kind: "execute",
			isError: false,
			tokens: 0,
			gate: "asked",
			ask: {
				id: "1",
				choices: [],
				whole: { title: "Terminal", input: "deploy --token hunter22" },
			},
		},
	}
	const read = (opened: { readonly run: string; readonly own?: boolean }) =>
		get(
			sessionsOf(gateOf({ ok: true, value: opened }).gate, { follow: () => Stream.make(asks) }),
			`/api/code/sessions/${SESSION}/feed`,
			ADA,
		)

	it.effect("is sent whole to its person, and to anyone else without what may be a secret", () =>
		Effect.gen(function* () {
			assert.include((yield* read({ run: "machine:a", own: true })).text, "hunter22")
			// a workspace from before it could say whose it is counts as another's
			const others = [
				yield* read({ run: "machine:a", own: false }),
				yield* read({ run: "machine:a" }),
			]
			for (const { text } of others) {
				assert.include(text, "deploy --token [hidden]")
				assert.notInclude(text, "hunter22")
			}
		}),
	)
})

describe("what the workspace decides of a feed", () => {
	const setUp = () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.code.host(
			{ id: SESSION, title: "Go", prompt: "Build it", project: null, model: "m" },
			person(ADA, 2),
			"k1",
		)
		return { board, opening: makeFeedOpening(board) }
	}

	it.effect("names the run to a member, and nothing before it has one", () =>
		Effect.gen(function* () {
			const { board, opening } = setUp()
			assert.deepStrictEqual(yield* opening(SESSION, ADA), {
				ok: true,
				value: { run: null, own: true },
			})
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			assert.deepStrictEqual(yield* opening(SESSION, ADA), {
				ok: true,
				value: { run: "cf_1", own: true },
			})
			board.people.invite(BOB, person(ADA, 4))
			board.people.join(BOB, "Bob", person(BOB, 5))
			assert.deepStrictEqual(yield* opening(SESSION, BOB), {
				ok: true,
				value: { run: "cf_1", own: false },
			})
		}),
	)

	it.effect(
		"follows nothing once the host has lost the run, and refuses a stranger or a session that is not",
		() =>
			Effect.gen(function* () {
				const { board, opening } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				board.code.finished(SESSION, 4, "failed")
				assert.deepStrictEqual(yield* opening(SESSION, ADA), {
					ok: true,
					value: { run: null, own: true },
				})
				const stranger = yield* opening(SESSION, "eve@example.com")
				assert.isFalse(stranger.ok)
				const missing = yield* opening("code_none", ADA)
				assert.deepStrictEqual(missing, { ok: false, status: 404, message: "No such session" })
			}),
	)

	it("keeps only the items that say something", () => {
		assert.isFalse(feedMatters(preview("e1")))
		assert.isFalse(feedMatters(event(1, "agent.message")))
		assert.isTrue(feedMatters(event(2, "session.status_terminated")))
		assert.isTrue(feedMatters(event(3, "session.status_idle")))
		assert.isTrue(feedMatters(event(4, "agent.custom_tool_use", "update_plan")))
	})
})
