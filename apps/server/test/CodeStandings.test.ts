import { makeBoard } from "@kira/board/Board"
import { CODE_CARRY_ON_MOST } from "@kira/board/CarryOn"
import { ASK_WAITS, DEADLINES, HOSTED_SLOTS } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeCodeDeadlines } from "../src/CodeDeadlines.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { withLeeway } from "../src/CodeLeeway.ts"
import { Board, Host } from "../src/Services.ts"
import * as Layer from "effect/Layer"
import { LOOK_AT_REST_EVERY, LOOK_AT_WORK_EVERY, STANDINGS_A_RING } from "../src/CodeStandings.ts"
import { scriptedHost, standingsClocks } from "./host.ts"

const ADA = "ada@example.com"
const MINUTE = 60_000
const START = 1_800_000_000_000

/** A board with `count` sessions placed on a scripted host at START, and the clock: no page open. */
const setUp = (count = 1, planFirst = false, askOnly = false) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const host = scriptedHost()
	const runs = Effect.runSync(
		Effect.forEach(
			Array.from({ length: count }, (_, n) => n),
			(n) => {
				// each person has HOSTED_SLOTS runs at most: the first few are Ada's, the rest others'
				const owner = n < HOSTED_SLOTS ? ADA : `p${n}@example.com`
				if (owner !== ADA) {
					board.people.invite(owner, person(ADA, 2))
					board.people.join(owner, `P${n}`, person(owner, 3))
				}
				const id = `code_${n}`
				board.code.host(
					{
						id,
						title: "Go",
						prompt: "Build it",
						...(planFirst ? { planFirst: true } : {}),
						...(askOnly ? { askOnly: true } : {}),
					},
					person(owner, START),
					`k${n}`,
				)
				return Effect.map(
					host.start({ kiraId: id, attempt: id, model: "m", title: "Go", text: "Build it" }),
					(run) => {
						board.code.attach(id, run, person(owner, START), `a${n}`)
						return run
					},
				)
			},
		),
	)
	let told = 0
	const telling = Effect.sync(() => void told++)
	const clockOf = () => {
		const [clock] = standingsClocks(board, host, telling)
		if (clock === undefined) {
			throw new Error("no clock")
		}
		return clock
	}
	const lifeOf = (n = 0) => board.code.get(`code_${n}`)?.life._tag
	return { board, host, runs, clock: clockOf(), clockOf, lifeOf, telling, told: () => told }
}

describe("how a live session stands, with no page open", () => {
	it.effect(
		"ends the run of someone made a viewer, and asks again while the host is out of reach",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs, lifeOf } = setUp()
				board.people.invite("ben@example.com", person(ADA, 2), "owner")
				board.people.join("ben@example.com", "Ben", person("ben@example.com", 3))
				board.setRole(ADA, "viewer", person("ben@example.com", START + 1))
				assert.strictEqual(yield* clock.nextDue(START + 2), START + 2)
				yield* clock.tend(START + 2)
				assert.deepStrictEqual([lifeOf(), host.ended], ["Ended", runs])
			}),
	)

	it.effect("is kept from the host: asked a minute on, and the list says what the host says", () =>
		Effect.gen(function* () {
			const { clock, host, runs, lifeOf, told } = setUp()
			const [run = ""] = runs
			assert.strictEqual(lifeOf(), "Started")
			// due a minute after its row last moved, and not before
			assert.strictEqual(yield* clock.nextDue(START), START + LOOK_AT_WORK_EVERY)
			yield* clock.tend(START + 30_000)
			assert.deepStrictEqual(host.looked, [])
			// its agent finished its turn
			host.moves(run, { turn: "ready", said: "Which page?", asks: false, at: START + 40_000 })
			yield* clock.tend(START + MINUTE)
			assert.deepStrictEqual([lifeOf(), host.looked, told()], ["Idle", [run], 1])
			// at rest, it is asked about every five minutes, not every one
			assert.strictEqual(yield* clock.nextDue(START + MINUTE), START + MINUTE + LOOK_AT_REST_EVERY)
		}),
	)

	it.effect(
		"answers a turn that rests on the plan tool at once, and the session goes on working: it is no yes to wait for",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				// the host stops a turn for any call nothing answers: here, two calls of the plan tool
				host.planned(run, 2)
				host.moves(run, { turn: "ready", said: null, asks: true, at: START + 40_000 })
				yield* clock.tend(START + MINUTE)
				assert.deepStrictEqual(host.answeredPlans, [{ run, calls: 2 }])
				assert.deepStrictEqual([lifeOf(), host.interrupted], ["Working", []])
				// how far its plan is, as the host's answer said, kept for the session's row
				assert.deepStrictEqual(
					[board.code.get("code_0")?.planDone, board.code.get("code_0")?.planAll],
					[1, 3],
				)
			}),
	)

	it.effect(
		"lets a turn that rests on a yes wait for its person, then stops it once its time is up, and it rests",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs, lifeOf, told } = setUp()
				const [run = ""] = runs
				const asked = START + 40_000
				// its agent called a tool the host wants a yes for: its person allows or denies it on its page
				host.called(run, "send_channel_message")
				host.moves(run, { turn: "ready", said: null, asks: true, at: asked })
				yield* clock.tend(START + MINUTE)
				// it waits for them, which tells them it needs them, and nothing is stopped
				assert.deepStrictEqual([host.interrupted, lifeOf(), told()], [[], "Waiting", 1])
				// looked at as one at rest, until its time to be answered is up
				assert.strictEqual(
					yield* clock.nextDue(START + MINUTE),
					START + MINUTE + LOOK_AT_REST_EVERY,
				)
				yield* clock.tend(asked + ASK_WAITS - LOOK_AT_REST_EVERY)
				assert.deepStrictEqual([host.interrupted, lifeOf()], [[], "Waiting"])
				// unanswered: stopped once, and it rests
				yield* clock.tend(asked + ASK_WAITS)
				assert.deepStrictEqual([host.interrupted, lifeOf()], [[run], "Idle"])
				yield* clock.tend(asked + ASK_WAITS + LOOK_AT_REST_EVERY)
				assert.deepStrictEqual(host.interrupted, [run])
				// its deadline is an idle session's, not the day a waiting one is given
				assert.strictEqual(board.code.nextDeadline(), asked + ASK_WAITS + DEADLINES.idle.after)
			}),
	)

	it.effect(
		"still stops it, once its time is up, when the host cannot say which tool it wanted",
		() =>
			Effect.gen(function* () {
				const { clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				host.moves(run, { turn: "ready", said: null, asks: true, at: START + 40_000 })
				yield* clock.tend(START + 40_000 + ASK_WAITS)
				assert.deepStrictEqual([host.interrupted, lifeOf()], [[run], "Idle"])
			}),
	)

	it.effect(
		"goes on waiting, looked at as one at rest, while the host will not take the stop",
		() =>
			Effect.gen(function* () {
				const { clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				const due = START + 40_000 + ASK_WAITS
				host.stops("refused")
				host.moves(run, { turn: "ready", said: null, asks: true, at: START + 40_000 })
				yield* clock.tend(due)
				// it does wait on a yes, and says so, until it can be stopped
				assert.deepStrictEqual([host.interrupted, lifeOf()], [[], "Waiting"])
				assert.strictEqual(yield* clock.nextDue(due), due + LOOK_AT_REST_EVERY)
				host.stops("taken")
				yield* clock.tend(due + LOOK_AT_REST_EVERY)
				assert.deepStrictEqual([host.interrupted, lifeOf()], [[run], "Idle"])
			}),
	)

	it.effect("stops for a session that is over: ended on the host, or gone from it", () =>
		Effect.gen(function* () {
			const { clock, host, runs, lifeOf, board } = setUp(2)
			const [first = "", second = ""] = runs
			host.moves(first, { turn: "ended", said: "Done.", asks: false })
			host.forgets(second)
			yield* clock.tend(START + MINUTE)
			assert.deepStrictEqual([lifeOf(0), lifeOf(1)], ["Ended", "Ended"])
			assert.deepStrictEqual(
				[board.code.get("code_0")?.endedWhy, board.code.get("code_1")?.endedWhy],
				["finished", "failed"],
			)
			// nothing is live: the clock wants nothing, and tending asks the host nothing more
			assert.strictEqual(yield* clock.nextDue(START + MINUTE), null)
			const asked = host.looked.length
			yield* clock.tend(START + 10 * MINUTE)
			assert.strictEqual(host.looked.length, asked)
			// and it never asked the host to end anything
			assert.deepStrictEqual(host.ended, [])
		}),
	)

	it.effect(
		"does not push a run's deadline: asked about for an hour, it is still due at the hour",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs, lifeOf, telling } = setUp()
				const [run = ""] = runs
				const due = START + DEADLINES.working.after
				assert.strictEqual(board.code.nextDeadline(), due)
				// at work since it started, by the host's own time: asked about every minute for 59
				host.moves(run, { turn: "working", said: null, asks: false, at: START })
				for (let minute = 1; minute < 60; minute += 1) {
					yield* clock.tend(START + minute * MINUTE)
					assert.strictEqual(board.code.nextDeadline(), due, `after ${minute} minutes`)
				}
				assert.deepStrictEqual([lifeOf(), host.looked.length], ["Working", 59])
				// the deadline clock ends it at the hour, as if nobody had asked
				const [deadlines] = yield* makeCodeDeadlines(telling).pipe(
					Effect.provide([Layer.succeed(Board, board), Layer.mock(Host)(host)]),
				)
				yield* deadlines?.tend(due + 1) ?? Effect.void
				assert.deepStrictEqual(
					[lifeOf(), board.code.get("code_0")?.endedWhy, host.ended],
					["Ended", "timed_out", [run]],
				)
			}),
	)

	it.effect("keeps a run's deadline when the host's time for it is not a time", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs, lifeOf } = setUp()
			const [run = ""] = runs
			host.moves(run, { turn: "working", said: null, asks: false, at: Number.NaN })
			yield* clock.tend(START + MINUTE)
			// it stands as the host says, and its hour still counts from when its row last moved
			assert.strictEqual(lifeOf(), "Working")
			assert.strictEqual(board.code.nextDeadline(), START + DEADLINES.working.after)
			assert.strictEqual(board.code.get("code_0")?.updatedAt, START)
		}),
	)

	it.effect("counts from when the host says the run last moved, when that is later", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs } = setUp()
			const [run = ""] = runs
			// a turn that began 40 minutes in: its hour counts from there, not from the asking
			host.moves(run, { turn: "working", said: null, asks: false, at: START + 40 * MINUTE })
			yield* clock.tend(START + 45 * MINUTE)
			assert.strictEqual(board.code.nextDeadline(), START + 40 * MINUTE + DEADLINES.working.after)
		}),
	)

	it.effect("asks once in its interval, and not about a session whose row just moved", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs } = setUp()
			const [run = ""] = runs
			yield* clock.tend(START + MINUTE)
			yield* clock.tend(START + MINUTE + 1)
			yield* clock.tend(START + MINUTE + 30_000)
			assert.deepStrictEqual(host.looked, [run])
			yield* clock.tend(START + 2 * MINUTE)
			assert.strictEqual(host.looked.length, 2)
			// a page saw it change: it is not asked about again for a minute from then
			board.code.stood("code_0", "idle", START + 2 * MINUTE + 50_000)
			yield* clock.tend(START + 3 * MINUTE)
			assert.strictEqual(host.looked.length, 2)
			assert.strictEqual(
				yield* clock.nextDue(START + 3 * MINUTE),
				START + 2 * MINUTE + 50_000 + LOOK_AT_REST_EVERY,
			)
		}),
	)

	it.effect("writes nothing while the host is down, and is still due", () =>
		Effect.gen(function* () {
			const { board, clock, host, lifeOf, told } = setUp()
			const before = board.code.get("code_0")
			host.goes("down")
			// it says it could do nothing, so it is not rung again each second
			assert.strictEqual((yield* Effect.flip(clock.tend(START + MINUTE)))._tag, "NothingDone")
			assert.deepStrictEqual(board.code.get("code_0"), before)
			assert.deepStrictEqual([lifeOf(), told()], ["Started", 0])
			assert.isAtMost((yield* clock.nextDue(START + MINUTE)) ?? Infinity, START + MINUTE)
			// back up: asked on the next ring
			host.goes("up")
			yield* clock.tend(START + MINUTE + 1)
			assert.strictEqual(lifeOf(), "Working")
		}),
	)

	it.effect(
		"asks about twenty a ring at most, the longest unmoved first, from nothing remembered",
		() =>
			Effect.gen(function* () {
				const { clockOf, host, runs } = setUp(STANDINGS_A_RING + 5)
				// a clock made anew remembers nothing, as after a restart: every live session is due
				const clock = clockOf()
				yield* clock.tend(START + MINUTE)
				assert.strictEqual(host.looked.length, STANDINGS_A_RING)
				// the rest are still due, and are asked about on the next ring; none twice
				assert.isAtMost((yield* clock.nextDue(START + MINUTE)) ?? Infinity, START + MINUTE)
				yield* clock.tend(START + MINUTE + 1)
				assert.deepStrictEqual(host.looked.toSorted(), runs.toSorted())
			}),
	)

	it.effect("is no clock at all where no host is set up", () =>
		Effect.sync(() => {
			const { board, telling } = setUp()
			assert.deepStrictEqual(standingsClocks(board, undefined, telling), [])
		}),
	)
})

describe("a turn that ended at the host's cap", () => {
	const CAPPED = {
		turn: "ready",
		said: null,
		asks: false,
		stopped: "retries_exhausted",
		endedAt: 7,
	} as const

	it.effect(
		"is carried on once, however often it is seen, and the session reads as working again",
		() =>
			Effect.gen(function* () {
				const { clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				host.moves(run, { ...CAPPED, at: START + 40_000 })
				host.capped(run, { capped: true, carried: 0 })
				yield* clock.tend(START + MINUTE)
				assert.deepStrictEqual(host.carriedOn, [{ run, turn: 7 }])
				assert.strictEqual(lifeOf(), "Working")
				// the host still says the same turn ended: seen again, still one message
				yield* clock.tend(START + 3 * MINUTE)
				assert.deepStrictEqual(host.carriedOn, [{ run, turn: 7 }])
				// and the next capped turn is carried on by its own turn's key
				host.moves(run, { ...CAPPED, endedAt: 19, at: START + 4 * MINUTE })
				yield* clock.tend(START + 6 * MINUTE)
				assert.deepStrictEqual(host.carriedOn, [
					{ run, turn: 7 },
					{ run, turn: 19 },
				])
			}),
	)

	it.effect(
		"rests while what its person changed in it is not made, and is carried on once it is",
		() =>
			Effect.gen(function* () {
				const { board, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				let refuses = true
				const [clock] = standingsClocks(
					board,
					withLeeway(board, {
						...host,
						allow: (...said: Parameters<typeof host.allow>) =>
							refuses
								? Effect.fail(new CheckfuError({ status: 400, message: "no" }))
								: host.allow(...said),
					}),
				)
				if (clock === undefined) {
					throw new Error("no clock")
				}
				board.code.moveNext("code_0", "asks_first")
				host.moves(run, { ...CAPPED, at: START + 40_000 })
				host.capped(run, { capped: true, carried: 0 })
				yield* clock.tend(START + MINUTE)
				assert.deepStrictEqual([host.carriedOn, lifeOf()], [[], "Idle"])
				refuses = false
				yield* clock.tend(START + 10 * MINUTE)
				assert.deepStrictEqual(host.carriedOn, [{ run, turn: 7 }])
				assert.deepStrictEqual(
					[board.code.get("code_0")?.nextLeeway, lifeOf(), host.allowed.length],
					[null, "Working", 1],
				)
			}),
	)

	it.effect(
		"is not carried on when it ended some other way: done, a yes, spend, a refusal, or errors",
		() =>
			Effect.gen(function* () {
				const { clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				const stories = [
					{ turn: "ready", said: "Done.", asks: false, stopped: "end_turn", endedAt: 3 },
					{ turn: "ready", said: null, asks: true, stopped: "requires_action", endedAt: 4 },
					{ turn: "ready", said: null, asks: false, stopped: "budget_reached", endedAt: 5 },
					{ turn: "ready", said: null, asks: false, stopped: "refusal", endedAt: 6 },
				] as const
				let at = START
				for (const story of stories) {
					host.moves(run, { ...story, at })
					host.capped(run, { capped: true, carried: 0 })
					at += 10 * MINUTE
					yield* clock.tend(at)
				}
				// repeated model errors also say retries_exhausted: the host's own limits did not end it
				host.moves(run, { ...CAPPED, at })
				host.capped(run, { capped: false, carried: 0 })
				yield* clock.tend(at + 10 * MINUTE)
				assert.deepStrictEqual(host.carriedOn, [])
				// and it is not left at work: it rests, for its person to see
				assert.strictEqual(lifeOf(), "Idle")
			}),
	)

	it.effect(
		"sends what waits for the agent when it finds it at rest, once, and not while it works",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs } = setUp()
				const [run = ""] = runs
				board.codeWaiting.add(
					{ id: "w1", session: "code_0", text: "when done" },
					person(ADA, START),
				)
				board.codeWaiting.add({ id: "w2", session: "code_0", text: "and then" }, person(ADA, START))
				// at work: nothing goes
				host.moves(run, { turn: "working", said: null, asks: false, at: START + 10_000 })
				yield* clock.tend(START + MINUTE)
				assert.deepStrictEqual(host.heard, [])
				// its turn waits on a yes: nothing goes, as it would be read as the answer
				host.moves(run, { turn: "ready", said: null, asks: true, at: START + 20_000 })
				yield* clock.tend(START + 2 * MINUTE)
				assert.deepStrictEqual(host.heard, [])
				// at rest: the oldest goes, and the next waits for the next rest
				host.moves(run, { turn: "ready", said: "Done.", asks: false, at: START + 30_000 })
				yield* clock.tend(START + 10 * MINUTE)
				assert.deepStrictEqual(host.heard, [{ run, text: "when done" }])
				assert.deepStrictEqual(
					board.codeWaiting.list("code_0", person(ADA, START)).map((each) => each.text),
					["and then"],
				)
			}),
	)

	it.effect(
		"stops the turn of one that is archived, keeps its run, and goes on once restored",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs, lifeOf } = setUp()
				const [run = ""] = runs
				board.codeWaiting.add({ id: "w1", session: "code_0", text: "and then" }, person(ADA, START))
				host.moves(run, { turn: "working", said: null, asks: false, at: START + 1000 })
				yield* clock.tend(START + MINUTE)
				assert.deepStrictEqual([lifeOf(), host.interrupted], ["Working", []])
				board.code.edit("code_0", "archived", false, true, person(ADA, START + MINUTE), "put away")
				const at = START + MINUTE + 1
				assert.strictEqual(yield* clock.nextDue(at), at)
				// a host that takes no stop is asked again, after a while
				host.stops("refused")
				yield* Effect.ignore(clock.tend(at))
				assert.strictEqual(lifeOf(), "Working")
				const again = at + LOOK_AT_WORK_EVERY
				assert.strictEqual(yield* clock.nextDue(at + 1), again)
				host.stops("taken")
				yield* clock.tend(again)
				assert.deepStrictEqual([lifeOf(), host.interrupted, host.ended], ["Idle", [run], []])
				// at rest, it is neither carried on nor told what waits for it
				host.moves(run, { ...CAPPED, at: again + 1 })
				host.capped(run, { capped: true, carried: 0 })
				yield* clock.tend(again + 1 + LOOK_AT_REST_EVERY)
				assert.deepStrictEqual([lifeOf(), host.carriedOn, host.heard], ["Idle", [], []])
				const back = again + 2 + LOOK_AT_REST_EVERY
				board.code.edit("code_0", "archived", true, false, person(ADA, back), "back")
				yield* clock.tend(back + LOOK_AT_REST_EVERY)
				assert.deepStrictEqual(host.heard, [{ run, text: "and then" }])
			}),
	)

	it.effect("sends what waits instead of carrying on a turn the host ended at its cap", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs } = setUp()
			const [run = ""] = runs
			board.codeWaiting.add(
				{ id: "w1", session: "code_0", text: "do this next" },
				person(ADA, START),
			)
			host.moves(run, { ...CAPPED, at: START + 40_000 })
			host.capped(run, { capped: true, carried: 0 })
			yield* clock.tend(START + MINUTE)
			// its person's words go in the place of "continue"
			assert.deepStrictEqual(host.carriedOn, [])
			assert.deepStrictEqual(host.heard, [{ run, text: "do this next" }])
		}),
	)

	it.effect("is given what its person moved it to before what waits for it goes", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs } = setUp()
			const [run = ""] = runs
			board.code.stood("code_0", "working", START)
			board.code.moveNext("code_0", "plans_first")
			board.codeWaiting.add(
				{ id: "wait_1", session: "code_0", text: "Now the tests", read: [] },
				person(ADA, START),
			)
			host.moves(run, { turn: "ready", said: "Done.", asks: false, at: START + 1000 })
			yield* clock.tend(START + MINUTE)
			assert.deepStrictEqual(host.allowed, [{ run, mode: "plans_first", asks: "never", before: 0 }])
			assert.deepStrictEqual(host.heard, [{ run, text: "Now the tests" }])
			assert.strictEqual(board.code.get("code_0")?.mode, "plans_first")
			assert.isNull(board.code.get("code_0")?.nextLeeway)
		}),
	)

	// CODE-24: planning ends only when its person approves the plan
	it.effect(
		"is carried on at its cap while it plans, and is still planning: no tools are given back",
		() =>
			Effect.gen(function* () {
				const { board, clock, host, runs } = setUp(1, true)
				const [run = ""] = runs
				const restored: Array<string> = []
				Object.assign(host, { allow: (session: string) => void restored.push(session) })
				host.moves(run, { ...CAPPED, at: START + 40_000 })
				host.capped(run, { capped: true, carried: 0 })
				yield* clock.tend(START + MINUTE)
				assert.strictEqual(host.carriedOn.length, 1)
				assert.strictEqual(board.code.get("code_0")?.mode, "plans_first")
				assert.deepStrictEqual(restored, [])
			}),
	)

	// CODE-33: a session that only asks is carried on as one that only asks
	it.effect("is carried on at its cap while it only asks, and is still an Ask session", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs } = setUp(1, false, true)
			const [run = ""] = runs
			host.moves(run, { ...CAPPED, at: START + 40_000 })
			host.capped(run, { capped: true, carried: 0 })
			yield* clock.tend(START + MINUTE)
			assert.strictEqual(host.carriedOn.length, 1)
			assert.strictEqual(board.code.get("code_0")?.mode, "only_asks")
		}),
	)

	it.effect("is carried on 20 times in a row at most, then needs its person", () =>
		Effect.gen(function* () {
			const { clock, host, runs, lifeOf } = setUp()
			const [run = ""] = runs
			host.moves(run, { ...CAPPED, at: START + 40_000 })
			host.capped(run, { capped: true, carried: CODE_CARRY_ON_MOST - 1 })
			yield* clock.tend(START + MINUTE)
			assert.strictEqual(host.carriedOn.length, 1)
			// the twentieth was carried on and ended at the cap again: it waits for them, and says nothing
			host.moves(run, { ...CAPPED, endedAt: 30, at: START + 5 * MINUTE })
			host.capped(run, { capped: true, carried: CODE_CARRY_ON_MOST })
			yield* clock.tend(START + 8 * MINUTE)
			assert.strictEqual(host.carriedOn.length, 1)
			assert.strictEqual(lifeOf(), "Waiting")
		}),
	)
})

describe("what a session cost, with no page open", () => {
	it.effect("is kept as each turn ends, from the last turn kept on", () =>
		Effect.gen(function* () {
			const { board, clock, host, runs, told } = setUp()
			const [run = ""] = runs
			const at = START + 40_000
			const turn = (n: number, micros: number) => ({ turn: n, micros, unpriced: 0, at })
			// at work: nothing has ended, and nothing is asked
			yield* clock.tend(START + MINUTE)
			assert.deepStrictEqual(host.costsRead, [])
			host.costs(run, [turn(1, 40_000)])
			host.moves(run, { turn: "ready", said: "Done.", asks: false, at })
			yield* clock.tend(START + 3 * MINUTE)
			assert.deepStrictEqual(board.costs.of("code_0"), { _tag: "Known", micros: 40_000 })
			// once as it was seen at work, once as it came to rest
			assert.strictEqual(told(), 2)
			// still at rest: nothing new was spent, and the host is not asked for it again
			yield* clock.tend(START + 10 * MINUTE)
			assert.deepStrictEqual(host.costsRead, [{ run, from: null }])
			// a second turn, seen at work and then at rest
			host.moves(run, { turn: "working", said: null, asks: false, at: START + 11 * MINUTE })
			yield* clock.tend(START + 16 * MINUTE)
			host.costs(run, [turn(1, 40_000), turn(2, 5000)])
			host.moves(run, { turn: "ready", said: "Done.", asks: false, at: START + 17 * MINUTE })
			yield* clock.tend(START + 18 * MINUTE)
			assert.deepStrictEqual(host.costsRead.at(-1), { run, from: 1 })
			assert.deepStrictEqual(board.costs.of("code_0"), { _tag: "Known", micros: 45_000 })
		}),
	)
})
