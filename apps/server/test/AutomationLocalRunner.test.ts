import { turnOf } from "@kira/board/AutomationLocal"
import { rehearse } from "@kira/board/Rehearse"
import { actorOf, BotId } from "@kira/board/Bots"
import { SEND_GIVE_UP } from "@kira/board/ConversationRuns"
import type { Definition } from "@kira/board/Automations"
import { makeBoard } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import { makeLocalRunner } from "../src/AutomationLocalRunner.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A flow of steps that need no agent service is run here, step by step, through the same door.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const DOOR = "https://kira-door-x.example.workers.dev"
/** 2026-12-14, a Monday, 08:00 UTC: when Max makes the automation. */
const MADE = Date.UTC(2026, 11, 14, 8, 0)
/** 2026-12-15, a Tuesday, 09:00 UTC: the automation's first slot. */
const SLOT = Date.UTC(2026, 11, 15, 9, 0)
const HOUR = 3_600_000
/** Ada's conversation with Max. */
const CHAT = "chat_adamax00"

const big: Definition = {
	trigger: { kind: "webhook" },
	start: "check",
	steps: {
		check: {
			kind: "if",
			rules: [
				{
					when: "{{trigger.body.amount}} is more than 100",
					next: "file",
					test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
				},
			],
			otherwise: "small",
		},
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "Big: {{trigger.body.title}}" },
			next: "done",
		},
		small: { kind: "end", result: "small" },
		done: { kind: "end", result: "{{nodes.file.output.key}}" },
	},
	bot: BOT,
	budget: 0,
}

/** A board with the automation on and a clock the test moves. */
const setUp = (
	definition: Definition = big,
	manual = false,
	sql = memory(),
	child?: Definition,
) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	if (child !== undefined) {
		board.automations.create({ id: "child", title: "Classifier" }, person(ADA, 2), "child")
		const draft = board.automations.saveDraft("child", 0, child, person(ADA, 2), "child-draft")
		assert.deepStrictEqual(draft.problems, [])
		board.automations.turnOn("child", 1, draft.digest, {}, person(ADA, 2), "child-on")
	}
	board.automations.create({ id: "a1", title: "Local" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft(
		"a1",
		0,
		manual ? { ...definition, trigger: { kind: "manual" } } : definition,
		person(ADA, 4),
		"d1",
	)
	assert.deepStrictEqual(saved.problems, [])
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
	const runner = makeLocalRunner(board)
	let sent = 0
	const deliver = (body: Readonly<Record<string, string | number>>) => {
		sent += 1
		const admitted = board.automations.delivered(
			"a1",
			{ _tag: "Carried", digest: `d${sent}` },
			JSON.stringify(body),
			6 + sent,
		)
		return admitted.outcome === "admitted" ? admitted.run : ""
	}
	return {
		board,
		runner,
		deliver,
		run: (id: string) => board.automations.run(id),
		steps: (id: string) =>
			board.automations.outputs.list(id).map((each) => [each.step, each.failed] as const),
		later: (ms: number) => TestClock.adjust(ms),
	}
}

describe("a flow kira runs itself", () => {
	it.effect("says which filter stopped it, and not when the filter let it on", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { runner, deliver, run } = setUp({
				...big,
				start: "only_big",
				steps: {
					only_big: {
						kind: "if",
						filter: true,
						rules: [
							{
								when: "{{trigger.body.amount}} is more than 100",
								next: null,
								test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
							},
						],
						otherwise: null,
					},
				},
			})
			const small = deliver({ amount: 5 })
			yield* runner.pass
			assert.deepStrictEqual(run(small)?.life, { _tag: "Ended", how: "filtered", step: "only_big" })
			const large = deliver({ amount: 500 })
			yield* runner.pass
			assert.deepStrictEqual([run(large)?.endedHow, run(large)?.why], ["done", null])
		}),
	)

	it.effect("takes the path its rule picks, acts through the door, and ends done", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, runner, deliver, run, steps } = setUp()
			const id = deliver({ title: "Card declined", amount: 150 })
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "ended")
			assert.strictEqual(run(id)?.endedHow, "done")
			assert.strictEqual(board.issues.byNumber(1)?.title, "Big: Card declined")
			// its trace reads its own table: each step, what it gave back, and nothing of a model
			const traced = board.automations.traced(id)
			assert.isNull(traced.checkfuRun)
			assert.deepStrictEqual(
				traced.ran?.map((each) => [each.step, each.failed]),
				[
					["check", null],
					["file", null],
					["done", null],
				],
			)
			assert.deepStrictEqual(steps(id), [
				["check", false],
				["file", false],
				["done", false],
			])
			// a pass again does not act again
			yield* runner.pass
			assert.strictEqual(board.issues.byNumber(2), undefined)
		}),
	)

	it.effect("takes the other path, and acts for nothing", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, runner, deliver, run, steps } = setUp()
			const id = deliver({ title: "Tiny", amount: 5 })
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "done")
			assert.strictEqual(board.issues.byNumber(1), undefined)
			assert.deepStrictEqual(steps(id), [
				["check", false],
				["small", false],
			])
		}),
	)

	it.effect("waits for its time, then goes on from the same place", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const waiting: Definition = {
				...big,
				start: "pause",
				steps: {
					pause: { kind: "wait", seconds: 60, next: "file" },
					file: { kind: "act", command: "IssueFile", input: { title: "After" }, next: null },
				},
			}
			const { board, runner, deliver, run, later } = setUp(waiting)
			const id = deliver({})
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			assert.strictEqual(board.issues.byNumber(1), undefined)
			// due when the wait is up, and not before
			assert.strictEqual(runner.nextDue(1000), 1000 + 60_000)
			yield* later(30_000)
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			yield* later(31_000)
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "done")
			assert.strictEqual(board.issues.byNumber(1)?.title, "After")
		}),
	)

	it.effect("waits for a person's yes in their inbox, and goes the way they answer", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const asking: Definition = {
				...big,
				start: "ask",
				steps: {
					ask: { kind: "approve", message: "File it?", yes: "file", no: null },
					file: { kind: "act", command: "IssueFile", input: { title: "Yes" }, next: null },
				},
			}
			const { board, runner, deliver, run, later } = setUp(asking)
			const id = deliver({})
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			const open = board.approvals.open(1000)
			assert.strictEqual(open.length, 1)
			// nobody answered yet: still waiting
			yield* later(10_000)
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			makeDoor(board).answer(open[0]?.id ?? "", true, person(ADA, 41))
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "done")
			assert.strictEqual(board.issues.byNumber(1)?.title, "Yes")
		}),
	)

	it.effect("goes the failure path when the door refuses, and the run fails without one", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			// a command the gate refuses: an input that fits no issue is caught at save, so ask for a
			// project that isn't there
			const refused: Definition = {
				...big,
				start: "file",
				steps: {
					file: {
						kind: "act",
						command: "IssueFile",
						input: { title: "x", project: "no-such-project" },
						next: null,
						failed: "end",
					},
					end: { kind: "end", result: "recovered" },
				},
			}
			const one = setUp(refused)
			const id = one.deliver({})
			yield* one.runner.pass
			assert.strictEqual(one.run(id)?.endedHow, "done")
			assert.deepStrictEqual(one.steps(id), [
				["file", true],
				["end", false],
			])
			const without = setUp({
				...refused,
				steps: { ...refused.steps, file: { ...refused.steps["file"]!, failed: undefined } },
			} as Definition)
			const other = without.deliver({})
			yield* without.runner.pass
			assert.strictEqual(without.run(other)?.endedHow, "failed")
			assert.include(without.run(other)?.why ?? "", "file")
		}),
	)

	for (const resumed of [false, true]) {
		it.effect(
			"stops a " + (resumed ? "resumed" : "fresh") + " local try at the selected action",
			() =>
				Effect.gen(function* () {
					yield* TestClock.setTime(1000)
					const { board, runner, steps } = setUp({ ...big, start: "file" }, true)
					const queued = board.automations.runNow("a1", person(ADA, 6), "try", {
						dry: true,
						version: 1,
						step: "file",
					})
					const id = queued.outcome === "admitted" ? queued.run : ""
					if (resumed) {
						assert.isTrue(board.automations.startedHere(id, 7))
					}
					yield* runner.pass
					assert.deepStrictEqual(steps(id), [["file", false]])
					assert.strictEqual(board.issues.byNumber(1), undefined)
					const live = board.automations.runNow("a1", person(ADA, 8), "live")
					yield* runner.pass
					assert.deepStrictEqual(steps(live.outcome === "admitted" ? live.run : ""), [
						["file", false],
						["done", false],
					])
					assert.isDefined(board.issues.byNumber(1))
				}),
		)
	}
	it("keeps a draft with a hosted suffix on the hosted runner even when testing its first action", () => {
		const { board } = setUp(
			{
				...big,
				budget: 100,
				steps: { ...big.steps, done: { kind: "agent", prompt: "Summarize", next: null } },
			},
			true,
		)
		board.automations.runNow("a1", person(ADA, 6), "try", { version: 1, step: "file" })
		const work = board.automations.work()
		assert.deepStrictEqual(work.local, [])
		assert.lengthOf(work.drySend, 1)
	})
	it.effect("does not force a selected action on a missed branch", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, runner, steps } = setUp(big, true)
			const queued = board.automations.runNow("a1", person(ADA, 6), "try", {
				dry: true,
				version: 1,
				step: "file",
			})
			yield* runner.pass
			assert.deepStrictEqual(steps(queued.outcome === "admitted" ? queued.run : ""), [
				["check", false],
				["small", false],
			])
		}),
	)
	for (const count of [20, 80]) {
		it.effect(`reads a linear number of stored output rows across ${count} visits`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const sql = memory()
				let rows = 0
				const names = Array.from({ length: count }, (_, i) => `step${i}`)
				const flow: Definition = {
					...big,
					start: "step0",
					steps: Object.fromEntries(
						names.map((name, i): [string, Definition["steps"][string]] => {
							const next = names[i + 1]
							return [
								name,
								next === undefined
									? { kind: "end", result: "finished" }
									: { kind: "act", command: "IssueFile", input: { title: name }, next },
							]
						}),
					),
				}
				const { board, runner, run } = setUp(flow, true, {
					...sql,
					all: (query, ...binds) => {
						const found = sql.all(query, ...binds)
						if (query.includes("automation_step_outputs")) {
							rows += found.length
						}
						return found
					},
				})
				const queued = board.automations.runNow("a1", person(ADA, 6), "try", { dry: true })
				const id = queued.outcome === "admitted" ? queued.run : ""
				rows = 0
				yield* runner.pass
				const measured = rows
				const visits = board.automations.outputs.list(id)
				assert.strictEqual(run(id)?.endedHow, "done")
				assert.deepStrictEqual(
					visits.map((v) => v.step),
					names,
				)
				assert.strictEqual(visits.at(-1)?.output, JSON.stringify({ result: "finished" }))
				assert.isAbove(measured, 0)
				assert.isAtMost(measured, count * 5 + 5)
			}),
		)
	}
	it.effect("says what a try would do, and does nothing", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, runner, run, steps } = setUp({ ...big, start: "file" }, true)
			const queued = board.automations.runNow("a1", person(ADA, 6), "k1", { dry: true })
			const id = queued.outcome === "admitted" ? queued.run : ""
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "ended")
			assert.strictEqual(board.issues.byNumber(1), undefined)
			assert.deepStrictEqual(steps(id), [
				["file", false],
				["done", false],
			])
			// and the run keeps what it would have done, as a try on the agent service does
			assert.deepStrictEqual(
				run(id)?.result?.map((each) => each.step),
				["file"],
			)
		}),
	)

	it.effect("is stopped when a person stops it, and never counted as an error", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const waiting: Definition = {
				...big,
				start: "pause",
				steps: { pause: { kind: "wait", seconds: 600, next: null } },
			}
			const { board, runner, deliver, run } = setUp(waiting)
			const id = deliver({})
			yield* runner.pass
			board.automations.stop(id, person(ADA, 50), "stop1")
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "stopped")
		}),
	)

	it.effect(
		"is held to the chain rule an action on the agent service is: it does not run itself",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const again: Definition = {
					...big,
					start: "go",
					steps: {
						go: { kind: "act", command: "AutomationRun", input: { automation: "a1" }, next: null },
					},
				}
				const { board, runner, deliver, run } = setUp(again)
				const id = deliver({})
				yield* runner.pass
				// the door answers it as it does an action on the agent service: no run started, said so
				assert.include(board.automations.outputs.list(id).at(0)?.output ?? "", "It runs itself")
				assert.strictEqual(board.automations.runs("a1").length, 1)
				assert.strictEqual(run(id)?.endedHow, "done")
			}),
	)

	it.effect("is due now to stop a run in a long wait, not when the wait ends", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const day = 24 * 60 * 60
			const waiting: Definition = {
				...big,
				start: "pause",
				steps: { pause: { kind: "wait", seconds: day, next: null } },
			}
			const { board, runner, deliver, run } = setUp(waiting)
			const id = deliver({})
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			// asleep until the wait ends
			assert.strictEqual(runner.nextDue(1000), 1000 + day * 1000)
			// a person stops it: due now, and the pass ends it
			board.automations.stop(id, person(ADA, 50), "stop1")
			assert.strictEqual(runner.nextDue(2000), 2000)
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "stopped")
			assert.isNull(runner.nextDue(3000))
		}),
	)

	it.effect("is due now to end a waiting run of an automation turned off, or all paused", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const waiting: Definition = {
				...big,
				start: "pause",
				steps: { pause: { kind: "wait", seconds: 86_400, next: null } },
			}
			const { board, runner, deliver } = setUp(waiting)
			deliver({})
			yield* runner.pass
			assert.isAbove(runner.nextDue(1000) ?? 0, 1000)
			board.automations.turnOff("a1", person(ADA, 51), "off1")
			assert.strictEqual(runner.nextDue(2000), 2000)
		}),
	)

	it.effect("sleeps until an unanswered yes expires, and is due at once when it is answered", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const asking: Definition = {
				...big,
				start: "ask",
				steps: {
					ask: { kind: "approve", message: "File it?", yes: null, no: null },
				},
			}
			const { board, runner, deliver, later } = setUp(asking)
			deliver({})
			yield* runner.pass
			const open = board.approvals.open(1000)
			assert.strictEqual(open.length, 1)
			// no look in between: asleep until the yes is told long, then expires
			yield* later(60_000)
			assert.strictEqual(runner.nextDue(61_000), 1000 + 4 * 60 * 60 * 1000)
			makeDoor(board).answer(open[0]?.id ?? "", true, person(ADA, 41))
			assert.strictEqual(runner.nextDue(62_000), 62_000)
		}),
	)

	it.effect(
		"after the long wait is told it sleeps until the yes expires, and the pass then ends it",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const asking: Definition = {
					...big,
					start: "ask",
					steps: { ask: { kind: "approve", message: "File it?", yes: null, no: null } },
				}
				const { runner, deliver, run, later } = setUp(asking)
				const id = deliver({})
				yield* runner.pass
				const told = 1000 + 4 * 60 * 60 * 1000
				const expires = 1000 + 24 * 60 * 60 * 1000
				// a minute past the time it is told long, with no answer: the expiry, not "now"
				yield* later(told + 60_000 - 1000)
				yield* runner.pass
				assert.strictEqual(runner.nextDue(told + 60_000), expires)
				// after it expires one pass ends it, and nothing is due
				yield* later(expires + 1000 - (told + 60_000))
				assert.strictEqual(runner.nextDue(expires + 1000), expires + 1000)
				yield* runner.pass
				assert.strictEqual(run(id)?.endedHow, "failed")
				assert.isNull(runner.nextDue(expires + 2000))
			}),
	)

	it.effect(
		"starts nothing that needs an agent service there is none of, and ends what waited",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const looping: Definition = {
					...big,
					trigger: { kind: "manual" },
					start: "each",
					steps: {
						file: { kind: "act", command: "IssueFile", input: { title: "One" }, next: null },
						each: {
							kind: "loop",
							items: "{{trigger.body.items}}",
							max: 10,
							each: "file",
							next: null,
						},
					},
				}
				const why = "Step 1, For each, needs the agent service, and this workspace has none."
				const sql = memory()
				// queued while the workspace still had the service
				const before = makeBoard(sql)
				before.people.join(ADA, "Ada", person(ADA, 1))
				before.bots.connect(BOT, "Claude", person(ADA, 2))
				before.automations.create({ id: "a1", title: "Loop" }, person(ADA, 3), "a1")
				const saved = before.automations.saveDraft("a1", 0, looping, person(ADA, 4), "d1")
				assert.deepStrictEqual(saved.problems, [])
				before.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
				assert.strictEqual(
					before.automations.runNow("a1", person(ADA, 6), "r1").outcome,
					"admitted",
				)

				const board = makeBoard(sql, undefined, { agentService: false })
				const runner = makeLocalRunner(board)
				assert.strictEqual(runner.nextDue(1000), 1000)
				yield* runner.pass
				const ended = board.automations.run("a1.1")
				assert.strictEqual(ended?.endedHow, "failed")
				assert.strictEqual(ended?.why, `It can't run: ${why}`)
				assert.isNull(runner.nextDue(1000))

				// neither a run, nor a try, nor turning it on starts anything; saving a draft is allowed
				const refused = (work: () => void) => {
					try {
						work()
					} catch (error) {
						return error instanceof Error ? error.message : String(error)
					}
					return "not refused"
				}
				assert.strictEqual(
					refused(() => board.automations.runNow("a1", person(ADA, 7), "r2")),
					why,
				)
				assert.strictEqual(
					refused(() => board.automations.runNow("a1", person(ADA, 7), "r3", { dry: true })),
					why,
				)
				const next = board.automations.saveDraft("a1", 1, looping, person(ADA, 8), "d2")
				assert.strictEqual(
					refused(() => board.automations.turnOn("a1", 2, next.digest, {}, person(ADA, 9), "on2")),
					why,
				)
				assert.isUndefined(board.automations.run("a1.2"))
			}),
	)
})

describe("a retry of a run kira ran itself", () => {
	it.effect("goes on from the step that failed, and does nothing done again", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, runner, deliver, run, steps } = setUp({
				...big,
				start: "file",
				steps: {
					file: {
						kind: "act",
						command: "IssueFile",
						input: { title: "Bug: {{trigger.body.title}}" },
						next: "start",
					},
					start: {
						kind: "act",
						command: "IssueSetStatus",
						input: { issue: "{{trigger.body.other}}", status: "in_progress" },
						next: "say",
					},
					say: { kind: "end", result: "{{nodes.file.output.key}}" },
				},
			})
			const id = deliver({ title: "Card declined", other: "KIR-2" })
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "failed")
			assert.deepStrictEqual(steps(id), [
				["file", false],
				["start", true],
			])
			// what it lacked is there now
			board.issues.file({ id: "issue_b", title: "The other" }, person(ADA, 1001), "k-b")
			const retry = board.automations.retry(id, person(ADA, 1002), "r1")
			yield* runner.pass
			assert.deepStrictEqual([run(retry)?.endedHow, run(retry)?.why], ["done", null])
			assert.deepStrictEqual(steps(retry), [
				["file", false],
				["start", false],
				["say", false],
			])
			assert.strictEqual(board.issues.byNumber(2)?.status, "in_progress")
			assert.isUndefined(board.issues.byNumber(3))
		}),
	)
})

describe("a chat step of a bot's automation", () => {
	for (const runsIn of ["chat", "local"] as const) {
		it.effect(
			`shows one automation visit in the owner's Activity and backup when running in ${runsIn}`,
			() =>
				Effect.gen(function* () {
					yield* TestClock.setTime(SLOT)
					const board = makeBoard(memory())
					const who = person(ADA, SLOT)
					board.people.join(ADA, "Ada", person(ADA, 1))
					board.hosted.make(
						{ id: BOT, name: "Max", emoji: "🦊", instructions: "" },
						person(ADA, 2),
						DOOR,
					)
					board.hosted.made(BOT, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
					board.automations.create({ id: "a1", title: "Daily" }, person(ADA, 4), "a1")
					const saved = board.automations.saveDraft(
						"a1",
						0,
						{
							...big,
							trigger: { kind: "manual" },
							start: "ask",
							steps: { ask: { kind: "chat", prompt: "Anything due?", runsIn, next: null } },
						},
						person(ADA, 5),
						"draft",
					)
					assert.deepStrictEqual(saved.problems, [])
					board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 6), "on")
					const asked = { bot: BotId.make(BOT), take: 10 }
					const read = () => board.timeline.of({ ...asked, kind: "runs" }, who).did
					assert.isEmpty(read())
					board.automations.runNow("a1", who, "run")
					const runner = makeLocalRunner(board)
					yield* runner.pass
					yield* runner.pass
					const runs = read()
					assert.deepStrictEqual(
						runs.map((row) => (row._tag === "Ran" ? [row.cause, row.state] : row._tag)),
						[["automation", "waiting"]],
					)
					const [first] = runs
					assert.deepStrictEqual(first?._tag === "Ran" ? first.origin : undefined, {
						run: "a1.1",
						automation: "a1",
						number: 1,
						step: "ask",
						visit: 1,
					})
					assert.includeDeepMembers([...board.timeline.of(asked, who).did], [...runs])
					assert.throws(
						() => board.timeline.of(asked, person("ben@example.com", SLOT)),
						"no such bot, or it's someone else's",
					)
					assert.deepStrictEqual((yield* rehearse(memory(), board.backup(), SLOT)).findings, [])
				}),
		)
	}
	for (const [way, read] of [
		["itself", true],
		["itself", false],
		["an action", true],
		["an action", false],
		["another automation", true],
		["another automation", false],
	] as const) {
		it.effect(
			`asks a bot with what another said by way of ${way}, ${read ? "" : "not "}as outside words`,
			() =>
				Effect.gen(function* () {
					yield* TestClock.setTime(SLOT)
					const OWL = `agent_${"d".repeat(32)}`
					const board = makeBoard(memory())
					board.people.join(ADA, "Ada", person(ADA, 1))
					for (const [id, name] of [
						[BOT, "Max"],
						[OWL, "Owl"],
					] as const) {
						board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 2), DOOR)
						board.hosted.made(
							id,
							{ agent: `host_${name}`, vault: `vlt_${name}`, keyDigest: `d_${name}` },
							3,
						)
					}
					const make = (id: string, definition: Definition) => {
						board.automations.create({ id, title: "Daily" }, person(ADA, 4), id)
						const saved = board.automations.saveDraft(
							id,
							0,
							definition,
							person(ADA, 5),
							`${id}:draft`,
						)
						assert.deepStrictEqual(saved.problems, [])
						board.automations.turnOn(id, 1, saved.digest, {}, person(ADA, 6), `${id}:on`)
					}
					make("child", {
						...big,
						trigger: { kind: "manual", inputs: ["text"] },
						start: "give",
						steps: { give: { kind: "end", result: "{{trigger.body.text}}" } },
					})
					const said = "{{nodes.look.output.said}}"
					make("a1", {
						...big,
						trigger: { kind: "manual" },
						start: "look",
						steps: {
							look: {
								kind: "chat",
								prompt: "Anything new?",
								bot: OWL,
								runsIn: "chat",
								next: way === "itself" ? "tell" : "pass_on",
							},
							...(way === "itself"
								? {}
								: {
										pass_on:
											way === "an action"
												? {
														kind: "act" as const,
														command: "IssueFile",
														input: { title: said },
														next: "tell",
													}
												: {
														kind: "sub" as const,
														automation: "child",
														mapping: [
															{
																name: "text",
																kind: "path" as const,
																value: "nodes.look.output.said",
															},
														],
														requireResult: true as const,
														next: "tell",
													},
									}),
							tell: {
								kind: "chat",
								prompt:
									way === "itself"
										? `Owl said: ${said}`
										: `Owl said: {{nodes.pass_on.output.${way === "an action" ? "done" : "result"}}}`,
								runsIn: "chat",
								next: null,
							},
						},
					})
					board.automations.runNow("a1", person(ADA, SLOT), "run")
					const runner = makeLocalRunner(board)
					yield* runner.pass
					const asked = (bot: string) =>
						board.conversationRuns.of("automation", "a1", 5).find((each) => each.bot === bot)
					assert.strictEqual(asked(OWL)?.outside, 0)
					board.hosted.startChat({ id: "chat_adaowl00", bot: OWL, text: "Hi" }, person(ADA, 7))
					board.conversationRuns.sent(asked(OWL)?.id ?? "", "chat_adaowl00", SLOT)
					if (read) {
						board.bots.mark(OWL, SLOT, "a web page")
					}
					board.tasks.told("chat_adaowl00", { _tag: "Said", text: "A new price." }, SLOT)
					yield* runner.pass
					yield* runner.pass
					yield* runner.pass
					assert.include(asked(BOT)?.text ?? "", "Owl said: ")
					assert.strictEqual(asked(BOT)?.outside, read ? 1 : 0)
				}),
		)
	}
	it.effect("runs a reminder set for one moment, and turns it off once it is over", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(SLOT)
			const { board, runner, run, steps } = setUp({
				...big,
				trigger: { kind: "schedule", cron: "0 9 15 12 *", timezone: "UTC", once: SLOT },
				start: "nap",
				steps: {
					nap: { kind: "wait", seconds: 300, next: "done" },
					done: { kind: "end", result: "said" },
				},
			})
			const [admitted] = board.automations.tendSchedules(SLOT)
			assert.strictEqual(admitted?.outcome, "admitted")
			yield* runner.pass
			// it waits at its step, and is not stopped for being off
			yield* runner.pass
			assert.isNull(run("a1.1")?.endedHow)
			assert.isTrue(board.automations.get("a1")?.on)
			yield* TestClock.adjust(5 * 60_000)
			yield* runner.pass
			assert.strictEqual(run("a1.1")?.endedHow, "done")
			assert.deepStrictEqual(
				steps("a1.1").map(([step]) => step),
				["nap", "done"],
			)
			assert.isFalse(board.automations.get("a1")?.on)
			assert.deepStrictEqual(board.automations.tendSchedules(SLOT + HOUR), [])
		}),
	)
	it.effect("queues its word at the slot, and the answer becomes the run's output", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.hosted.make(
				{ id: BOT, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 2),
				DOOR,
			)
			board.hosted.made(BOT, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
			const runner = makeLocalRunner(board)
			const door = makeDoor(board)
			// Max sets its person a morning automation at the door
			door.act(
				{
					command: "TaskAdd",
					input: { prompt: "What's due today?", cron: "0 9 * * *", timezone: "UTC" },
				},
				{
					actor: actorOf(ADA, BOT, "mcp", MADE),
					link: (path) => path,
					newId: (type) => `${type}_01chatrun`,
				},
			)
			const id = "automation_01chatrun"
			// the slot comes round: the schedule admits one run, and kira's own pass queues the word
			yield* TestClock.setTime(SLOT)
			const [admitted] = board.automations.tendSchedules(SLOT)
			assert.strictEqual(admitted?.outcome, "admitted")
			const run = admitted?.outcome === "admitted" ? admitted.run : ""
			yield* runner.pass
			const [queued] = board.conversationRuns.of("automation", id, 5)
			assert.strictEqual(queued?.state, "due")
			assert.include(queued?.text ?? "", "What's due today?")
			// while it waits to be delivered, the runner's next look is when delivery gives up,
			// not a tick of its own
			assert.strictEqual(runner.nextDue(SLOT + 1), SLOT + SEND_GIVE_UP)
			// delivered into Ada's conversation with Max, where the bot answers, slowly
			board.hosted.startChat({ id: CHAT, bot: BOT, text: "Hi" }, person(ADA, 4))
			board.conversationRuns.sent(queued?.id ?? "", CHAT, SLOT + 2)
			// sent: no clock hurries it — its answer is the wake
			assert.isNull(runner.nextDue(SLOT + 3))
			board.tasks.told(CHAT, { _tag: "Said", text: "Three cards are due." }, SLOT + HOUR, 37)
			const [answer] = board.timeline.of(
				{ bot: BotId.make(BOT), take: 10, kind: "runs" },
				person(ADA, SLOT + HOUR),
			).did
			assert.strictEqual(answer?._tag === "Ran" ? answer.replySeq : undefined, 37)
			// answered, the run waits on nothing but the runner's next look: due now, with no other
			// run's write to ring the clock (a Durable Object has one alarm, and the scheduler runs
			// only the clocks whose next look is due)
			assert.strictEqual(runner.nextDue(SLOT + HOUR), SLOT + HOUR)
			yield* runner.pass
			// the run is done, the answer is kept with the conversation run it ended, and what the
			// bot said is the step's output
			assert.strictEqual(
				board.conversationRuns.of("automation", id, 5)[0]?.answer,
				"Three cards are due.",
			)
			assert.deepStrictEqual(
				[board.automations.run(run)?.endedHow, board.automations.run(run)?.why],
				["done", null],
			)
			const [chat] = board.automations.outputs.list(run)
			assert.deepStrictEqual(JSON.parse(chat?.output ?? "null"), { said: "Three cards are due." })
			// the bot's answer stays in its conversation with Ada, unread there: the inbox lists only
			// what waits on her (InboxRules.ts), and a bot's answer in a chat is not that
			assert.isEmpty(
				board.notices.inbox(ADA).entries.filter((entry) => entry.subjectType === "bot"),
			)
		}),
	)
})
describe("a local child result", () => {
	for (const [scenario, result] of [
		["live", "billing"],
		["dry", ""],
		["absent", undefined],
		["stopped", "billing"],
		["legacy", "billing"],
	] as const) {
		it.effect(`passes the actual End value through a restarted runner: ${scenario}`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const { board, runner } = setUp(
					{
						...big,
						start: "check",
						steps: {
							...big.steps,
							small: { kind: "end", ...(result === undefined ? {} : { result }) },
							done: { kind: "end", result: "other" },
						},
					},
					true,
				)
				const api = board.automations
				api.create({ id: "parent", title: "Parent" }, person(ADA, 6), "p")
				const reference = "{{nodes.classify.output.result}}"
				const saved = api.saveDraft(
					"parent",
					0,
					{
						...big,
						trigger: { kind: "manual" },
						start: "classify",
						steps: {
							classify: {
								kind: "sub",
								automation: "a1",
								...(scenario === "legacy" ? {} : { requireResult: true as const }),
								next: "test",
							},
							test: {
								kind: "if",
								rules: [
									{
										when: "matches",
										test: {
											all: [
												{
													value: "queue:" + reference,
													op: "is",
													to: "queue:" + (result ?? "billing"),
												},
											],
										},
										next: "matched",
									},
								],
								otherwise: "other",
							},
							matched: { kind: "end", result: reference },
							other: { kind: "end", result: "wrong" },
						},
					},
					person(ADA, 7),
					"draft",
				)
				assert.deepStrictEqual(saved.problems, [])
				api.turnOn("parent", 1, saved.digest, {}, person(ADA, 8), "enable")
				const started = api.runNow("parent", person(ADA, 9), "try", { dry: scenario === "dry" })
				const id = started.outcome === "admitted" ? started.run : ""
				yield* runner.pass
				assert.strictEqual(api.run(id)?.state, "waiting")
				if (scenario === "stopped") {
					api.stop(api.runs("a1")[0]?.id ?? "", person(ADA, 1001), "stop-child")
				}
				const restarted = makeLocalRunner(board)
				yield* restarted.pass
				yield* restarted.pass
				yield* restarted.pass
				const children = api.runs("a1")
				assert.lengthOf(children, 1)
				const visits = api.outputs.list(id)
				if (scenario === "legacy") {
					assert.deepStrictEqual(JSON.parse(visits[0]?.output ?? "null"), { run: children[0]?.id })
				} else if (scenario === "stopped") {
					assert.strictEqual(api.run(id)?.endedHow, "failed")
				} else if (result === undefined) {
					assert.strictEqual(api.run(id)?.endedHow, "failed")
					assert.include(api.run(id)?.why ?? "", "result")
				} else {
					assert.deepStrictEqual(
						visits.map((row) => row.step),
						["classify", "test", "matched"],
					)
					assert.deepStrictEqual(JSON.parse(visits[0]?.output ?? "null"), {
						run: children[0]?.id,
						result,
					})
					assert.strictEqual(visits.at(-1)?.output, JSON.stringify({ result }))
				}
			}),
		)
	}
})

describe("a local call with required text", () => {
	for (const value of ["billing", "", 42, undefined]) {
		it.effect("maps only declared fields for " + String(value), () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(1000)
				const { board, runner, deliver, run } = setUp(
					{
						...big,
						start: "call",
						steps: {
							call: {
								kind: "sub",
								automation: "child",
								mapping: [
									{ name: "text", kind: "path", value: "trigger.body.subject" },
									{ name: "label", kind: "literal", value: "queue" },
								],
								requireResult: true,
								next: "done",
							},
							done: { kind: "end", result: "{{nodes.call.output.result}}" },
						},
					},
					false,
					memory(),
					{
						...big,
						trigger: { kind: "manual", inputs: ["text", "label"] },
						start: "answer",
						steps: {
							answer: {
								kind: "end",
								result: "{{trigger.body.label}}:{{trigger.body.text}}:{{trigger.body.private}}",
							},
						},
					},
				)
				const api = board.automations
				const id = deliver({
					private: "unrelated",
					...(value === undefined ? {} : { subject: value }),
				})
				yield* runner.pass
				if (typeof value !== "string") {
					assert.lengthOf(api.runs("child"), 0)
					assert.strictEqual(run(id)?.endedHow, "failed")
					assert.include(run(id)?.why ?? "", "text")
					return
				}
				const child = api.runs("child")[0]
				assert.isDefined(child)
				assert.deepStrictEqual(api.child(id, "call", 1, 1001), {
					outcome: "admitted",
					run: child?.id,
				})
				yield* makeLocalRunner(board).pass
				yield* runner.pass
				assert.lengthOf(api.runs("child"), 1)
				assert.strictEqual(
					api.outputs.list(id).at(-1)?.output,
					JSON.stringify({ result: "queue:" + value + ":" }),
				)
				assert.throws(() => api.runNow("child", person(ADA, 1002), "manual"), /inputs/u)
			}),
		)
	}
})
it.effect("checks the live input names again and keeps mapped dry calls dry", () =>
	Effect.gen(function* () {
		yield* TestClock.setTime(1000)
		const child: Definition = {
			...big,
			trigger: { kind: "manual", inputs: ["text"] },
			start: "answer",
			steps: { answer: { kind: "end", result: "{{trigger.body.text}}" } },
		}
		const parent: Definition = {
			...big,
			trigger: { kind: "manual" },
			start: "call",
			steps: {
				call: {
					kind: "sub",
					automation: "child",
					mapping: [{ name: "text", kind: "literal", value: "billing" }],
					next: null,
				},
			},
		}
		const { board, runner } = setUp(parent, false, memory(), child)
		const api = board.automations
		api.runNow("a1", person(ADA, 10), "dry", { dry: true })
		yield* runner.pass
		yield* runner.pass
		yield* runner.pass
		assert.isTrue(api.runs("child")[0]?.dry)
		const changed = api.saveDraft(
			"child",
			1,
			{ ...child, trigger: { kind: "manual", inputs: ["subject"] } },
			person(ADA, 11),
			"rename",
		)
		api.turnOn("child", 2, changed.digest, {}, person(ADA, 12), "on-again")
		const started = api.runNow("a1", person(ADA, 13), "live")
		yield* runner.pass
		assert.lengthOf(api.runs("child"), 1)
		assert.include(api.run(started.outcome === "admitted" ? started.run : "")?.why ?? "", "subject")
	}),
)
describe("one-time action examples", () => {
	const example = { step: "file", result: { issue: { key: "KIR-12" } } }
	const flow: Definition = {
		...big,
		trigger: { kind: "manual" },
		start: "file",
		steps: {
			file: { kind: "act", command: "IssueFile", input: { title: "Test" }, next: "check" },
			check: {
				kind: "if",
				rules: [
					{
						when: "matches",
						test: { all: [{ op: "is", value: "{{nodes.file.output.issue.key}}", to: "KIR-12" }] },
						next: "yes",
					},
				],
				otherwise: "no",
			},
			yes: { kind: "end", result: "yes" },
			no: { kind: "end", result: "no" },
		},
	}
	it.effect("uses a supplied object only for this try and keeps the proposed write", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board } = setUp(flow)
			const api = board.automations
			for (const [key, result, branch] of [
				["full", example.result, "yes"],
				["empty", {}, "no"],
				["plain", undefined, "no"],
			] as const) {
				const started = api.runNow("a1", person(ADA, 10), key, {
					version: 1,
					dry: true,
					...(result === undefined ? {} : { examples: [{ step: "file", result }] }),
				})
				const id = started.outcome === "admitted" ? started.run : ""
				yield* makeLocalRunner(board).pass
				const visits = api.outputs.list(id)
				assert.deepStrictEqual(
					visits.map((row) => row.step),
					["file", "check", branch],
				)
				assert.deepStrictEqual(JSON.parse(visits[0]?.output ?? "null"), {
					dry: true,
					would_do: { command: "IssueFile", input: { title: "Test" } },
					...(result === undefined ? {} : { example: result }),
				})
				assert.isUndefined(board.issues.byNumber(1))
			}
		}),
	)
	it.effect("resumes a partial try with only the selected example used", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const { board, run, steps } = setUp({
				...flow,
				steps: {
					...flow.steps,
					yes: { kind: "act", command: "IssueFile", input: { title: "Later" }, next: null },
				},
			})
			const api = board.automations
			const started = api.runNow("a1", person(ADA, 10), "partial", {
				version: 1,
				dry: true,
				step: "file",
				examples: [example, { ...example, step: "yes" }],
			})
			const id = started.outcome === "admitted" ? started.run : ""
			assert.isTrue(api.startedHere(id, 11))
			yield* makeLocalRunner(board).pass
			assert.deepStrictEqual(steps(id), [["file", false]])
			assert.deepStrictEqual(run(id)?.result, [
				{
					step: "file",
					would: { command: "IssueFile", input: { title: "Test" }, exampleUsed: true },
				},
				{ step: "yes", would: { exampleSkipped: true } },
			])
			assert.isUndefined(board.issues.byNumber(1))
		}),
	)
	it.effect("compares two private cases even when successful branches converge", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1000)
			const draft = (key: string): Definition => ({
				...flow,
				steps: {
					file: { kind: "act", command: "IssueFile", input: { title: "Synthetic" }, next: "check" },
					check: {
						kind: "if",
						rules: [key, "KIR-13"].map((to) => ({
							when: to,
							test: { all: [{ op: "is" as const, value: "{{nodes.file.output.issue.key}}", to }] },
							next: "done",
						})),
						otherwise: "done",
					},
					done: { kind: "end" },
				},
			})
			const cases = [
				{ name: "Filed", result: example.result, expected: "rule 1" },
				{ name: "Missing", result: {}, expected: "default" },
			] as const
			for (const [revision, key] of [
				[1, "KIR-12"],
				[2, "KIR-99"],
			] as const) {
				const definition = draft(key)
				const check = definition.steps["check"]
				if (check?.kind !== "if") {
					throw new Error("The expected condition is missing.")
				}
				// Label edges in a private copy for the pure decision. The real runner sees the unchanged draft.
				const probe: Definition = {
					...definition,
					steps: {
						...definition.steps,
						check: {
							...check,
							otherwise: "default",
							rules: check.rules.map((rule, index) => ({ ...rule, next: "rule " + (index + 1) })),
						},
					},
				}
				const { board, runner, run } = setUp(draft("KIR-12"))
				const api = board.automations
				if (revision === 2) {
					api.saveDraft("a1", 1, definition, person(ADA, 6), "edit")
				}
				for (const test of cases) {
					const start = api.runNow("a1", person(ADA, 7), test.name, {
						version: revision,
						dry: true,
						examples: [{ step: "file", result: test.result }],
					})
					const id = start.outcome === "admitted" ? start.run : ""
					yield* runner.pass
					assert.strictEqual(run(id)?.version, revision)
					assert.strictEqual(run(id)?.state, "ended")
					const trace = api.outputs.list(id)
					assert.deepStrictEqual(
						trace.map(({ step, visit }) => [step, visit]),
						[
							["file", 1],
							["check", 1],
							["done", 1],
						],
					)
					const actual = turnOf(probe, "check", {
						trigger: null,
						outputs: new Map([["file", test.result]]),
					})
					assert.strictEqual(
						actual._tag === "Go" && actual.to === test.expected,
						revision === 1 || test.name === "Missing",
					)
					assert.isUndefined(board.issues.byNumber(1))
				}
			}
		}),
	)
	it("refuses live, unversioned, duplicate, unknown, oversized and unsupported examples before admission", () => {
		const { board } = setUp(flow)
		const api = board.automations
		const examples = [example]
		for (const options of [
			{ version: 1, examples },
			{ dry: true, examples },
			...[
				[example, example],
				[{ ...example, step: "check" }],
				[{ ...example, step: "unknown" }],
				[{ step: "file", result: { text: "x".repeat(20_001) } }],
			].map((list) => ({ dry: true, version: 1, examples: list })),
		]) {
			assert.throws(() => api.runNow("a1", person(ADA, 10), "bad", options))
		}
		assert.isEmpty(api.runs("a1"))
		const other = setUp({
			...flow,
			start: "wait",
			steps: { ...flow.steps, wait: { kind: "wait", seconds: 10, next: "file" } },
		})
		assert.throws(() =>
			other.board.automations.runNow("a1", person(ADA, 10), "bad", {
				dry: true,
				version: 1,
				examples,
			}),
		)
	})
})
