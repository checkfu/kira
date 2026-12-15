import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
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

/** Ada's bot Max, made on the host, with a chat of Ada's and one of Ben's on host sessions. */
const setUp = (
	options: {
		readonly sync?: (session: string) => Effect.Effect<"synced" | "busy", CheckfuError>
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
	const host: Pick<Checkfu, "updateBot" | "message" | "syncSession"> = {
		updateBot: () => Effect.sync(() => void log.push("update")),
		message: (session: string) =>
			Effect.sync(() => {
				log.push(`message ${session}`)
				return "asked" as const
			}),
		syncSession: (session: string) =>
			(options.sync?.(session) ?? Effect.succeed("synced" as const)).pipe(
				Effect.tap(() => Effect.sync(() => void log.push(`sync ${session}`))),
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
	it.effect(
		"gives the person's own sessions the agent's tools when it changes, a teammate's none",
		() =>
			Effect.gen(function* () {
				const { log, guarded, bot } = setUp()
				yield* guarded.updateBot(AGENT, bot)
				assert.deepStrictEqual(log, ["update", `sync ${OWN}`])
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

	it.effect("never gives a teammate's session the owner's tools: its message goes as it is", () =>
		Effect.gen(function* () {
			const { log, guarded } = setUp()
			yield* guarded.message(THEIRS, "Hi")
			assert.deepStrictEqual(log, [`message ${THEIRS}`])
		}),
	)

	it.effect("sends no message when the session could not be brought level, and says why", () =>
		Effect.gen(function* () {
			const { log, guarded } = setUp({
				sync: () => Effect.fail(new CheckfuError({ status: 502, message: "no answer" })),
			})
			const error = yield* Effect.flip(guarded.message(OWN, "Hi"))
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

	it.effect(
		"gives a session that was mid-turn the tools when its turn ends, a teammate's none",
		() =>
			Effect.gen(function* () {
				let running = true
				const { log, guarded, ended, bot } = setUp({
					sync: () => Effect.succeed(running ? "busy" : "synced"),
				})
				// the agent changed while the turn ran: the push finds it busy
				yield* guarded.updateBot(AGENT, bot)
				assert.deepStrictEqual(log, ["update", `sync ${OWN}`])
				// the turn ended: a person who writes no more is not left on the old rule
				running = false
				yield* ended(OWN)
				yield* ended(THEIRS)
				assert.deepStrictEqual(log, ["update", `sync ${OWN}`, `sync ${OWN}`])
				// level now: a second end does nothing
				yield* ended(OWN)
				assert.strictEqual(log.length, 3)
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
