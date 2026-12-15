import type { Definition } from "@kira/board/Automations"
import { makeBoard } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { makeLocalRunner } from "../src/AutomationLocalRunner.ts"

// A flow of steps that need no agent service is run here, step by step, through the same door.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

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
const setUp = (definition: Definition = big, manual = false) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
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
	let clock = 1000
	const runner = makeLocalRunner(board, () => clock)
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
		later: (ms: number) => void (clock += ms),
	}
}

describe("a flow Kira runs itself", () => {
	it.effect("takes the path its rule picks, acts through the door, and ends done", () =>
		Effect.gen(function* () {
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
			later(30_000)
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "waiting")
			later(31_000)
			yield* runner.pass
			assert.strictEqual(run(id)?.endedHow, "done")
			assert.strictEqual(board.issues.byNumber(1)?.title, "After")
		}),
	)

	it.effect("waits for a person's yes in their inbox, and goes the way they answer", () =>
		Effect.gen(function* () {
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
			later(10_000)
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

	it.effect("says what a try would do, and does nothing", () =>
		Effect.gen(function* () {
			const { board, runner, run, steps } = setUp({ ...big, start: "file" }, true)
			const queued = board.automations.runNow("a1", person(ADA, 6), "k1", { dry: true })
			const id = queued.outcome === "admitted" ? queued.run : ""
			yield* runner.pass
			assert.strictEqual(run(id)?.state, "ended")
			assert.strictEqual(board.issues.byNumber(1), undefined)
			assert.strictEqual(steps(id).at(0)?.[0], "file")
			// and the run keeps what it would have done, as a try on the agent service does
			assert.deepStrictEqual(
				run(id)?.result?.map((each) => each.step),
				["file"],
			)
		}),
	)

	it.effect("is stopped when a person stops it, and never counted as an error", () =>
		Effect.gen(function* () {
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
			later(60_000)
			assert.strictEqual(runner.nextDue(61_000), 1000 + 4 * 60 * 60 * 1000)
			makeDoor(board).answer(open[0]?.id ?? "", true, person(ADA, 41))
			assert.strictEqual(runner.nextDue(62_000), 62_000)
		}),
	)

	it.effect(
		"after the long wait is told it sleeps until the yes expires, and the pass then ends it",
		() =>
			Effect.gen(function* () {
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
				later(told + 60_000 - 1000)
				yield* runner.pass
				assert.strictEqual(runner.nextDue(told + 60_000), expires)
				// after it expires one pass ends it, and nothing is due
				later(expires + 1000 - (told + 60_000))
				assert.strictEqual(runner.nextDue(expires + 1000), expires + 1000)
				yield* runner.pass
				assert.strictEqual(run(id)?.endedHow, "failed")
				assert.isNull(runner.nextDue(expires + 2000))
			}),
	)
})

// With only steps Kira does itself an automation needs no bot: it runs as whoever turns it on.
describe("a flow with no bot", () => {
	const BEN = "ben@example.com"
	const flow: Definition = {
		trigger: { kind: "manual" },
		start: "file",
		steps: {
			file: { kind: "act", command: "IssueFile", input: { title: "Weekly tidy" }, next: "say" },
			say: {
				kind: "act",
				command: "MessagePost",
				input: { channel: "general", body: "Filed it. Please look." },
				next: null,
			},
		},
		bot: "",
		budget: 0,
	}
	const begun = (definition: Definition = flow) => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 2))
		board.channels.create({ id: "general", title: "general" }, person(ADA, 2), "general")
		board.automations.create({ id: "a1", title: "Tidy" }, person(ADA, 3), "a1")
		const saved = board.automations.saveDraft("a1", 0, definition, person(ADA, 4), "d1")
		return { board, saved, runner: makeLocalRunner(board, () => 1000) }
	}

	it.effect("acts as the person who turned it on, through the automation, and is undone", () =>
		Effect.gen(function* () {
			const { board, saved, runner } = begun()
			assert.deepStrictEqual(saved.problems, [])
			board.automations.turnOn("a1", 1, saved.digest, {}, person(BEN, 5), "on")
			assert.throws(() => board.automations.runNow("a1", person(ADA, 6), "no"), "runs as Ben")
			const admitted = board.automations.runNow("a1", person(BEN, 7), "r1")
			yield* runner.pass
			const run = admitted.outcome === "admitted" ? admitted.run : ""
			assert.strictEqual(board.automations.run(run)?.endedHow, "done")
			const issue = board.issues.byNumber(1)
			const [made] = board.history("issue", issue?.id ?? "")
			assert.deepStrictEqual([made?.by, made?.kind, made?.run?.id], [BEN, "person", run])
			// its words in a channel say the automation wrote them
			const [said] = board.messages.thread("channel", "general")
			assert.deepStrictEqual([said?.author, said?.through], [BEN, "Tidy"])
			// and what only a person's own hand may do, it may not
			assert.throws(
				() => board.automations.turnOn("a1", 1, saved.digest, {}, { ...person(BEN, 8), run }, "x"),
				"person",
			)
			board.undo(made?.seq ?? 0, person(ADA, 2000), "undo")
			assert.isTrue(board.issues.get(issue?.id ?? "")?.archived)
		}),
	)

	it("is taken over by whoever turns it on next, and its person is told", () => {
		const { board, saved } = begun()
		const runsAs = () => {
			const automation = board.automations.get("a1")
			return automation === undefined ? undefined : board.automations.runsAs(automation)
		}
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
		assert.strictEqual(runsAs(), ADA)
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BEN, 6), "on2")
		assert.strictEqual(runsAs(), BEN)
		assert.strictEqual(board.notices.inbox(ADA).entries[0]?.latest, "automation_taken")
	})

	it("asks for a bot once a step needs one, a coding session's too", () => {
		for (const step of [
			{ kind: "agent", prompt: "Think.", next: null },
			{ kind: "act", command: "CodeStart", input: { prompt: "Fix it." }, next: null },
		] as const) {
			const { saved } = begun({ ...flow, start: "one", steps: { one: step } })
			assert.include(
				saved.problems.map((problem) => problem.why),
				"Pick who it runs as.",
			)
		}
	})

	it.effect("never starts itself again, by what it did as its person", () =>
		Effect.gen(function* () {
			const { board, saved, runner } = begun({
				...flow,
				trigger: { kind: "event", on: "issue", when: { kind: "created" } },
			})
			assert.deepStrictEqual(saved.problems, [])
			board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
			board.issues.file({ id: "i1", title: "By hand" }, person(ADA, 6), "i1")
			yield* runner.pass
			yield* runner.pass
			assert.isDefined(board.issues.byNumber(2))
			assert.lengthOf(board.automations.runs("a1"), 1)
			assert.isUndefined(board.issues.byNumber(3))
		}),
	)

	it.effect("waits for its own person's yes", () =>
		Effect.gen(function* () {
			const { board, saved, runner } = begun({
				...flow,
				start: "ask",
				steps: {
					ask: { kind: "approve", message: "File it?", yes: "file", no: null },
					...flow.steps,
				},
			})
			board.automations.turnOn("a1", 1, saved.digest, {}, person(BEN, 5), "on")
			board.automations.runNow("a1", person(BEN, 7), "r1")
			yield* runner.pass
			const [asked] = board.approvals.open(1001)
			assert.deepStrictEqual([asked?.bot, asked?.for], [BEN, BEN])
			assert.throws(() => makeDoor(board).answer(asked?.id ?? "", true, person(ADA, 1002)), "Ben")
			makeDoor(board).answer(asked?.id ?? "", true, person(BEN, 1003))
			yield* runner.pass
			assert.isDefined(board.issues.byNumber(1))
		}),
	)
})
