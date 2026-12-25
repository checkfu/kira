import { makeBoard } from "@kira/board/Board"
import { SCRIPT_BOTS_PATH } from "@kira/board/Connect"
import type { AskedReading } from "@kira/board/DoorAsked"
import { APP_URL_HEADER, BOT_KEY_HEADER } from "@kira/board/Handlers"
import { digestOf } from "@kira/board/HookSecret"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { makeScriptRoutes } from "../src/ScriptRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A person's script talks to their bots on a key: to those its person may talk to, once for each
// idempotency key, and not at all from the moment its person turns it off.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const agent = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, FOX, SCRIPT, OTHER] = [agent("a"), agent("b"), agent("c"), agent("d")]
const KEY = `ksk_${"0a".repeat(32)}`
const OTHERS = `ksk_${"0b".repeat(32)}`

const DONE: AskedReading = {
	turn: "ready",
	asks: false,
	said: [{ seq: 4, text: "All is well.", at: null }],
}

/** Ada has Max and two keys; Ben has Fox, which he doesn't share. */
const setUp = Effect.gen(function* () {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name, owner] of [
		[MAX, "Max", ADA],
		[FOX, "Fox", BEN],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(owner, 2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: "vlt", keyDigest: `d_${id}` }, 3)
	}
	board.scriptKeys.make(SCRIPT, "Nightly", yield* digestOf(KEY), person(ADA, 4))
	board.scriptKeys.make(OTHER, "Other", yield* digestOf(OTHERS), person(ADA, 4))
	const read: Array<readonly [string, number]> = []
	const routes = builtOf(
		makeScriptRoutes(board, {
			askedSince: (run, after) =>
				Effect.sync(() => {
					read.push([run, after])
					return DONE
				}),
		}),
	)
	const ask = (
		path: string,
		given: { message?: unknown; key?: string | null; once?: string } = {},
	) =>
		Effect.gen(function* () {
			const { message, key = KEY, once } = given
			const answer = yield* answeredBy(
				routes,
				new Request(`https://kira.internal${SCRIPT_BOTS_PATH}${path}`, {
					headers: {
						[APP_URL_HEADER]: "https://kira.example",
						...(key === null ? {} : { [BOT_KEY_HEADER]: key }),
						...(once === undefined ? {} : { "idempotency-key": once }),
					},
					...(message === undefined ? {} : { method: "POST", body: JSON.stringify({ message }) }),
				}),
			)
			const response = HttpServerResponse.toWeb(Option.getOrThrow(answer))
			return { status: response.status, said: yield* Effect.promise(() => response.json()) }
		})
	return { board, ask, read }
})

describe("a script talking to bots on its key", () => {
	it.effect("lists the bots its person may talk to, and no others", () =>
		Effect.gen(function* () {
			const { ask } = yield* setUp
			const { status, said } = yield* ask("")
			assert.strictEqual(status, 200)
			assert.deepStrictEqual(said, { bots: [{ id: MAX, name: "Max", purpose: "" }] })
			assert.strictEqual((yield* ask("/Fox/messages", { message: "hi" })).status, 404)
		}),
	)

	it.effect("starts one conversation for one idempotency key, marked as from outside", () =>
		Effect.gen(function* () {
			const { board, ask } = yield* setUp
			const first = yield* ask("/Max/messages", { message: "Is it ready?", once: "one" })
			assert.strictEqual(first.status, 200)
			const again = yield* ask("/Max/messages", { message: "Is it ready?", once: "one" })
			assert.deepStrictEqual(again, first)
			assert.lengthOf(board.hosted.chatsOf(ADA), 1)
			assert.strictEqual(first.said.url, `https://kira.example/bots/chats/${first.said.chat}`)
			assert.include(board.hosted.unstarted(5)[0]?.first, "words from outside the team")
			const other = yield* ask("/Max/messages", { message: "Something else", once: "one" })
			assert.deepStrictEqual([other.status, other.said.refused], [409, "IdTaken"])
		}),
	)

	it.effect("reads what the bot said, in its own conversations alone", () =>
		Effect.gen(function* () {
			const { board, ask, read } = yield* setUp
			const { said } = yield* ask("/Max/messages", { message: "Is it ready?" })
			assert.strictEqual((yield* ask(`/chats/${said.chat}`)).said.state, "starting")
			board.hosted.attach(said.chat, "run_1", 5)
			const answer = yield* ask(`/chats/${said.chat}?after=2&wait=50`)
			assert.deepStrictEqual(
				[answer.said.state, answer.said.said, answer.said.position],
				["ready", [{ text: "All is well.", at: null }], "4"],
			)
			assert.deepStrictEqual(read, [["run_1", 2]])
			assert.strictEqual((yield* ask(`/chats/${said.chat}`, { key: OTHERS })).status, 404)
			assert.strictEqual(
				(yield* ask(`/chats/${said.chat}/messages`, { message: "yes", key: OTHERS })).status,
				404,
			)
			assert.strictEqual((yield* ask(`/chats/${said.chat}?wait=51`)).status, 400)
			assert.strictEqual((yield* ask(`/chats/${said.chat}?after=x`)).status, 400)
		}),
	)

	it.effect("opens nothing without a key, with one it doesn't know, paused or disconnected", () =>
		Effect.gen(function* () {
			const { board, ask } = yield* setUp
			for (const key of [null, `ksk_${"0f".repeat(32)}`, `kbt_${"0a".repeat(32)}`]) {
				assert.strictEqual((yield* ask("", { key })).status, 401)
			}
			board.bots.set(SCRIPT, "paused", true, person(ADA, 5))
			assert.deepStrictEqual(
				[(yield* ask("")).status, (yield* ask("/Max/messages", { message: "hi" })).status],
				[403, 403],
			)
			board.bots.set(SCRIPT, "paused", false, person(ADA, 6))
			assert.strictEqual((yield* ask("")).status, 200)
			board.bots.disconnect(SCRIPT, person(ADA, 7))
			assert.strictEqual((yield* ask("")).status, 401)
			assert.lengthOf(board.hosted.chatsOf(ADA), 0)
		}),
	)

	it.effect("says what is wrong with a call it can't read", () =>
		Effect.gen(function* () {
			const { ask } = yield* setUp
			assert.strictEqual((yield* ask("/Max/messages", { message: 7 })).status, 400)
			const spaced = yield* ask("/Max/messages", { message: "hi", once: "two words" })
			assert.deepStrictEqual([spaced.status, spaced.said.refused], [400, "BadInput"])
		}),
	)
})
