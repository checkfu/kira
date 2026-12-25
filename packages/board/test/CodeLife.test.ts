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

/** The row "s" rewritten as one on a machine with its terminal, as that machine's reports leave it. */
const onMachine = (sql: Sql, state: "ended" | null) => {
	// the machine it names is not connected here: the row is written as such a row is kept
	sql.run("PRAGMA foreign_keys = OFF")
	sql.run(
		"UPDATE code_sessions SET machine = 'machine_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', terminal = 't1', state = ? WHERE id = 's'",
		state,
	)
	sql.run("PRAGMA foreign_keys = ON")
}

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
	// A session on the host never becomes one on a machine. These two are a machine's states,
	// put on this row by hand so every hosted move is seen to leave them alone; how a machine's
	// own session reaches and leaves them is the second table.
	Terminal: (_, sql) => onMachine(sql, null),
	Closed: (_, sql) => onMachine(sql, "ended"),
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
/** The moves of a session on a machine, its machine's and its owner's: the second table's. */
const MOVED_BY_A_MACHINE = ["placed", "told", "steered", "askEnd"] as const
const NOT_MOVES = {
	host: "makes a session: its first state, Starting, is where this table begins",
	fork: "makes a session from another's turn: it begins as one made for the host does, and the first is not touched",
	start:
		"makes a session on a machine: its first state, Starting, is where the second table begins",
	startsFrom: "a read: where a start would begin",
	onMachine: "a read: a machine's sessions",
	unendedOn: "a read: which of a machine's sessions are not over",
	liveOnMachines: "a read: the sessions on machines that still stand",
	seated: "a read: the session a bot already holds for a thread",
	nextDeadline: "a read",
	overdue: "a read",
	heard: "moves only when a run was last heard of, never its state",
	housed: "where on its machine it works, as the machine says: never its life",
	worked: "what its work changed, as the machine says: never its life",
	work: "a read: what its machine last said it changed",
	patchOf: "a read: whether this person may read one changed file from its machine",
	showed: "how much of what its terminal showed is kept, as the machine sent it: never its life",
	shown: "a read: how much of what its terminal showed is kept",
	shownOf: "a read: where what its terminal showed is kept, for whoever may watch it",
	shownGone: "a read: what archived sessions' terminals showed, still to be deleted",
	shownSwept: "forgets what was deleted of an archived session: never its life",
	unstarted: "a read",
	unnamed: "a read: the sessions at rest that a model is to name",
	naming: "a model is asked for its name: never its life",
	named: "its title, as a model gave it: never its life",
	offers: "what its agent lets its person choose, as its machine says: never its life",
	agentOptions: "a read",
	moved: "how much it may do from its next turn: never its life",
	moveNext: "how much it may do once this turn is over: never its life",
	modelNext: "the model it runs on once this turn is over: never its life",
	compacted: "its conversation made shorter: never its life",
	turnAt: "where a turn of it began: a read",
	modelMoved: "the model it runs on from its next turn, or was refused: never its life",
	live: "a read: the sessions whose run is going",
	onRun: "a read: the session whose run on the host is this one",
	adopted:
		"makes a session the host already started for a chat app: it begins Started, with its run named; no move below touches it",
	unreached: "a read: the sessions whose start the host never answered",
	heldRun: "a read: whether kira holds a session for a run",
	waitsForSlot: "a read",
	slotsTaken: "a read",
	unsaid: "a read",
	filesPutBack: "a line of history that its files were put back: its life is not touched",
	sent: "what was said is taken off the list to send: the session is not touched",
	dropped: "what was said is dropped, with a line of history: the session's life is not touched",
	askedIn: "a read",
	edit: "its title, project and archived: never its life",
	get: "a read",
	holdFile: "keeps a file for a session that hasn't begun: no session is there to move",
	heldFiles: "a read: the files kept for a session about to begin",
	nextHeldDue: "a read: when files of sessions that never began are next to go",
	staleHeldFiles: "a read: the files of sessions that never began, old enough to go",
	forgetHeld: "a kept file is gone from the host: no session is touched",
	keepAttached: "what kira read of what its first words name, kept beside them: never its life",
	planned: "how far its agent's plan is: never its life",
	approvePlan: "planApproved, with the go-ahead kept to send: never its life",
	turnDownPlan: "planTurnedDown, with the go-ahead taken back: never its life",
	planApproved: "its person approved its agent's plan, so it plans first no more: never its life",
	planTurnedDown: "its agent's plan was turned down, so it plans first again: never its life",
	worktreeOf: "a read of the machine holding the owner’s worktree",
	findPrompts: "a read of the owner’s original prompts",
	archivedOn: "a read: the archived sessions with a worktree still on a machine",
	asksTo: "a read: the session with what its agent asks, for its owner",
	list: "a read",
	leftOutOf: "a read: which of its project's tool servers its person left out of it",
	agentOf: "a read: which of its machine's agents runs it, said when it began",
	lastSeq: "reads the highest stored feed sequence without changing session state",
	eventsOf: "a read: the events its agent said, after a place",
	lastReply: "a read: what its agent last said, whole",
	turnAfter: "a read: the message that began the turn after a place",
	soFar: "a read: what was said until a place, told in words",
	toldOf: "a read: what it was told, as it began, of the session it goes on from",
	openedIn:
		"a read: the conversation from before it opened, and whether it works in its project's own folder",
	branchHeldBy: "a read: the session that has its branch now",
	wentOnIn: "a read: the session that went on from it last",
	said: "the events its agent said, kept as the machine sent them: never its life",
	beginsAs: "a read: what it begins with, as its person set it",
	isUnsaid: "a read: whether nothing was said to it yet",
	startHelper: "makes a session another one asked for: its first state is where the tables begin",
	helpers: "which sessions a session started: never its life",
	stoppable: "a read: the session an agent may stop",
	stopped: "a line of history that an agent stopped it: its machine or its host says how it stands",
	purge: "erases an archived session's rows for good: no state is left for it to move",
	forgetsOn: "a read: the deleted sessions a machine is still to forget",
	forgot: "its machine forgot a deleted session: no session is left to move",
	couldNotForget: "what its machine said stayed of a deleted session: no session is left to move",
	givenBrowser: "a read: whether its agent was given a browser",
	leftOn: "a read: what machines said stayed of deleted sessions, for a page",
} as const
type Unplaced = Exclude<
	keyof Board["code"],
	(typeof MOVED_BY)[number] | (typeof MOVED_BY_A_MACHINE)[number] | keyof typeof NOT_MOVES
>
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
 * - Terminal and Closed are a machine's: no move of the host's touches them.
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
	Terminal: {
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
	Closed: {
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
	it("has every state and every move in the table", () => {
		assert.isTrue(EVERY_METHOD)
		assert.sameMembers(STATES, Object.keys(TABLE))
	})

	// a test for each: every move is made in a workspace of its own, too many for one test's time
	it.each(STATES)("moves as the table says, by every move: %s", (state) => {
		assert.deepStrictEqual(
			Object.fromEntries(MOVE_NAMES.map((move) => [move, after(state, move)])),
			TABLE[state],
		)
	})
})

// A session on a person's own machine: the same table for the moves its machine makes.

const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
type MachineState = "Starting" | "NotStarted" | "Terminal" | "Closed"

const MACHINE_REACH = {
	Starting: () => undefined,
	NotStarted: ({ code }) => void code.told("m", "ended", ada(20), 20, "tool_missing"),
	Terminal: ({ code }) => void code.placed("m", "t1", ada(20), "reach:placed"),
	Closed: ({ code }) => {
		code.placed("m", "t1", ada(20), "reach:placed")
		code.told("m", "ended", ada(21), 21)
	},
} satisfies { readonly [Each in MachineState]: (board: Board) => void }

const MACHINE_MOVES = {
	placed: ({ code }) => void code.placed("m", "t2", ada(30), "move"),
	"placed the same terminal": ({ code }) => void code.placed("m", "t1", ada(30), "move"),
	"told working": ({ code }) => void code.told("m", "working", ada(30), 30),
	"told waiting": ({ code }) => void code.told("m", "waiting", ada(30), 30),
	"told idle": ({ code }) => void code.told("m", "idle", ada(30), 30),
	"told ended": ({ code }) => void code.told("m", "ended", ada(30), 30),
	// its owner's: to speak to it, stop it or end it
	steered: ({ code }) => void code.steered("m", ada(30)),
	askEnd: ({ code }) => code.askEnd("m", 30),
	// the host's moves, on a session that is not the host's
	attach: ({ code }) => void code.attach("m", "run_1", ada(30), "move"),
	finished: ({ code }) => void code.finished("m", 30, "finished"),
} satisfies { readonly [name: string]: (board: Board) => void }
type MachineMove = keyof typeof MACHINE_MOVES

const isMachineState = (name: string): name is MachineState => name in MACHINE_REACH
const isMachineMove = (name: string): name is MachineMove => name in MACHINE_MOVES

const afterOnMachine = (state: MachineState, move: MachineMove): string => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.machines.connect(MINI, ada(2))
	board.machines.saidAcp(MINI.id, true)
	board.code.start({ id: "m", title: "Fix it", machine: MINI.id, harness: "acp" }, ada(10), "start")
	MACHINE_REACH[state](board)
	assert.strictEqual(board.code.get("m")?.life._tag, state, `reaching ${state}`)
	try {
		MACHINE_MOVES[move](board)
	} catch (error) {
		if (isRefused(error)) {
			return `refused: ${error.tag}`
		}
		throw error
	}
	return board.code.get("m")?.life._tag ?? "gone"
}

/**
 * - A machine says once that a session started there: again, with whatever word, it answers as it
 *   is. One it said it could not start stays so.
 * - Before its terminal, the one thing a machine can say is that it could not start it.
 * - In its terminal it stands as its machine says, until the machine says it ended: Closed is
 *   the end, and stays.
 * - Its owner steers it once it has its terminal. Asked to end, it stays where it is until its
 *   machine says it ended.
 * - The host's moves are refused: it has no run there.
 */
const MACHINE_TABLE = {
	Starting: {
		placed: "Terminal",
		"placed the same terminal": "Terminal",
		"told working": "refused: BadInput",
		"told waiting": "refused: BadInput",
		"told idle": "refused: BadInput",
		"told ended": "NotStarted",
		steered: "refused: Unavailable",
		askEnd: "Starting",
		attach: "refused: BadInput",
		finished: "refused: BadInput",
	},
	NotStarted: {
		placed: "refused: BadInput",
		"placed the same terminal": "refused: BadInput",
		"told working": "refused: BadInput",
		"told waiting": "refused: BadInput",
		"told idle": "refused: BadInput",
		"told ended": "NotStarted",
		steered: "refused: Unavailable",
		askEnd: "NotStarted",
		attach: "refused: BadInput",
		finished: "refused: BadInput",
	},
	Terminal: {
		placed: "Terminal",
		"placed the same terminal": "Terminal",
		"told working": "Terminal",
		"told waiting": "Terminal",
		"told idle": "Terminal",
		"told ended": "Closed",
		steered: "Terminal",
		askEnd: "Terminal",
		attach: "refused: BadInput",
		finished: "refused: BadInput",
	},
	Closed: {
		placed: "Closed",
		"placed the same terminal": "Closed",
		"told working": "Closed",
		"told waiting": "Closed",
		"told idle": "Closed",
		"told ended": "Closed",
		steered: "Closed",
		askEnd: "Closed",
		attach: "refused: BadInput",
		finished: "refused: BadInput",
	},
} satisfies {
	readonly [S in MachineState]: { readonly [M in MachineMove]: State | `refused: ${string}` }
}

describe("a session's life on a machine", () => {
	it("moves as the table says: every state, every move its machine and its owner make", () => {
		const found = Object.fromEntries(
			Object.keys(MACHINE_REACH)
				.filter(isMachineState)
				.map((state) => [
					state,
					Object.fromEntries(
						Object.keys(MACHINE_MOVES)
							.filter(isMachineMove)
							.map((move) => [move, afterOnMachine(state, move)]),
					),
				]),
		)
		assert.deepStrictEqual(found, MACHINE_TABLE)
	})
})
