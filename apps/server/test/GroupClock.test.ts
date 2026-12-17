import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { GROUP_AGAIN_AFTER, makeGroupClock } from "../src/GroupClock.ts"
import { Board, Host } from "../src/Services.ts"
import type { Told } from "../src/ToldWith.ts"

// What a person wrote to a group while a bot answered: sent by the clock once its bots are at rest.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const GROUP = "group_abcdefgh"

/** What the host fails every message with, if it does. */
interface FakeHost {
	fails: number | null
}

/** Max and Sam have both spoken in the group; Max is at work, and Ada has written to Sam. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 2), "https://door")
		board.hosted.made(id, { agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: name }, 3)
	}
	board.botGroups.create({ id: GROUP, title: "Planning", bots: [MAX, SAM] }, person(ADA, 4), "made")
	const chats = [MAX, SAM].map((bot, index) => {
		board.botGroups.say(GROUP, "Hello", person(ADA, 10 + index), bot)
		const chat = board.botGroups.get(GROUP)?.members[index]?.chat ?? ""
		board.hosted.attach(chat, `run_${index + 1}`, 12 + index)
		board.hosted.stood(chat, "idle", 14 + index)
		return chat
	})
	board.hosted.stood(chats[0] ?? "", "working", 20)
	board.botGroups.say(GROUP, "And you?", person(ADA, 21), SAM)
	const sent: Array<{ readonly run: string; readonly text: string; readonly once?: string }> = []
	const host: FakeHost = { fails: null }
	const [clock] = Effect.runSync(
		makeGroupClock(Effect.void).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.mock(Host)({
					words: () => Effect.succeed([]),
					message: (run: string, text: string, _pictures?: unknown, once?: string) =>
						Effect.suspend(() => {
							sent.push({ run, text, ...(once === undefined ? {} : { once }) })
							return host.fails === null
								? Effect.succeed("asked" as const)
								: Effect.fail(new CheckfuError({ status: host.fails, message: "no" }))
						}),
				}),
			]),
		),
	)
	if (clock === undefined) {
		throw new Error("no clock")
	}
	const waiting = () => board.botGroups.view(GROUP, person(ADA, 99)).waiting
	return { board, clock, sent, host, chats, waiting }
}

describe("what waits in a group", () => {
	it.effect("goes once every bot is at rest, and its bot is then at work", () =>
		Effect.gen(function* () {
			const { board, clock, sent, chats, waiting } = setUp()
			assert.strictEqual(yield* clock.nextDue(30), null)
			board.hosted.stood(chats[0] ?? "", "idle", 30)
			assert.strictEqual(yield* clock.nextDue(31), 0)
			yield* clock.tend(31)
			assert.deepStrictEqual(sent, [
				{ run: "run_2", text: "And you?", once: `kira-group-${GROUP}-4` },
			])
			assert.strictEqual(board.hosted.chat(chats[1] ?? "")?.standing, "working")
			assert.deepStrictEqual(waiting(), [])
			assert.strictEqual(yield* clock.nextDue(32), null)
		}),
	)

	it.effect("is sent again under the same name when nobody heard whether it arrived", () =>
		Effect.gen(function* () {
			const { board, clock, sent, host, chats, waiting } = setUp()
			board.hosted.stood(chats[0] ?? "", "idle", 30)
			host.fails = 503
			yield* clock.tend(31)
			assert.deepStrictEqual(
				waiting().map((each) => each._tag),
				["Sending"],
			)
			assert.strictEqual(yield* clock.nextDue(32), 31 + GROUP_AGAIN_AFTER)
			// not before its time
			yield* clock.tend(32)
			assert.strictEqual(sent.length, 1)
			host.fails = null
			yield* clock.tend(31 + GROUP_AGAIN_AFTER)
			assert.strictEqual(sent.length, 2)
			assert.strictEqual(sent[0]?.once, sent[1]?.once)
			assert.deepStrictEqual(waiting(), [])
		}),
	)

	it.effect("waits again when the host turns it away", () =>
		Effect.gen(function* () {
			const { board, clock, host, chats, waiting } = setUp()
			board.hosted.stood(chats[0] ?? "", "idle", 30)
			host.fails = 400
			yield* clock.tend(31)
			assert.deepStrictEqual(
				waiting().map((each) => [each.text, each._tag]),
				[["And you?", "Waiting"]],
			)
		}),
	)
})

// A conversation the person already had with a bot, kept as its lane when the group was made,
// hears of the group beside the first words sent to it in the group, though they waited.

describe("a chat kept at the group's making", () => {
	it.effect("is told of the group beside the first words that waited for it", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			for (const [id, name] of [
				[MAX, "Max"],
				[SAM, "Sam"],
			] as const) {
				board.hosted.make(
					{ id, name, emoji: "🦊", instructions: "" },
					person(ADA, 2),
					"https://door",
				)
				board.hosted.made(id, { agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: name }, 3)
			}
			const kept = `chat_${"1".repeat(32)}`
			board.hosted.startChat({ id: kept, bot: MAX, text: "Hello" }, person(ADA, 4))
			board.hosted.attach(kept, "run_kept", 5)
			board.hosted.stood(kept, "idle", 6)
			board.botGroups.create(
				{ id: GROUP, title: "Planning", bots: [MAX, SAM], chats: [kept] },
				person(ADA, 7),
				"made",
			)
			// Sam answers first, in a lane of its own; words for Max wait behind them
			const toSam = board.botGroups.say(GROUP, `@${SAM} your view?`, person(ADA, 10), SAM)
			if (toSam._tag === "Start") {
				board.hosted.attach(toSam.chat, "run_sam", 11)
				board.hosted.stood(toSam.chat, "working", 12)
			}
			assert.strictEqual(
				board.botGroups.say(GROUP, "Plan the week", person(ADA, 13), MAX)._tag,
				"Waits",
			)
			const sent: Array<{ readonly run: string; readonly text: string }> = []
			const beside: Array<ReadonlyArray<Told>> = []
			const [clock] = yield* makeGroupClock(Effect.void).pipe(
				Effect.provide([
					Layer.succeed(Board, board),
					Layer.mock(Host)({
						words: () => Effect.succeed([]),
						message: (
							run: string,
							text: string,
							_pictures?: unknown,
							_once?: unknown,
							_mode?: unknown,
							_sent?: unknown,
							notes: ReadonlyArray<Told> = [],
						) =>
							Effect.sync(() => {
								sent.push({ run, text })
								beside.push(notes)
								return "asked" as const
							}),
					}),
				]),
			)
			if (clock === undefined) {
				throw new Error("no clock")
			}
			if (toSam._tag === "Start") {
				board.hosted.stood(toSam.chat, "idle", 14)
			}
			yield* clock.tend(15)
			assert.deepStrictEqual(sent, [{ run: "run_kept", text: "Plan the week" }])
			// the group first, in the board's words; nothing else to tell, as nobody said anything yet
			const [first] = beside[0] ?? []
			assert.strictEqual(first?._tag, "InGroup")
			assert.include(
				first?._tag === "InGroup" ? first.text : "",
				'in the group conversation "Planning"',
			)
			assert.strictEqual(beside[0]?.length, 1)
		}),
	)
})
