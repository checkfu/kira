import { makeBoard } from "@kira/board/Board"
import { ASK_WAITS, DEADLINES, deadlineOf } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import * as Logger from "effect/Logger"
import * as References from "effect/References"
import { atOf, CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"
import { makeCodeDeadlines } from "../src/CodeDeadlines.ts"
import { Board, Host } from "../src/Services.ts"
import * as Layer from "effect/Layer"

const ADA = "ada@example.com"
const HOUR = 60 * 60 * 1000
const START = 1_800_000_000_000

/** A board with one run on the host, attached at START, and a host that answers as told. */
const setUp = (
	answer: (run: string) => Effect.Effect<HostTurn, CheckfuError>,
	/** What the host answers when asked to end a run: it ends it, unless a test says otherwise. */
	ending: (run: string) => Effect.Effect<void, CheckfuError> = () => Effect.void,
	stopping: (run: string) => Effect.Effect<void, CheckfuError> = () => Effect.void,
	/** the session's project, with the hours it allows a run at work */
	project: { readonly hours: number } | null = null,
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	if (project !== null) {
		board.projects.create({ id: "p1", title: "Long work" }, person(ADA, 2), "p1")
		board.projects.edit("p1", "session_hours", null, project.hours, person(ADA, 3), "p1h")
	}
	board.code.host(
		{
			id: "code_a",
			title: "Go",
			prompt: "Build it",
			...(project === null ? {} : { project: "p1" }),
		},
		person(ADA, START),
		"k1",
	)
	board.code.attach("code_a", "cf_1", person(ADA, START), "k2")
	const ended: Array<string> = []
	const stopped: Array<string> = []
	let told = 0
	const [clock] = Effect.runSync(
		makeCodeDeadlines(Effect.sync(() => void told++)).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.mock(Host)({
					latest: answer,
					wanted: () => Effect.succeed("send_channel_message"),
					capRead: () => Effect.succeed({ capped: false, carried: 0 }),
					carryOn: () => Effect.void,
					answerPlans: () => Effect.succeed({ answered: 0, plan: null }),
					interrupt: (run) =>
						Effect.andThen(
							stopping(run),
							Effect.sync(() => void stopped.push(run)),
						),
					end: (run) =>
						Effect.andThen(
							ending(run),
							Effect.sync(() => void ended.push(run)),
						),
				}),
			]),
		),
	)
	if (clock === undefined) {
		throw new Error("no clock")
	}
	const session = () => board.code.get("code_a")
	return { board, clock, ended, stopped, session, told: () => told }
}

/** Runs `work` and answers what it logged, as text, with the fields beside it. */
const logsOf = <E>(work: Effect.Effect<unknown, E>) => {
	const logged: Array<string> = []
	return Effect.as(
		work.pipe(
			Effect.provide(
				Logger.layer([
					Logger.make(
						({ message, fiber }) =>
							void logged.push(
								JSON.stringify([message, fiber.getRef(References.CurrentLogAnnotations)]),
							),
					),
				]),
			),
		),
		logged,
	)
}

describe("deadlines on the host", () => {
	it.effect("say so when the host will not end a run past its deadline, and keep trying", () =>
		Effect.gen(function* () {
			let tries = 0
			const { clock, ended, session } = setUp(
				() => Effect.succeed({ turn: "working", said: null, asks: false, at: START }),
				() => {
					tries += 1
					return Effect.fail(new CheckfuError({ status: 500, message: "it broke" }))
				},
			)
			const logged = yield* logsOf(Effect.flip(clock.tend(START + HOUR + 1)))
			// not ended, still due, and a line names the session
			assert.deepStrictEqual([ended, session()?.life._tag, tries], [[], "Working", 1])
			assert.isAtMost((yield* clock.nextDue(START + HOUR + 1)) ?? Infinity, START + HOUR + 1)
			assert.isTrue(
				logged.some((line) => line.includes("code_a") && line.includes("would not end it")),
				logged.join("\n"),
			)
			// the next ring tries again
			yield* Effect.flip(clock.tend(START + HOUR + 60_001))
			assert.strictEqual(tries, 2)
		}),
	)

	it.effect("say so when the host cannot be asked how a run stands", () =>
		Effect.gen(function* () {
			const { clock, ended, session } = setUp(() =>
				Effect.fail(new CheckfuError({ status: 503, message: "down" })),
			)
			const logged = yield* logsOf(Effect.flip(clock.tend(START + HOUR + 1)))
			assert.deepStrictEqual([ended, session()?.life._tag], [[], "Started"])
			assert.isTrue(
				logged.some((line) => line.includes("code_a") && line.includes("could not be read")),
				logged.join("\n"),
			)
		}),
	)

	it("reads the host's time as a time, or as nothing", () => {
		assert.deepStrictEqual(atOf("2026-12-13T09:00:00.000Z"), { at: Date.UTC(2026, 11, 13, 9) })
		assert.deepStrictEqual(atOf(undefined), {})
		assert.deepStrictEqual(atOf(""), {})
		assert.deepStrictEqual(atOf("not a time"), {})
	})

	it.effect(
		"are due an hour after a run last moved, a day while it waits, and none once it ended",
		() =>
			Effect.gen(function* () {
				const { board, clock } = setUp(() => Effect.die("not asked"))
				assert.strictEqual(yield* clock.nextDue(START), START + HOUR)
				board.code.stood("code_a", "waiting", START + 5)
				assert.strictEqual(yield* clock.nextDue(START), START + 5 + DEADLINES.waiting.after)
				// nothing is overdue before its time
				assert.deepStrictEqual(board.code.overdue(START + HOUR, 10), [])
				board.code.finished("code_a", START + 6, "stopped")
				assert.strictEqual(yield* clock.nextDue(START), null)
			}),
	)

	it.effect("give a run at work its project's hours, as they stand when the clock reads them", () =>
		Effect.gen(function* () {
			const working = () =>
				Effect.succeed({ turn: "working", said: null, asks: false, at: START } as const)
			const { board, clock, ended, session } = setUp(working, undefined, undefined, { hours: 8 })
			// past the standard hour, inside its eight: not due, and the clock says when it is
			assert.strictEqual(board.code.nextDeadline(), START + 8 * HOUR)
			yield* clock.tend(START + 3 * HOUR)
			assert.deepStrictEqual(ended, [])
			// shortened while it works: what is read now is what counts, so a long run ends at once
			board.projects.edit("p1", "session_hours", 8, 2, person(ADA, START + 3 * HOUR), "p1h2")
			assert.isAtMost(board.code.nextDeadline() ?? Infinity, START + 2 * HOUR)
			yield* clock.tend(START + 3 * HOUR + 1)
			assert.deepStrictEqual(ended, ["cf_1"])
			assert.strictEqual(session()?.endedWhy, "timed_out")
		}),
	)

	it.effect(
		"keep the standard hour for a run whose project sets none, and for waiting and idle runs",
		() =>
			Effect.gen(function* () {
				const { board, clock, ended } = setUp(
					() => Effect.succeed({ turn: "working", said: null, asks: false, at: START }),
					undefined,
					undefined,
					{ hours: 8 },
				)
				board.projects.edit("p1", "session_hours", 8, null, person(ADA, START + 1), "p1h3")
				yield* clock.tend(START + HOUR + 1)
				assert.deepStrictEqual(ended, ["cf_1"])
				// waiting keeps its day whatever the project allows
				assert.strictEqual(deadlineOf("waiting", 0, 72).due, DEADLINES.waiting.after)
				assert.strictEqual(deadlineOf("idle", 0, 72).due, DEADLINES.idle.after)
				assert.strictEqual(deadlineOf("working", 0, 72).due, 72 * HOUR)
				assert.strictEqual(deadlineOf("working", 0).due, HOUR)
			}),
	)

	it.effect("end a run at work past an hour on the host, as out of time", () =>
		Effect.gen(function* () {
			const { clock, ended, session, told } = setUp(() =>
				Effect.succeed({ turn: "working", said: null, asks: false, at: START }),
			)
			yield* clock.tend(START + HOUR + 1)
			assert.deepStrictEqual(ended, ["cf_1"])
			assert.strictEqual(session()?.endedWhy, "timed_out")
			assert.strictEqual(told(), 1)
		}),
	)

	it.effect(
		"keep one idle asleep past its hour, with nothing thrown away, and end it as finished after 14 days",
		() =>
			Effect.gen(function* () {
				const idle = setUp(() =>
					Effect.succeed({ turn: "ready", said: "Done", asks: false, at: START }),
				)
				yield* idle.clock.tend(START + HOUR + 1)
				// asleep: the host is not asked to end it, so its files stay
				assert.deepStrictEqual([idle.ended, idle.session()?.endedWhy], [[], null])
				yield* idle.clock.tend(START + DEADLINES.idle.after - 1)
				assert.deepStrictEqual(idle.ended, [])
				yield* idle.clock.tend(START + DEADLINES.idle.after)
				assert.deepStrictEqual([idle.ended, idle.session()?.endedWhy], [["cf_1"], "finished"])
				const closed = setUp(() => Effect.succeed({ turn: "ended", said: null, asks: false }))
				yield* closed.clock.tend(START + HOUR + 1)
				// nothing to end on the host: it is closed there already
				assert.deepStrictEqual([closed.ended, closed.session()?.endedWhy], [[], "finished"])
			}),
	)

	it.effect(
		"does not end a sleeping run a message woke between the board's reading and the host: it looks again first",
		() =>
			Effect.gen(function* () {
				const due = START + DEADLINES.idle.after
				let asked = 0
				// the first look says idle since the start; by the second, a message has woken it
				const woken = setUp(() => {
					asked += 1
					return Effect.succeed(
						asked === 1
							? { turn: "ready", said: "Done", asks: false, at: START }
							: { turn: "working", said: null, asks: false, at: due - 5 },
					)
				})
				yield* woken.clock.tend(due)
				assert.deepStrictEqual([woken.ended, woken.session()?.endedWhy], [[], null])
			}),
	)

	it.effect(
		"stop a turn that rests on a yes nobody answered in its time, and do not end its run: it rests an hour from then",
		() =>
			Effect.gen(function* () {
				const lately = START + HOUR - ASK_WAITS
				const asking = setUp(() =>
					Effect.succeed({ turn: "ready", said: "Which branch?", asks: true, at: lately }),
				)
				yield* asking.clock.tend(START + HOUR + 1)
				assert.deepStrictEqual([asking.stopped, asking.ended], [["cf_1"], []])
				assert.strictEqual(asking.session()?.life._tag, "Idle")
				// it rests from the stop: an idle run's hour, not the day one that waits is given
				assert.strictEqual(
					yield* asking.clock.nextDue(START),
					START + HOUR + 1 + DEADLINES.idle.after,
				)
			}),
	)

	// SEEN on a dev stage: a session whose agent asked for a yes that never came was stopped, sat
	// idle its hour, and was kept as finished, so its row said "Finished" though it finished nothing
	it.effect(
		"end one idle for 14 days since its yes went unanswered as unanswered, and one idle after finishing as finished",
		() =>
			Effect.gen(function* () {
				const lately = START + HOUR - ASK_WAITS
				let stopped = false
				// the host's latest: resting on the yes, then once stopped, at rest with nothing run since
				const asked = setUp(() =>
					Effect.succeed(
						stopped
							? { turn: "ready", said: null, asks: false, unanswered: true, at: START + HOUR + 1 }
							: { turn: "ready", said: "Which branch?", asks: true, at: lately },
					),
				)
				yield* asked.clock.tend(START + HOUR + 1)
				assert.deepStrictEqual([asked.stopped, asked.session()?.life._tag], [["cf_1"], "Idle"])
				stopped = true
				yield* asked.clock.tend(START + HOUR + 1 + DEADLINES.idle.after)
				assert.deepStrictEqual([asked.ended, asked.session()?.endedWhy], [["cf_1"], "unanswered"])
				// stopped on the yes, but the host's latest does not say it rested there since: as today
				let ranOn = false
				const unsure = setUp(() =>
					Effect.succeed(
						ranOn
							? {
									turn: "ready",
									said: "Done",
									asks: false,
									unanswered: false,
									at: START + HOUR + 1,
								}
							: { turn: "ready", said: "Which branch?", asks: true, at: lately },
					),
				)
				yield* unsure.clock.tend(START + HOUR + 1)
				ranOn = true
				yield* unsure.clock.tend(START + HOUR + 1 + DEADLINES.idle.after)
				assert.strictEqual(unsure.session()?.endedWhy, "finished")
				const done = setUp(() =>
					Effect.succeed({
						turn: "ready",
						said: "Done",
						asks: false,
						unanswered: false,
						at: START,
					}),
				)
				yield* done.clock.tend(START + DEADLINES.idle.after)
				assert.deepStrictEqual([done.ended, done.session()?.endedWhy], [["cf_1"], "finished"])
				// at work past its hour it ran out of time, whatever came before
				const working = setUp(() =>
					Effect.succeed({ turn: "working", said: null, asks: false, unanswered: true, at: START }),
				)
				yield* working.clock.tend(START + HOUR + 1)
				assert.strictEqual(working.session()?.endedWhy, "timed_out")
			}),
	)

	it.effect(
		"count from when the host says the run last moved, and leave one that waits for its person waiting a day",
		() =>
			Effect.gen(function* () {
				const lately = START + HOUR - 60_000
				const moved = setUp(
					() => Effect.succeed({ turn: "ready", said: "Which branch?", asks: true, at: lately }),
					undefined,
					() => Effect.fail(new CheckfuError({ status: 503, message: "no stop" })),
				)
				yield* moved.clock.tend(START + HOUR + 1)
				assert.deepStrictEqual([moved.stopped, moved.ended], [[], []])
				const life = moved.session()?.life
				assert.strictEqual(life?._tag, "Waiting")
				// its deadline now counts from then, a day on for one that waits
				assert.strictEqual(yield* moved.clock.nextDue(START), lately + DEADLINES.waiting.after)
			}),
	)

	it.effect(
		"keep a run the host no longer has as failed, and leave all as they are while the host is down",
		() =>
			Effect.gen(function* () {
				const gone = setUp(() => Effect.fail(new CheckfuError({ status: 404, message: "gone" })))
				yield* gone.clock.tend(START + HOUR + 1)
				assert.strictEqual(gone.session()?.endedWhy, "failed")
				const down = setUp(() => Effect.fail(new CheckfuError({ status: 503, message: "down" })))
				assert.strictEqual(
					(yield* Effect.flip(down.clock.tend(START + HOUR + 1)))._tag,
					"NothingDone",
				)
				const life = down.session()?.life
				assert.deepStrictEqual([life?._tag === "Ended", down.ended, down.told()], [false, [], 0])
				// a blip on the host never ends an owner's run: it is still due, so the clock looks again
				assert.strictEqual(down.session()?.endedWhy, null)
				assert.isAtMost((yield* down.clock.nextDue(START + HOUR + 1)) ?? Infinity, START + HOUR + 1)
			}),
	)
})
