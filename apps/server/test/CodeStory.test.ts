import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ASK_WAITS, runIn } from "@kira/board/CodeSessions"
import { makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { RpcTest } from "effect/rpc"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeCodeDeadlines } from "../src/CodeDeadlines.ts"
import { makeRunTending } from "../src/RunTending.ts"
import { Board, Host, Pulse } from "../src/Services.ts"
import { scriptedHost } from "./host.ts"

// One story, end to end, on the server's own pieces and a scripted host: a person asks a bot for
// work in a channel, the bot starts a coding session at the door, the server places it on the
// host and follows it to its end, and what came of it shows where it was asked.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const START = 1_800_000_000_000

describe("a coding session asked for in a channel", () => {
	it.effect(
		"is started by the bot, placed on the host, followed to its end, and answered in the thread",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.people.invite(BEA, person(ADA, 2))
				board.people.join(BEA, "Bea", person(BEA, 3))
				// Ada's bot, which she lets start sessions without asking her each time
				board.bots.connect(CLAUDE, "Claude", person(ADA, 4))
				board.bots.set(CLAUDE, "trusted", true, person(ADA, 5))
				board.bots.set(CLAUDE, "mayStartCode", true, person(ADA, 6))
				board.channels.create({ id: "c1", title: "general" }, person(ADA, 7), "c1")

				const host = scriptedHost()
				const held: Array<Effect.Effect<void>> = []
				let told = 0
				const tend = yield* makeRunTending(host, (start) =>
					Effect.sync(() => void held.push(start)),
				).pipe(
					Effect.provide([
						Layer.succeed(Board, board),
						Layer.succeed(Pulse, { tell: Effect.sync(() => void told++) }),
					]),
				)
				const [clock] = yield* makeCodeDeadlines(Effect.sync(() => void told++)).pipe(
					Effect.provide([Layer.succeed(Board, board), Layer.mock(Host)(host)]),
				)
				if (clock === undefined) {
					throw new Error("no clock")
				}
				const door = makeDoor(board, true)
				const asBot = (at: number): DoorCall => ({
					actor: { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at },
					link: (path) => `https://app.example${path}`,
					newId: (type) => `${type}_1`,
				})
				const api = yield* RpcTest.makeClient(Api).pipe(
					Effect.provide(
						served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true }))),
					),
				)
				const asBea = { headers: { [ACTOR_HEADER]: BEA } }
				const asAda = { headers: { [ACTOR_HEADER]: ADA } }

				// Bea asks in the channel, naming the bot
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: `@${CLAUDE} fix the login bug` },
					person(BEA, START),
					"post:m1",
				)
				// the bot is told it was named, and reads the message
				assert.strictEqual(door.whoami(asBot(START + 1)).mentions, 1)
				const [named] = door.get({ mentions: true }, asBot(START + 2)).mentions?.messages ?? []
				assert.strictEqual(named?.id, "m1")

				// it starts a session for the asking, at the door
				door.act(
					{ command: "CodeStart", input: { prompt: "Fix the login bug", askedIn: "m1" }, key: "s" },
					asBot(START + 3),
				)
				const [waiting] = board.code.list(null, {}, { take: 10 }).entries
				const id = waiting?.id ?? ""
				assert.deepStrictEqual([waiting?.owner, waiting?.askedIn], [ADA, "m1"])
				// nothing is on the host until the server tends the change
				assert.deepStrictEqual(host.asked(), [])

				// the server places it: one run, started with what was asked
				yield* tend
				yield* Effect.forEach(held.splice(0), (start) => start, { discard: true })
				const [run] = host.asked()
				assert.strictEqual(run?.kiraId, id)
				assert.include(run?.text ?? "", "Fix the login bug")
				// read as a page reads it
				const life = Effect.map(api.CodeGet({ id }, asAda), (got) => got.session.life)
				const placed = yield* life
				assert.deepStrictEqual([placed._tag, runIn(placed)], ["Working", run?.run])
				assert.isAbove(told, 0)

				// the thread shows the session under the message that asked for it
				const thread = yield* api.Thread({ homeType: "channel", home: "c1" }, asBea)
				assert.deepStrictEqual(thread.find((message) => message.id === "m1")?.sessions, [id])

				// the agent stops to ask for a yes: the session waits for its person to allow or deny it
				host.moves(run?.run ?? "", {
					turn: "ready",
					said: "Which login page?",
					asks: true,
					at: START + 50 * MINUTE,
				})
				yield* clock.tend(START + HOUR + MINUTE)
				assert.strictEqual((yield* life)._tag, "Waiting")
				assert.deepStrictEqual([host.interrupted, host.ended], [[], []])
				// nobody answered: the next look stops its turn on the host (here the deadline clock's, a
				// day on; the standings clock looks once ASK_WAITS is up), its run is not ended, and the
				// session rests for its person to tell it another way
				const unanswered = ((yield* clock.nextDue(START + HOUR + MINUTE)) ?? 0) + 1
				assert.isAbove(unanswered, START + 50 * MINUTE + ASK_WAITS)
				yield* clock.tend(unanswered)
				assert.strictEqual((yield* life)._tag, "Idle")
				assert.deepStrictEqual([host.interrupted, host.ended], [[run?.run ?? ""], []])

				// the run ends on the host: the session is finished, and the host is not asked to end it
				host.moves(run?.run ?? "", { turn: "ended", said: "Fixed.", asks: false })
				const due = (yield* clock.nextDue(unanswered)) ?? 0
				yield* clock.tend(due + 1)
				assert.strictEqual((yield* life)._tag, "Ended")
				assert.deepStrictEqual(host.ended, [])
				assert.strictEqual(yield* clock.nextDue(due + 1), null)

				// the bot says what came of it, under the message that asked
				door.act(
					{
						command: "MessagePost",
						input: { channel: "general", replyTo: "m1", body: "Fixed the login bug." },
						key: "reply",
					},
					asBot(due + 2),
				)
				const after = yield* api.Thread({ homeType: "channel", home: "c1" }, asBea)
				const reply = after.find((message) => message.parent === "m1")
				assert.deepStrictEqual(
					[reply?.body, reply?.by, reply?.author],
					["Fixed the login bug.", CLAUDE, ADA],
				)
				// and the person who asked has it in their inbox
				const inbox = yield* api.InboxRead(undefined, asBea)
				assert.isTrue(
					inbox.entries.some(
						(entry) => entry.subjectType === "channel" && entry.excerpt === "Fixed the login bug.",
					),
				)
			}),
	)
})
