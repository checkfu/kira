import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import { Board, Pulse } from "../src/Services.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import type { ClockStorage } from "../src/WorkspaceClocks.ts"

// The workspace's alarm, rung as the object rings it: a change sets it, and when its moment comes
// the clock that asked for it does its work. The storage is a stand-in; the clocks, their list and
// the scheduler are the ones the object runs.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const START = Date.UTC(2026, 11, 14)

/** When the object is to be woken; null while nothing has asked. */
interface Alarm {
	at: number | null
}

/** The object's storage: one alarm, and a few numbers by name. */
const stored = () => {
	const kept = new Map<string, number>()
	const alarm: Alarm = { at: null }
	const storage: ClockStorage = {
		getAlarm: () => Promise.resolve(alarm.at),
		// the platform refuses a time of 0 or less
		setAlarm: (at) => {
			if (at <= 0) {
				return Promise.reject(new TypeError("setAlarm() cannot be called with an alarm time <= 0"))
			}
			alarm.at = at
			return Promise.resolve()
		},
		deleteAlarm: () => {
			alarm.at = null
			return Promise.resolve()
		},
		get: (key) => Promise.resolve(kept.get(key)),
		put: (key, at) => {
			kept.set(key, at)
			return Promise.resolve()
		},
		delete: (key) => Promise.resolve(kept.delete(key)),
	}
	return { alarm, storage }
}

const workspace = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	const { alarm, storage } = stored()
	const { scheduler } = Effect.runSync(
		makeWorkspaceClocks({
			erase: () => Effect.succeed(true),
			storage,
			runner: Effect.runSync(makeAutomationRunner().pipe(Effect.provideService(Board, board))),
			settle: Effect.void,
			other: Effect.succeed(null),
		}).pipe(
			Effect.provide([Layer.succeed(Board, board), Layer.succeed(Pulse, { tell: Effect.void })]),
		),
	)
	/** The platform's part: time goes on to when the alarm is set for, and it rings. */
	const ringWhenDue = Effect.gen(function* () {
		const { at } = alarm
		assert.isNotNull(at)
		if (at !== null) {
			yield* TestClock.setTime(at)
			alarm.at = null
			yield* scheduler.ring
		}
		return at
	})
	return { board, alarm, scheduler, ringWhenDue }
}

describe("the workspace's alarm", () => {
	it.effect("asks a queue never asked at once, and answers the change that woke it", () =>
		Effect.gen(function* () {
			const { board, alarm, scheduler, ringWhenDue } = workspace()
			yield* TestClock.setTime(START)
			board.automations.create({ id: "q1", title: "Work urgent" }, person(ADA, START), "q1")
			const saved = board.automations.saveDraft(
				"q1",
				0,
				{
					trigger: {
						kind: "queue",
						view: "lake_issues",
						filters: [{ column: "priority", op: "eq", value: "urgent" }],
						on: ["issue"],
					},
					start: "work",
					steps: { work: { kind: "agent", prompt: "Work it.", next: null } },
					bot: CLAUDE,
					budget: 50,
				},
				person(ADA, START),
				"q1-draft",
			)
			board.automations.turnOn("q1", 1, saved.digest, {}, person(ADA, START), "q1-on", "work")
			board.issues.file({ id: "i1", title: "Down", priority: "urgent" }, person(ADA, START), "i1")
			// the change that wakes the clocks answers; the queue is due now, not at 0
			yield* scheduler.wake
			assert.strictEqual(alarm.at, START)
			assert.strictEqual(yield* ringWhenDue, START)
			assert.deepStrictEqual(
				board.automations.runs("q1").map((run) => run.triggerKey),
				["queue:i1"],
			)
		}),
	)

	it.effect("tells of an issue nearly late, then late, each as its moment comes", () =>
		Effect.gen(function* () {
			const { board, alarm, scheduler, ringWhenDue } = workspace()
			yield* TestClock.setTime(START)
			for (const event of ["sla_soon", "sla_breached"] as const) {
				board.automations.create({ id: event, title: event }, person(ADA, START), event)
				const saved = board.automations.saveDraft(
					event,
					0,
					{
						trigger: { kind: "event", on: "issue", when: { kind: "happens", event } },
						start: "say",
						steps: { say: { kind: "agent", prompt: "Say so.", next: null } },
						bot: CLAUDE,
						budget: 50,
					},
					person(ADA, START),
					`${event}-draft`,
				)
				board.automations.turnOn(event, 1, saved.digest, {}, person(ADA, START), `${event}-on`)
			}
			board.slas.keep(
				{ id: "s1", project: null, conditions: [], to: "done", hours: 4 },
				person(ADA, START),
				"sla",
			)
			yield* scheduler.wake
			assert.isNull(alarm.at)
			board.issues.file({ id: "i1", title: "Down" }, person(ADA, START), "i1")
			yield* scheduler.wake
			const runs = () => ["sla_soon", "sla_breached"].map((id) => board.automations.runs(id).length)
			assert.strictEqual(yield* ringWhenDue, START + 3 * HOUR)
			assert.deepStrictEqual(runs(), [1, 0])
			assert.strictEqual(yield* ringWhenDue, START + 4 * HOUR)
			assert.deepStrictEqual(runs(), [1, 1])
		}),
	)

	it.effect("closes stale issues once a person turns that on", () =>
		Effect.gen(function* () {
			const { board, scheduler, ringWhenDue } = workspace()
			board.issues.file({ id: "i1", title: "Old", status: "todo" }, person(ADA, START), "i1")
			yield* TestClock.setTime(START + 90 * DAY)
			board.stale.set(
				"close_stale",
				null,
				{ _tag: "After", months: 1, statuses: ["todo"] },
				person(ADA, START + 90 * DAY),
				"on",
			)
			yield* scheduler.wake
			yield* ringWhenDue
			assert.strictEqual(board.issues.get("i1")?.status, "canceled")
		}),
	)
})
