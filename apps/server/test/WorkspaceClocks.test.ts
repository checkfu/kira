import { actorOf } from "@kira/board/Bots"
import { makeBoard } from "@kira/board/Board"
import { makeDoor } from "@kira/board/Door"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import type { HostTurn } from "../src/Checkfu.ts"
import { Board, Host, Pulse } from "../src/Services.ts"
import { SEED_KEY, makeSeedRoute } from "../src/SeedRoute.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import type { Alarm } from "../src/Scheduler.ts"
import type { ClockStorage } from "../src/WorkspaceClocks.ts"
import { NO_BACKUPS, NO_PUSHES, NO_THUMBS, seedBucket } from "./Backups.ts"

// The workspace's alarm, rung as the object rings it: a change sets it, and when its moment comes
// the clock that asked for it does its work. The storage is a stand-in; the clocks, their list and
// the scheduler are the ones the object runs.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000000000000000000000000000001"
const HOUR = 60 * 60_000
const MINUTE = 60_000
const DAY = 24 * HOUR
const START = Date.UTC(2026, 11, 14)
/** 2026-12-14, a Monday, 08:00 UTC, and nine that day. */
const MONDAY_8 = Date.UTC(2026, 11, 14, 8)
const NINE = MONDAY_8 + HOUR

/** When the object is to be woken; null while nothing has asked. */
interface Rings {
	at: number | null
}

/** The object's one alarm, and a few numbers by name. */
const stored = () => {
	const kept = new Map<string, number>()
	const alarm: Rings = { at: null }
	const held: Alarm = {
		get: Effect.sync(() => alarm.at),
		// the platform refuses a time of 0 or less
		set: (at) =>
			at <= 0
				? Effect.die(new TypeError("setAlarm() cannot be called with an alarm time <= 0"))
				: Effect.sync(() => void (alarm.at = at)),
		clear: Effect.sync(() => void (alarm.at = null)),
	}
	const storage: ClockStorage = {
		get: (key) => Promise.resolve(kept.get(key)),
		put: (key, at) => {
			kept.set(key, at)
			return Promise.resolve()
		},
		delete: (key) => Promise.resolve(kept.delete(key)),
	}
	return { alarm, held, storage }
}

const workspace = (empty = false) => {
	const sql = memory()
	const board = makeBoard(sql)
	if (!empty) {
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	}
	const { alarm, held, storage } = stored()
	const { scheduler } = Effect.runSync(
		makeWorkspaceClocks({
			backups: NO_BACKUPS,
			pushes: NO_PUSHES,
			files: NO_PUSHES,
			gitHub: [],
			pictures: NO_PUSHES,
			machines: NO_PUSHES,
			machineActs: NO_PUSHES,
			resumes: NO_PUSHES,
			thumbs: NO_THUMBS,
			erase: () => Effect.succeed(true),
			storage,
			alarm: held,
			runner: Effect.runSync(makeAutomationRunner().pipe(Effect.provideService(Board, board))),
			settle: Effect.void,
			later: (work) => work,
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
	return { sql, board, alarm, scheduler, ringWhenDue }
}

describe("the workspace's alarm", () => {
	it.effect("tidies the old runs of a busy automation, a day at a time", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { sql, board, alarm, scheduler, ringWhenDue } = workspace()
			board.automations.create({ id: "a1", title: "Busy" }, person(ADA, 3), "a1")
			yield* scheduler.wake
			assert.isNull(alarm.at)
			sql.run("UPDATE automations SET runs = 600 WHERE id = 'a1'")
			sql.run(
				`INSERT INTO automation_runs (id, automation, number, version, cause, trigger_key, for_person,
					budget, state, ended_how, created_at, started_at, ended_at)
				VALUES ('a1.1', 'a1', 1, 1, '{"kind":"manual"}', 'k', ?, 1, 'ended', 'done', 4, 5, 6)`,
				ADA,
			)
			yield* scheduler.wake
			assert.strictEqual(yield* ringWhenDue, START)
			assert.isUndefined(board.automations.run("a1.1"))
			assert.strictEqual(alarm.at, START + DAY)
		}),
	)

	it.effect("lets go of a doc's words, kept for a public link, as the link ends", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { sql, board, alarm, scheduler, ringWhenDue } = workspace()
			board.docs.create({ id: "d", title: "Plan", text: "Secret words." }, person(ADA, START), "d")
			board.publicLinks.make(
				{
					id: "link_a",
					digest: "a".repeat(64),
					item: { kind: "doc", id: "d" },
					version: null,
					expiresAt: START + DAY,
					site: null,
					confirmed: null,
					keys: null,
				},
				person(ADA, START),
			)
			const kept = () => JSON.stringify(sql.all("SELECT kept FROM public_links"))
			assert.include(kept(), "Secret words.")
			yield* scheduler.wake
			assert.strictEqual(yield* ringWhenDue, START + DAY)
			assert.strictEqual(kept(), '[{"kept":null}]')
			assert.isNull(alarm.at)
		}),
	)

	it.effect("wakes an idle workspace for an admitted run in a restored backup", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { board: donor } = workspace()
			const actor = person(ADA, START)
			donor.automations.create({ id: "a1", title: "Local" }, actor, "a1")
			const saved = donor.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "UTC" },
					start: "done",
					steps: { done: { kind: "end", result: "finished" } },
					bot: CLAUDE,
					budget: 0,
				},
				actor,
				"draft",
			)
			donor.automations.turnOn("a1", 1, saved.digest, {}, actor, "on")
			assert.strictEqual(
				donor.automations.runNow("a1", actor, "test", { dry: true }).outcome,
				"admitted",
			)
			const { board, alarm, scheduler, ringWhenDue } = workspace(true)
			const seed = makeSeedRoute(
				board,
				seedBucket(new Map([[SEED_KEY, JSON.stringify(donor.backup())]])),
				scheduler.wake,
			)
			assert.strictEqual((yield* seed).status, 200)
			assert.strictEqual(alarm.at, START)
			yield* ringWhenDue
			assert.deepStrictEqual(
				board.automations.runs("a1").map((run) => run.endedHow),
				["done"],
			)
			assert.strictEqual(alarm.at, NINE)
			const again = workspace(true)
			const restored = yield* makeSeedRoute(
				again.board,
				seedBucket(new Map([[SEED_KEY, JSON.stringify(board.backup())]])),
				again.scheduler.wake,
			)
			assert.strictEqual(restored.status, 200)
			assert.strictEqual(again.alarm.at, NINE)
			assert.deepStrictEqual(again.board.automations.runs("a1"), board.automations.runs("a1"))
		}),
	)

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

// SEEN: a step that messages a bot waited for ever once its bot had answered. The local clock
// asked for no ring while the conversation's run was answered, stopped or failed, and no other
// clock did: a Durable Object has one alarm, and the scheduler runs only the clocks whose next
// look is due. The tests that missed it rang the runner by hand.
describe("a step that messages a bot", () => {
	it.effect(
		"ends with the answer by the alarm alone: the slot, the word, the answer, the run",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.hosted.make(
					{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 2),
					"https://door",
				)
				board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
				// Ada's one conversation with Max, with its run on the host, at rest: it answered "Hi"
				board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi", main: true }, person(ADA, 4))
				board.hosted.attach(CHAT, "sesn_1", 5)
				board.hosted.stood(CHAT, "idle", 6)
				// what they said so far is kept for search: no clock has that left to do
				for (const due of board.said.due(1)) {
					board.said.keep(due, [])
				}
				const words: Array<string> = []
				const { alarm, held, storage } = stored()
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
					erase: () => Effect.succeed(true),
					storage,
					alarm: held,
					runner: yield* makeAutomationRunner().pipe(Effect.provideService(Board, board)),
					settle: Effect.void,
					later: (work) => work,
				}).pipe(
					Effect.provide([
						Layer.succeed(Board, board),
						Layer.succeed(Pulse, { tell: Effect.void }),
						// the host: it takes each word into the conversation's run, and has the bot answer
						Layer.mock(Host)({
							message: (_run: string, text: string) =>
								Effect.sync(() => {
									words.push(text)
									return "asked" as const
								}),
							latest: () =>
								Effect.succeed({
									turn: "ready",
									said: "Three cards are due.",
									asks: false,
								} satisfies HostTurn),
							wordsSaid: () => Effect.succeed([]),
							used: () => Effect.succeed(0),
							turnCosts: () => Effect.succeed([]),
							capRead: () => Effect.succeed({ capped: false, carried: 0 }),
							carryOn: () => Effect.void,
							wanted: () => Effect.succeed("send_channel_message"),
							asks: () => Effect.succeed([]),
							confirm: () => Effect.void,
							interrupt: () => Effect.void,
						}),
					]),
				)
				/** The platform's part: the alarm rings when it is set for, up to a moment. */
				const ringUntil = (end: number) =>
					Effect.gen(function* () {
						while (alarm.at !== null && alarm.at <= end) {
							yield* TestClock.setTime(alarm.at)
							alarm.at = null
							yield* scheduler.ring
						}
					})
				// Max sets Ada a morning automation at the door: on at once, next at nine
				yield* TestClock.setTime(MONDAY_8)
				makeDoor(board).act(
					{
						command: "TaskAdd",
						input: { prompt: "What's due today?", cron: "0 9 * * *", timezone: "UTC" },
					},
					{
						actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
						link: (path) => path,
						newId: (type) => `${type}_01roundtrip`,
					},
				)
				const id = "automation_01roundtrip"
				yield* scheduler.wake
				assert.strictEqual(alarm.at, NINE)
				// nine: the schedule admits a run, the local clock queues its word, the host takes it
				yield* ringUntil(NINE)
				const [queued] = board.automations.runs(id)
				assert.isDefined(queued)
				// its step waits for the answer
				assert.strictEqual(queued?.state, "waiting")
				assert.strictEqual(board.conversationRuns.of("automation", id, 5)[0]?.state, "sent")
				assert.lengthOf(words, 1)
				assert.include(words[0] ?? "", "What's due today?")
				// nothing is rung for by hand from here: the alarm asks for the answer, and once it is
				// given the local clock is due again, so the run ends within the minute
				yield* ringUntil(NINE + 2 * MINUTE)
				const [answered] = board.conversationRuns.of("automation", id, 5)
				assert.deepStrictEqual(
					[answered?.state, answered?.answer],
					["answered", "Three cards are due."],
				)
				const ended = board.automations.run(queued?.id ?? "")
				assert.deepStrictEqual([ended?.endedHow, ended?.why], ["done", null])
				const [output] = board.automations.outputs.list(queued?.id ?? "")
				assert.deepStrictEqual(
					yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Json))(output?.output ?? "null"),
					{ said: "Three cards are due." },
				)
				// Ada hears the answer, and the alarm waits for tomorrow's nine: nothing is left to ring for
				assert.deepStrictEqual(toldTo(sql, ADA, "bot"), ["Three cards are due."])
				assert.strictEqual(alarm.at, NINE + DAY)
			}),
	)
})
