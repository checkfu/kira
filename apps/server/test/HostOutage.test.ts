import { makeBoard } from "@kira/board/Board"
import { actorOf } from "@kira/board/Bots"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { Checkfu } from "../src/Checkfu.ts"
import { LATE_AFTER } from "../src/CodeLateStarts.ts"
import type { Alarm } from "../src/Scheduler.ts"
import { Board, Host, Pulse } from "../src/Services.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import { NO_BACKUPS, NO_PUSHES, NO_THUMBS } from "./Backups.ts"

// The agent service away, with work on it. What cannot be done is tried again in a minute, not each
// second: a workspace that rang every second would never sleep, and would crowd the service as it
// came back.

const ADA = "ada@example.com"
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const START = 1_800_000_000_000
const away = () => Effect.fail(new CheckfuError({ status: 503, message: "away" }))

/** When the alarm rings next; null while nothing asked. */
interface Rings {
	at: number | null
}

/** A board whose alarm rings as the platform rings it, with this host and this bucket. */
const workspace = (host: Partial<Checkfu>, erase: () => Effect.Effect<boolean>) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		const alarm: Rings = { at: null }
		const held: Alarm = {
			get: Effect.sync(() => alarm.at),
			set: (at) => Effect.sync(() => void (alarm.at = at)),
			clear: Effect.sync(() => void (alarm.at = null)),
		}
		const { scheduler } = yield* makeWorkspaceClocks({
			backups: NO_BACKUPS,
			pushes: NO_PUSHES,
			files: NO_PUSHES,
			gitHub: [],
			pictures: NO_PUSHES,
			machines: NO_PUSHES,
			machineActs: NO_PUSHES,
			resumes: NO_PUSHES,
			thumbs: NO_THUMBS,
			erase,
			storage: {
				get: () => Promise.resolve(undefined),
				put: () => Promise.resolve(),
				delete: () => Promise.resolve(true),
			},
			alarm: held,
			runner: yield* makeAutomationRunner().pipe(Effect.provideService(Board, board)),
			settle: Effect.void,
			later: (work) => work,
		}).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.succeed(Pulse, { tell: Effect.void }),
				Layer.mock(Host)(host),
			]),
		)
		/** Lets this long pass, and answers how often the alarm rang. */
		const passes = (ms: number) =>
			Effect.gen(function* () {
				const now = yield* Effect.clockWith((clock) => clock.currentTimeMillis)
				let rings = 0
				yield* scheduler.wake
				while (alarm.at !== null && alarm.at <= now + ms) {
					yield* TestClock.setTime(Math.max(alarm.at, now))
					alarm.at = null
					rings += 1
					yield* scheduler.ring
				}
				yield* TestClock.setTime(now + ms)
				return rings
			})
		const session = (id: string, archived = false) => {
			board.code.host({ id, title: "Go", prompt: "Build it" }, person(ADA, START), `${id}:made`)
			return {
				starts: () => board.code.attach(id, `run_${id}`, person(ADA, START), `${id}:run`),
				fails: () => {
					board.code.fail(id, "unreachable", person(ADA, START), `${id}:failed`)
					if (archived) {
						board.code.edit(id, "archived", false, true, person(ADA, START), `${id}:archived`)
					}
				},
			}
		}
		return { board, passes, session }
	})

describe("with the agent service away", () => {
	it.effect("a live session has the alarm ring about once a minute", () =>
		Effect.gen(function* () {
			let asked = 0
			const { passes, session } = yield* workspace(
				{
					latest: () =>
						Effect.suspend(() => {
							asked += 1
							return away()
						}),
				},
				() => Effect.succeed(true),
			)
			session("code_a").starts()
			yield* TestClock.setTime(START + MINUTE)
			assert.isAtMost(yield* passes(MINUTE - 1), 2)
			assert.isAtMost(asked, 2)
		}),
	)

	it.effect("a session past its deadline has it ring about once a minute", () =>
		Effect.gen(function* () {
			const { passes, session } = yield* workspace({ latest: away, end: away }, () =>
				Effect.succeed(true),
			)
			session("code_a").starts()
			yield* TestClock.setTime(START + DAY)
			assert.isAtMost(yield* passes(MINUTE - 1), 2)
		}),
	)

	it.effect("a file that cannot be deleted has it ring about once a minute", () =>
		Effect.gen(function* () {
			let tried = 0
			const { board, passes } = yield* workspace({}, () =>
				Effect.sync(() => {
					tried += 1
					return false
				}),
			)
			board.code.holdFile(
				{ session: "code_none", file: "files/a", path: "a/a.txt", name: "a.txt", kept: "kira" },
				person(ADA, START),
			)
			yield* TestClock.setTime(START + 2 * DAY)
			assert.isAtMost(yield* passes(MINUTE - 1), 1)
			assert.strictEqual(tried, 1)
		}),
	)
})

describe("a start the service took after kira stopped waiting", () => {
	/** A host away until told otherwise, that began these runs meanwhile. */
	const late = (runs: Readonly<Record<string, string>>) => {
		const state = { up: false, asked: 0 }
		const ended: Array<string> = []
		return {
			state,
			ended,
			host: {
				startedFor: (id: string) =>
					Effect.suspend(() => {
						state.asked += 1
						return state.up ? Effect.succeed(runs[id] ?? null) : away()
					}),
				end: (run: string) => Effect.sync(() => void ended.push(run)),
				latest: () =>
					Effect.succeed({ turn: "working" as const, said: null, asks: false, at: START }),
			} satisfies Partial<Checkfu>,
		}
	}

	it.effect("is found once the service answers, and is the session's own from then", () =>
		Effect.gen(function* () {
			const { state, host } = late({ code_a: "run_late" })
			const { board, passes, session } = yield* workspace(host, () => Effect.succeed(true))
			session("code_a").fails()
			yield* TestClock.setTime(START)
			yield* passes(LATE_AFTER + 2 * MINUTE)
			assert.strictEqual(board.code.get("code_a")?.life._tag, "NotStarted")
			assert.isAtMost(state.asked, 3)
			state.up = true
			yield* passes(2 * MINUTE)
			// it counts towards a deadline now, as any run does
			assert.strictEqual(board.code.onRun("run_late")?.id, "code_a")
			assert.isNotNull(board.code.nextDeadline())
		}),
	)

	it.effect("is ended when its session was archived meanwhile", () =>
		Effect.gen(function* () {
			const { state, ended, host } = late({ code_a: "run_late" })
			const { passes, session } = yield* workspace(host, () => Effect.succeed(true))
			session("code_a", true).fails()
			state.up = true
			yield* TestClock.setTime(START)
			yield* passes(LATE_AFTER + MINUTE)
			assert.deepStrictEqual(ended, ["run_late"])
		}),
	)

	it.effect("is ended if a replacement took the thread while the host was away", () =>
		Effect.gen(function* () {
			const { state, ended, host } = late({ code_a: "run_late" })
			const { board, passes } = yield* workspace(host, () => Effect.succeed(true))
			const ada = person(ADA, START)
			const bot = actorOf(ADA, `agent_${"a".repeat(32)}`, "mcp", START)
			board.channels.create({ id: "c", title: "general" }, ada, "c")
			board.messages.post({ id: "m", homeType: "channel", home: "c", body: "Build it" }, ada, "m")
			const start = { title: "Go", prompt: "Build it" }
			board.code.host({ ...start, id: "code_a" }, bot, "first", "m")
			board.code.fail("code_a", "unreachable", ada, "fail")
			board.code.host({ ...start, id: "code_b" }, bot, "next", "m")
			board.code.attach("code_b", "run_next", ada, "attach")
			state.up = true
			yield* TestClock.setTime(START)
			yield* passes(LATE_AFTER + MINUTE)
			assert.deepStrictEqual(ended, ["run_late"])
			assert.strictEqual(board.code.get("code_a")?.life._tag, "NotStarted")
			assert.strictEqual(board.code.seated(bot, "m")?.id, "code_b")
		}),
	)

	it.effect("that never came is asked about once, and nothing is started", () =>
		Effect.gen(function* () {
			const { state, host } = late({})
			const { board, passes, session } = yield* workspace(host, () => Effect.succeed(true))
			session("code_a").fails()
			state.up = true
			yield* TestClock.setTime(START)
			yield* passes(60 * MINUTE)
			assert.strictEqual(state.asked, 1)
			assert.strictEqual(board.code.get("code_a")?.life._tag, "NotStarted")
		}),
	)
})
