import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { taskLifeOf } from "../src/BotTasks.ts"
import type { TaskLife } from "../src/BotTasks.ts"
import { isRefused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot's task, as a table: paused or scheduled, against every move the board offers on a task,
// and where it lands. Each cell is what the board does. A new state, or a new method on the
// board's tasks, does not compile until it is placed here.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
/** 2026-12-14, a Monday, 08:00 UTC: the task is set for 09:00 on weekdays. */
const MONDAY_8 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const ada = (at: number) => person(ADA, at)

type State = TaskLife["_tag"]

/** A task brought to each state by the board's own moves. */
const REACH = {
	Scheduled: () => undefined,
	Paused: ({ tasks }) => void tasks.edit(TASK, { paused: true }, ada(MONDAY_8 + 1)),
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a task's life, each made once on a task in some state. */
const MOVES = {
	"edit: pause": ({ tasks }) => void tasks.edit(TASK, { paused: true }, ada(MONDAY_8 + 2)),
	"edit: resume": ({ tasks }) => void tasks.edit(TASK, { paused: false }, ada(MONDAY_8 + 2)),
	"edit: another schedule": ({ tasks }) =>
		void tasks.edit(TASK, { cron: "30 10 * * *" }, ada(MONDAY_8 + 2)),
	"edit: other words": ({ tasks }) =>
		void tasks.edit(TASK, { prompt: "What changed?" }, ada(MONDAY_8 + 2)),
	"due, before its time": ({ tasks }) => void tasks.due(MONDAY_8 + 2),
	"due, at its time": ({ tasks }) => void tasks.due(MONDAY_8 + HOUR),
	"add again": ({ tasks }) =>
		void tasks.add(
			{ id: TASK, bot: MAX, prompt: "What's due today?", cron: "0 9 * * 1-5", timezone: "UTC" },
			ada(MONDAY_8 + 2),
		),
	"ranBadly: once": ({ tasks }) => tasks.ranBadly(TASK, MONDAY_8 + 2),
	"ranBadly: three times in a row": ({ tasks }) => {
		for (const later of [2, 3, 4]) {
			tasks.ranBadly(TASK, MONDAY_8 + later)
		}
	},
	remove: ({ tasks }) => tasks.remove(TASK, ada(MONDAY_8 + 2)),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's tasks have moves a task's life and is in the table, or is here for not
 * doing so. A new method fails to compile at `EVERY_METHOD` until it is put in one of the two.
 */
const MOVED_BY = ["add", "edit", "remove", "due", "ranBadly"] as const
const NOT_MOVES = {
	get: "a read",
	of: "a read: a bot's tasks",
	nextDue: "a read: when the soonest task comes round",
	listening: "a read, of chats",
	unheard: "a read, of chats",
	wokenByOthers: "a read, of chats",
	wokenBy: "a read, of who woke its chats",
	told: "a chat a task started was answered: its person hears, the task is not touched",
	followCode: "a bot follows a coding session it started: nothing of a task",
	following: "a read",
	codeWaiting: "a read",
	codeHeard: "a followed coding session was heard of: nothing of a task",
	runNow: "a chat starts now, as its person asked: its schedule is as it was",
	history: "a read: the times it ran",
	namedDue: "a read: when a bot that messages name may be woken",
	waitingOnYes:
		"a chat kira woke its bot in waits for a yes: its person hears, the task is not touched",
	waitsNoMore: "a chat waits on no yes now: its person is told so no more, the task is not touched",
	formDeclined: "a server's form was declined in a chat: its person hears, the task is not touched",
	away: "a chat its machine never came for is skipped: its person hears, the task is not touched",
	goesOn: "a chat is set going again: nothing of a task",
	wakeNamed: "a chat starts for a bot that messages name: nothing of a task",
	neverSent: "a time of a task never reached its bot: its person hears, the task is not touched",
} as const
type Unplaced = Exclude<keyof Board["tasks"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Ada, her bot Max made on the host, and its weekday-morning task, set at 08:00 on a Monday. */
const withTask = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.tasks.add(
		{ id: TASK, bot: MAX, prompt: "What's due today?", cron: "0 9 * * 1-5", timezone: "UTC" },
		ada(MONDAY_8),
	)
	return { sql, board }
}

/** A task's state, with its time when it has one, as hours after that Monday 08:00. */
const stateOf = (board: Board): string => {
	const task = board.tasks.get(TASK)
	if (task === undefined) {
		return "gone"
	}
	const life = taskLifeOf(task)
	return life._tag === "Paused" ? "Paused" : `Scheduled +${(life.at - MONDAY_8) / HOUR}h`
}

/** What a move did: the state the task is in after, or the refusal's tag. */
const after = (state: State, move: Move): string => {
	const { board } = withTask()
	REACH[state](board)
	assert.strictEqual(
		taskLifeOf(board.tasks.get(TASK) ?? { paused: true, nextAt: null })._tag,
		state,
	)
	try {
		MOVES[move](board)
	} catch (error) {
		if (isRefused(error)) {
			return `refused: ${error.tag}`
		}
		throw error
	}
	return stateOf(board)
}

/**
 * Where each move takes a task from each state: the state after, with its time as hours after
 * the Monday 08:00 it was set (its first time is 09:00, an hour on).
 *
 * - Pausing takes its time away; resuming gives it its next one.
 * - A paused task stays paused whatever else about it is changed, and its time never comes.
 * - At its time a scheduled task moves on to its next: the day after.
 * - Three runs in a row that came to nothing pause it; one does not.
 * - Added again with the same id it answers as it is, paused or not.
 */
const TABLE = {
	Scheduled: {
		"edit: pause": "Paused",
		"edit: resume": "Scheduled +1h",
		"edit: another schedule": "Scheduled +2.5h",
		"edit: other words": "Scheduled +1h",
		"due, before its time": "Scheduled +1h",
		"due, at its time": "Scheduled +25h",
		"add again": "Scheduled +1h",
		"ranBadly: once": "Scheduled +1h",
		"ranBadly: three times in a row": "Paused",
		remove: "gone",
	},
	Paused: {
		"edit: pause": "Paused",
		"edit: resume": "Scheduled +1h",
		"edit: another schedule": "Paused",
		"edit: other words": "Paused",
		"due, before its time": "Paused",
		"due, at its time": "Paused",
		"add again": "Paused",
		"ranBadly: once": "Paused",
		"ranBadly: three times in a row": "Paused",
		remove: "gone",
	},
} satisfies {
	readonly [S in State]: {
		readonly [M in Move]: "Paused" | `Scheduled +${number}h` | "gone" | `refused: ${string}`
	}
}

/** What the table's two columns hold for the task. */
const columns = (sql: Sql) =>
	rows(
		sql,
		Schema.Struct({ paused: Schema.Int, next_at: Schema.NullOr(Schema.Int) }),
		"SELECT paused, next_at FROM bot_tasks WHERE id = ?",
		TASK,
	)

describe("a task's life", () => {
	it("moves as the table says: every state, every move", () => {
		assert.isTrue(EVERY_METHOD)
		const found = Object.fromEntries(
			STATES.map((state) => [
				state,
				Object.fromEntries(MOVE_NAMES.map((move) => [move, after(state, move)])),
			]),
		)
		assert.deepStrictEqual(found, TABLE)
	})

	it("is kept as one of two shapes: paused with no time, or not paused with one", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const { sql, board } = withTask()
				REACH[state](board)
				try {
					MOVES[move](board)
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
				}
				for (const row of columns(sql)) {
					assert.isTrue(
						(row.paused === 1 && row.next_at === null) ||
							(row.paused === 0 && row.next_at !== null),
						`${state}, ${move}: ${JSON.stringify(row)}`,
					)
				}
			}
		}
	})

	it("reads a row that is neither (not paused, and no time) as paused: it never runs", () => {
		const { sql, board } = withTask()
		// no move writes this: a row from a restore of something older
		sql.run("UPDATE bot_tasks SET paused = 0, next_at = NULL WHERE id = ?", TASK)
		const task = board.tasks.get(TASK)
		assert.deepStrictEqual([task?.paused, task?.nextAt], [true, null])
		assert.deepStrictEqual(board.tasks.due(MONDAY_8 + 24 * HOUR), [])
		assert.strictEqual(board.tasks.nextDue(), null)
		// its person resumes it, and it is scheduled again
		const resumed = board.tasks.edit(TASK, { paused: false }, ada(MONDAY_8 + 2))
		assert.deepStrictEqual(
			[resumed.paused, resumed.nextAt, columns(sql)],
			[false, MONDAY_8 + HOUR, [{ paused: 0, next_at: MONDAY_8 + HOUR }]],
		)
	})
})
