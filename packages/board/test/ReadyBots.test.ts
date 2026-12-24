import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { FIRST_BOT, READY_BOTS } from "../src/ReadyBots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The bots kira has ready: offered with teammates' templates, and a copy is its person's own, with
// what it does on its own turned off.

const BEA = "bea@example.com"
const AS_BEA = { headers: { [ACTOR_HEADER]: BEA } }
const idOf = (at: number) => `agent_${String(at).padStart(31, "0")}f`

const beas = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	return board
}

describe("the bots kira has ready", () => {
	it.effect("are offered in a workspace where nobody has offered one", () => {
		const board = beas()
		return Effect.gen(function* () {
			const client = yield* RpcTest.makeClient(Api)
			const offered = yield* client.BotTemplates(undefined, AS_BEA)
			assert.deepStrictEqual(
				offered.map(({ name, ready }) => [name, ready]),
				READY_BOTS.map(({ name }) => [name, true]),
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true })))),
		)
	})

	it("are each copied whole, with their schedules and watches off", () => {
		const board = beas()
		for (const [at, ready] of READY_BOTS.entries()) {
			const id = idOf(at)
			const { bot } = board.copyBot(ready.id, id, "Europe/Paris", person(BEA, 10 + at), null)
			assert.strictEqual(bot.instructions, ready.instructions)
			assert.strictEqual(board.hosted.get(id)?.purpose, ready.purpose)
			const schedules = board.automations.ofBot(id, 20)
			assert.deepStrictEqual(
				schedules.map(({ on, prompt }) => [on, prompt]),
				ready.tasks.map(({ prompt }) => [false, prompt]),
			)
			assert.deepStrictEqual(
				board.watches.of(id, BEA).map(({ paused, prompt, event }) => [paused, prompt, event]),
				ready.watches.map(({ prompt, event }) => [true, prompt, event ?? null]),
			)
		}
	})

	it.effect("make a first bot once, however often it is asked for", () => {
		const board = beas()
		return Effect.gen(function* () {
			const client = yield* RpcTest.makeClient(Api)
			const ask = (at: number) =>
				client.HostedBotCopy({ from: FIRST_BOT, id: idOf(at), zone: "UTC", first: true }, AS_BEA)
			const one = yield* ask(1)
			const two = yield* ask(2)
			assert.strictEqual(two.bot.id, one.bot.id)
			assert.lengthOf(board.hosted.of(BEA), 1)
			// one who retired it is not given another
			board.disconnectBot(one.bot.id, person(BEA, 9))
			const error = yield* Effect.flip(ask(3))
			assert.strictEqual(error._tag, "Refused")
			assert.lengthOf(board.hosted.of(BEA), 0)
		}).pipe(
			Effect.scoped,
			Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true })))),
		)
	})
})
