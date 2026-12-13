import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import type { CodeLife } from "../src/CodeSessions.ts"
import { isRefused } from "../src/Refused.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A session's life, as a table: every state against every move the board offers, and where it
// lands or how it is refused. Nothing here is decided by the test: each cell is what the board
// does. A new state, or a new method on the board's sessions, does not compile until it has
// its place here.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)

type State = CodeLife["_tag"]

/** A session brought to each state, by the board's own moves where it has them. */
const REACH = {
	Starting: () => undefined,
	NotStarted: ({ code }) => void code.fail("s", "unreachable", ada(20), "reach:fail"),
	Started: ({ code }) => void code.attach("s", "run_1", ada(20), "reach:attach"),
	Working: ({ code }) => {
		code.attach("s", "run_1", ada(20), "reach:attach")
		code.stood("s", "working", 21)
	},
	Waiting: ({ code }) => {
		code.attach("s", "run_1", ada(20), "reach:attach")
		code.stood("s", "waiting", 21)
	},
	Idle: ({ code }) => {
		code.attach("s", "run_1", ada(20), "reach:attach")
		code.stood("s", "idle", 21)
	},
	Ended: ({ code }) => {
		code.attach("s", "run_1", ada(20), "reach:attach")
		code.finished("s", 21, "finished")
	},
	// no move makes one: it is a row from when sessions ran in a terminal on a person's machine
	Retired: (_, sql) => {
		// the machine it names is long gone: the row is written as it was left
		sql.run("PRAGMA foreign_keys = OFF")
		sql.run(
			"UPDATE code_sessions SET machine = 'machine_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', terminal = 't1' WHERE id = 's'",
		)
		sql.run("PRAGMA foreign_keys = ON")
	},
} satisfies { readonly [Each in State]: (board: Board, sql: Sql) => void }

/** The moves that may change a session's life, each made once on a session in some state. */
const MOVES = {
	attach: ({ code }) => void code.attach("s", "run_2", ada(30), "move"),
	"attach the same run": ({ code }) => void code.attach("s", "run_1", ada(30), "move"),
	fail: ({ code }) => void code.fail("s", "refused", ada(30), "move"),
	retry: ({ code }) => void code.retry("s", ada(30), "move"),
	"stood working": ({ code }) => void code.stood("s", "working", 30),
	"stood waiting": ({ code }) => void code.stood("s", "waiting", 30),
	"stood idle": ({ code }) => void code.stood("s", "idle", 30),
	finished: ({ code }) => void code.finished("s", 30, "finished"),
	say: ({ code }) => void code.say("s", { id: "say_1", text: "Also the tests" }, ada(30), "move"),
	sayable: ({ code }) => code.sayable("s", ada(30)),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's sessions have is a move above, or is here for not being one. A new
 * method fails to compile at `EVERY_METHOD` until it is put in one of the two.
 */
const MOVED_BY = ["attach", "fail", "retry", "stood", "finished", "say", "sayable"] as const
const NOT_MOVES = {
	host: "makes a session: its first state, Starting, is where this table begins",
	seated: "a read: the session a bot already holds for a thread",
	nextDeadline: "a read",
	overdue: "a read",
	heard: "moves only when a run was last heard of, never its state",
	unstarted: "a read",
	live: "a read: the sessions whose run is going",
	waitsForSlot: "a read",
	slotsTaken: "a read",
	unsaid: "a read",
	sent: "what was said is taken off the list to send: the session is not touched",
	dropped: "what was said is dropped, with a line of history: the session's life is not touched",
	askedInThread: "a read",
	edit: "its title, project and archived: never its life",
	get: "a read",
	issueBrief: "a read: what a session started from an issue is told of it",
	list: "a read",
} as const
type Unplaced = Exclude<keyof Board["code"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** What a move did: the state the session is in after, or the refusal's tag. */
const after = (state: State, move: Move): string => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.code.host({ id: "s", title: "Fix it", prompt: "Fix the login page" }, ada(10), "host")
	REACH[state](board, sql)
	assert.strictEqual(board.code.get("s")?.life._tag, state, `reaching ${state}`)
	try {
		MOVES[move](board)
	} catch (error) {
		if (isRefused(error)) {
			return `refused: ${error.tag}`
		}
		throw error
	}
	return board.code.get("s")?.life._tag ?? "gone"
}

/**
 * Where each move takes a session from each state: the state after, or the refusal. Read down a
 * column for one move, along a row for one state.
 *
 * - A run is attached once: to a session that waits for one (Starting), or whose start failed
 *   (NotStarted, with no retry between). Attached again with the same run it answers as it is;
 *   with another, IdTaken.
 * - Only a session whose run is going (Started, Working, Waiting, Idle) stands some way, and is
 *   said something to. Any of them ends.
 * - Ended is the end: said again it stays ended, and nothing else moves it.
 * - Retired takes nothing.
 */
const TABLE = {
	Starting: {
		attach: "Started",
		"attach the same run": "Started",
		fail: "NotStarted",
		retry: "refused: BadInput",
		"stood working": "refused: BadInput",
		"stood waiting": "refused: BadInput",
		"stood idle": "refused: BadInput",
		finished: "refused: BadInput",
		say: "refused: BadInput",
		sayable: "refused: BadInput",
	},
	NotStarted: {
		attach: "Started",
		"attach the same run": "Started",
		fail: "NotStarted",
		retry: "Starting",
		"stood working": "refused: BadInput",
		"stood waiting": "refused: BadInput",
		"stood idle": "refused: BadInput",
		finished: "refused: BadInput",
		say: "refused: BadInput",
		sayable: "refused: BadInput",
	},
	Started: {
		attach: "refused: IdTaken",
		"attach the same run": "Started",
		fail: "refused: IdTaken",
		retry: "refused: IdTaken",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Idle",
		finished: "Ended",
		say: "Started",
		sayable: "Started",
	},
	Working: {
		attach: "refused: IdTaken",
		"attach the same run": "Working",
		fail: "refused: IdTaken",
		retry: "refused: IdTaken",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Idle",
		finished: "Ended",
		say: "Working",
		sayable: "Working",
	},
	Waiting: {
		attach: "refused: IdTaken",
		"attach the same run": "Waiting",
		fail: "refused: IdTaken",
		retry: "refused: IdTaken",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Idle",
		finished: "Ended",
		say: "Waiting",
		sayable: "Waiting",
	},
	Idle: {
		attach: "refused: IdTaken",
		"attach the same run": "Idle",
		fail: "refused: IdTaken",
		retry: "refused: IdTaken",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Idle",
		finished: "Ended",
		say: "Idle",
		sayable: "Idle",
	},
	Ended: {
		attach: "refused: IdTaken",
		"attach the same run": "Ended",
		fail: "refused: IdTaken",
		retry: "refused: IdTaken",
		"stood working": "refused: BadInput",
		"stood waiting": "refused: BadInput",
		"stood idle": "refused: BadInput",
		finished: "Ended",
		say: "refused: BadInput",
		sayable: "refused: BadInput",
	},
	Retired: {
		attach: "refused: BadInput",
		"attach the same run": "refused: BadInput",
		fail: "refused: BadInput",
		retry: "refused: BadInput",
		"stood working": "refused: BadInput",
		"stood waiting": "refused: BadInput",
		"stood idle": "refused: BadInput",
		finished: "refused: BadInput",
		say: "refused: BadInput",
		sayable: "refused: BadInput",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: State | `refused: ${string}` } }

describe("a session's life", () => {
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
})
