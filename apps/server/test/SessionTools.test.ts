import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { BotOnHost, Checkfu } from "../src/Checkfu.ts"
import { NOT_LEVEL, withSessionTools } from "../src/SessionTools.ts"

// A bot's conversations are pinned to the agent version they began on: a tool turned off or made
// stricter reaches one going only by being given it. These are the rules for that.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const AGENT = "agent_host_1"
const OWN = "sesn_own"
const THEIRS = "sesn_theirs"
const ASIDE = "sesn_aside"
const CODING = "sesn_coding"
const MORNING = Date.UTC(2026, 11, 14, 8)

/** Ada's bot Max, made on the host, with a chat of Ada's and one of Ben's on host sessions. */
const setUp = (
	options: {
		readonly sync?: (session: string) => Effect.Effect<"synced" | "busy" | "gone", CheckfuError>
		/** whether the host's release has the route that changes a session (by default it has) */
		readonly route?: boolean
		/** how the host answers being told an agent changed (by default, at once) */
		readonly update?: Effect.Effect<void, CheckfuError>
	} = {},
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 2))
	board.people.join(BEN, "Ben", person(BEN, 2))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 3), null)
	board.hosted.made(MAX, { agent: AGENT, vault: "vlt_1", keyDigest: "d1" }, 4)
	board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
	const now = Date.now()
	board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, now))
	board.hosted.attach("chat_00000001", OWN, now)
	board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(BEN, now))
	board.hosted.attach("chat_00000002", THEIRS, now)
	const log: Array<string> = []
	const host: Pick<
		Checkfu,
		"updateBot" | "message" | "carryOn" | "goOnWith" | "syncSession" | "hasRoute"
	> = {
		hasRoute: () => Effect.succeed(options.route ?? true),
		updateBot: () =>
			Effect.andThen(
				options.update ?? Effect.void,
				Effect.sync(() => void log.push("update")),
			),
		message: (session: string) =>
			Effect.sync(() => {
				log.push(`message ${session}`)
				return "asked" as const
			}),
		carryOn: (session: string) => Effect.sync(() => void log.push(`carry on ${session}`)),
		goOnWith: (session: string) => Effect.sync(() => void log.push(`go on ${session}`)),
		syncSession: (session: string, _agent: string, given?: unknown) =>
			(options.sync?.(session) ?? Effect.succeed("synced" as const)).pipe(
				Effect.tap(() =>
					Effect.sync(
						() => void log.push(`sync ${session}${given === "teammate" ? " as a teammate's" : ""}`),
					),
				),
			),
	}
	const { host: guarded, ended } = withSessionTools(board, host)
	const bot: BotOnHost = {
		kiraId: MAX,
		name: "Max",
		instructions: "",
		model: null,
		person: "Ada",
		again: null,
	}
	return { board, log, guarded, ended, bot }
}

describe("a bot's conversations and a change to its agent", () => {
	it.effect("gives one of its person's that somebody else woke the tools a teammate's has", () =>
		Effect.gen(function* () {
			const { board, log, guarded, bot } = setUp()
			yield* TestClock.setTime(MORNING)
			const now = yield* Clock.currentTimeMillis
			board.channels.create({ id: "c1", title: "general" }, person(ADA, now), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${MAX} hello` },
				person(BEN, now),
				"m1",
			)
			const [chat = ""] = board.tasks.wakeNamed(now)
			board.hosted.attach(chat, "sesn_woken", now)
			yield* guarded.updateBot(AGENT, bot)
			assert.include(log, "sync sesn_woken as a teammate's")
			assert.include(log, `sync ${OWN}`)
		}),
	)

	it.effect(
		"gives every session the agent's tools when it changes, a teammate's as a teammate's",
		() =>
			Effect.gen(function* () {
				const { log, guarded, bot } = setUp()
				yield* guarded.updateBot(AGENT, bot)
				assert.sameMembers(log, ["update", `sync ${OWN}`, `sync ${THEIRS} as a teammate's`])
			}),
	)

	it.effect("gives a session the tools before a message that follows a change, once", () =>
		Effect.gen(function* () {
			// a person's session that was never given the change (a restart forgets what was): given it first
			const { log, guarded } = setUp()
			yield* guarded.message(OWN, "Hi")
			yield* guarded.message(OWN, "Again")
			assert.deepStrictEqual(log, [`sync ${OWN}`, `message ${OWN}`, `message ${OWN}`])
		}),
	)

	it.effect(
		"asks for a teammate's session to be brought level as a teammate's, never as the owner's",
		() =>
			Effect.gen(function* () {
				const { log, guarded } = setUp()
				yield* guarded.message(THEIRS, "Hi")
				assert.deepStrictEqual(log, [`sync ${THEIRS} as a teammate's`, `message ${THEIRS}`])
			}),
	)

	it.effect("leaves a coding session the tool servers it was given, whatever agent changes", () =>
		Effect.gen(function* () {
			const { board, log, guarded, ended, bot } = setUp()
			const now = yield* Clock.currentTimeMillis
			board.code.host({ id: "code_1", title: "Fix it", prompt: "Go" }, person(ADA, now), "code_1")
			board.code.attach("code_1", CODING, person(ADA, now), "code_1:run")
			// after its first turn, after an agent was changed, and before its next message
			yield* ended(CODING)
			yield* guarded.updateBot(AGENT, bot)
			yield* guarded.message(CODING, "And that?")
			yield* ended(CODING)
			assert.sameMembers(log, [
				"update",
				`sync ${OWN}`,
				`sync ${THEIRS} as a teammate's`,
				`message ${CODING}`,
			])
		}),
	)

	it.effect("never gives a side question the bot's tools: it only reads to its end", () =>
		Effect.gen(function* () {
			const { board, log, guarded, ended, bot } = setUp()
			const now = yield* Clock.currentTimeMillis
			board.hosted.startChat(
				{ id: "chat_00000003", bot: MAX, text: "What is that?", asideOf: "chat_00000001" },
				person(ADA, now),
			)
			board.hosted.attach("chat_00000003", ASIDE, now, 41)
			yield* ended(ASIDE)
			yield* guarded.message(ASIDE, "And that?")
			yield* guarded.updateBot(AGENT, bot)
			yield* ended(ASIDE)
			assert.notInclude(log, `sync ${ASIDE}`)
			assert.include(log, `sync ${OWN}`)
		}),
	)

	it.effect("sends no message when the session could not be brought level, and says why", () =>
		Effect.gen(function* () {
			const { log, guarded } = setUp({
				sync: () => Effect.fail(new CheckfuError({ status: 502, message: "no answer" })),
			})
			// the host's own failure is tried once more, a moment later
			const trying = yield* Effect.forkChild(Effect.flip(guarded.message(OWN, "Hi")))
			yield* TestClock.adjust("1 second")
			const error = yield* Fiber.join(trying)
			assert.include(error.message, NOT_LEVEL)
			assert.deepStrictEqual(log, [])
		}),
	)

	it.effect(
		"lets a message join a turn that is running, and gives the tools again before the next",
		() =>
			Effect.gen(function* () {
				let running = true
				const { log, guarded } = setUp({
					sync: () => Effect.succeed(running ? "busy" : "synced"),
				})
				yield* guarded.message(OWN, "While it works")
				// the turn ended: the next message finds the session behind, and gives it the tools first
				running = false
				yield* guarded.message(OWN, "After")
				// each message first tries to give the tools: busy the first time, so it joins the turn
				assert.deepStrictEqual(log, [
					`sync ${OWN}`,
					`message ${OWN}`,
					`sync ${OWN}`,
					`message ${OWN}`,
				])
			}),
	)

	it.effect("gives a session that was mid-turn the tools when its turn ends", () =>
		Effect.gen(function* () {
			let running = true
			const { log, guarded, ended, bot } = setUp({
				sync: () => Effect.succeed(running ? "busy" : "synced"),
			})
			// the agent changed while the turn ran: the push finds it busy
			yield* guarded.updateBot(AGENT, bot)
			const own = () => log.filter((line) => line === `sync ${OWN}`).length
			assert.strictEqual(own(), 1)
			// the turn ended: a person who writes no more is not left on the old rule
			running = false
			yield* ended(OWN)
			assert.strictEqual(own(), 2)
			// level now: a second end does nothing
			yield* ended(OWN)
			assert.strictEqual(own(), 2)
		}),
	)

	// a turn that ends at the service's cap, or whose model gives out, is followed by one nobody wrote for
	it.effect("gives one that goes on by itself the tools first, and does not go on without", () =>
		Effect.gen(function* () {
			let answer: "busy" | "refuses" | "synced" = "busy"
			const { log, guarded, bot } = setUp({
				sync: () =>
					Effect.suspend(() =>
						answer === "refuses"
							? Effect.fail(new CheckfuError({ status: 400, message: "no" }))
							: Effect.succeed(answer),
					),
			})
			yield* guarded.updateBot(AGENT, bot)
			answer = "refuses"
			log.length = 0
			yield* Effect.flip(guarded.carryOn(OWN, 1))
			yield* Effect.flip(guarded.goOnWith(OWN, 1, { was: "m", model: "m2" }))
			assert.deepStrictEqual(log, [])
			answer = "synced"
			yield* guarded.carryOn(OWN, 1)
			yield* guarded.goOnWith(OWN, 2, { was: "m", model: "m2" })
			assert.deepStrictEqual(log, [`sync ${OWN}`, `carry on ${OWN}`, `go on ${OWN}`])
		}),
	)

	it.effect("sends the message as it is where the host's release can't change a session", () =>
		Effect.gen(function* () {
			const { log, guarded } = setUp({ route: false })
			yield* guarded.message(OWN, "Hi")
			assert.deepStrictEqual(log, [`message ${OWN}`])
		}),
	)

	it.effect(
		"tries once more at a failure of the host's own or a lost connection, then stops the message",
		() =>
			Effect.gen(function* () {
				let tries = 0
				const flaky = setUp({
					sync: () =>
						Effect.suspend(() =>
							++tries === 1
								? Effect.fail(new CheckfuError({ status: 503, message: "busy host" }))
								: Effect.succeed("synced"),
						),
				})
				const again = yield* Effect.forkChild(flaky.guarded.message(OWN, "Hi"))
				yield* TestClock.adjust("1 second")
				yield* Fiber.join(again)
				assert.strictEqual(tries, 2)
				assert.include(flaky.log, `message ${OWN}`)
				// a refusal that is not the host's own fault is not tried again
				let refused = 0
				const stern = setUp({
					sync: () =>
						Effect.suspend(() => {
							refused += 1
							return Effect.fail(new CheckfuError({ status: 400, message: "no" }))
						}),
				})
				const error = yield* Effect.flip(stern.guarded.message(OWN, "Hi"))
				assert.include(error.message, NOT_LEVEL)
				assert.strictEqual(refused, 1)
			}),
	)

	it.effect("passes on, as the host said it, that its agent is not there any more", () =>
		Effect.gen(function* () {
			const lost = new CheckfuError({
				status: 404,
				message: `Agent ${AGENT} not found.`,
				note: { type: "not_found_error" },
			})
			const { log, guarded } = setUp({ sync: () => Effect.fail(lost) })
			assert.strictEqual(yield* Effect.flip(guarded.message(OWN, "Hi")), lost)
			assert.deepStrictEqual(log, [])
		}),
	)

	it.effect("leaves a session the host no longer has to its own answer", () =>
		Effect.gen(function* () {
			const { log, guarded } = setUp({ sync: () => Effect.succeed("gone") })
			yield* guarded.message(OWN, "Hi")
			assert.deepStrictEqual(log, [`sync ${OWN}`, `message ${OWN}`])
		}),
	)

	it.effect("checks a message sent while the agent is being changed, not only after", () =>
		Effect.gen(function* () {
			const gate = yield* Deferred.make<void>()
			const { log, guarded, bot } = setUp({ update: Deferred.await(gate) })
			// level with the agent as it is
			yield* guarded.message(OWN, "First")
			log.length = 0
			const changing = yield* Effect.forkChild(guarded.updateBot(AGENT, bot))
			yield* Effect.yieldNow
			// in the gap, while the host takes the change: a message is checked, not let by as level
			yield* guarded.message(OWN, "Hi")
			assert.deepStrictEqual(log, [`sync ${OWN}`, `message ${OWN}`])
			yield* Deferred.succeed(gate, undefined)
			yield* Fiber.join(changing)
			// and given again after, for what the change brought
			assert.strictEqual(log[2], "update")
			assert.include(log.slice(3), `sync ${OWN}`)
		}),
	)

	it.effect("holds nothing of a credential: only what the agent holds is passed on", () =>
		Effect.gen(function* () {
			// the wrapper is given a session and an agent, and nothing else of a vault
			const { log, guarded, bot } = setUp()
			yield* guarded.updateBot(AGENT, bot)
			assert.notInclude(JSON.stringify(log), "vlt_1")
		}),
	)
})
