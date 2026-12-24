import { assert, describe, it } from "vitest"
import type { Definition, RunLife } from "../src/Automations.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An automation's run, as a table: every state against every move the board offers on a run,
// and where it lands. Each cell is what the board does. A new state, or a new method on the
// board's automations, does not compile until it is placed here.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const RUN = "a1.1"
const ada = (at: number) => person(ADA, at)

const morning: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
		post: { kind: "web", method: "POST", url: "https://hooks.example.com/kira", next: null },
	},
	bot: BOT,
	budget: 200,
}

type State = RunLife["_tag"]

/** Ada's automation, on and sent to the host, with one run of it queued. */
const withRun = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.automations.create({ id: "a1", title: "Morning summary" }, ada(3), "a1")
	const saved = board.automations.saveDraft("a1", 0, morning, ada(11), "d1")
	board.automations.turnOn("a1", 1, saved.digest, {}, ada(12), "on")
	board.automations.sent("a1", "aut_1", board.automations.work().send[0]?.digest ?? "")
	board.automations.runNow("a1", ada(20), "k1")
	return board
}

const started = ({ automations }: Board) => automations.started(RUN, "run_1", 21)

/** A run brought to each state by the board's own moves. */
const REACH = {
	Queued: () => undefined,
	Running: started,
	Waiting: (board) => {
		started(board)
		board.automations.mirrored(RUN, { waitingOn: "post__ask", spent: 1 }, 22)
	},
	Stopping: (board) => {
		started(board)
		board.automations.stop(RUN, ada(23), "stop")
	},
	Ended: (board) => {
		started(board)
		board.automations.ended(RUN, "failed", 2, 24)
	},
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a run's life, each made once on a run in some state. */
const MOVES = {
	"started: the host took it": ({ automations }) => automations.started(RUN, "run_2", 30),
	"mirrored: the host says it runs": ({ automations }) =>
		automations.mirrored(RUN, { waitingOn: null, spent: 3 }, 30),
	"mirrored: the host says it waits": ({ automations }) =>
		automations.mirrored(RUN, { waitingOn: "post__ask", spent: 3 }, 30),
	"stop: a person stops it": ({ automations }) => void automations.stop(RUN, ada(30), "stop2"),
	"stop: a bot tries": ({ automations }) =>
		void automations.stop(RUN, actorOf(ADA, BOT, "mcp", 30), "stop3"),
	"ended: done": ({ automations }) => automations.ended(RUN, "done", 4, 30),
	"ended: failed": ({ automations }) => automations.ended(RUN, "failed", 4, 30),
	"ended: stopped": ({ automations }) => automations.ended(RUN, "stopped", 4, 30),
	"ended: over its budget": ({ automations }) => automations.ended(RUN, "over_budget", 4, 30),
	"retry: a person runs it again": ({ automations }) =>
		void automations.retry(RUN, ada(30), "again"),
	"turnOff: its automation is turned off": ({ automations }) =>
		void automations.turnOff("a1", ada(30), "off"),
	"tidy, after a turn off": ({ automations }) => {
		automations.turnOff("a1", ada(30), "off")
		automations.tidy(31)
	},
	"pause: all automations are paused": ({ automations }) =>
		void automations.pause(true, ada(30), "pause"),
	"unsendable: the host cannot run its automation": ({ automations }) =>
		automations.unsendable("a1", [{ step: "post", why: "No such tool." }], 30),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's automations have may move a run's life and is in the table, makes a
 * new run (which starts Queued), or is here for doing neither. A new method fails to compile at
 * `EVERY_METHOD` until it is put in one of the three.
 */
const MOVED_BY = [
	"started",
	"startedHere",
	"mirrored",
	"stop",
	"ended",
	"retry",
	"turnOff",
	"tidy",
	"pause",
	"unsendable",
] as const
const MAKES_A_RUN = {
	admit: "a trigger is let in: the one way a run is made, which the others below go through",
	runNow: "a person, or a bot for them, runs it by hand",
	runAgain:
		"a person runs an ended run's delivery again: another run, and that one stays as it ended",
	child: "a step of one run starts a run of another automation",
	heard: "a change on the board matched its trigger",
	tendQueues: "a queue it watches had something for it",
	tendSchedules: "its schedule came round",
	tendDates: "a date a record holds came",
	delivered: "its web hook was called",
	queueMatching: "its backlog was worked on turning on",
	mailed: "an email came to its address",
	happened: "something it waits for happened that is no line of a history",
	chainedByAct: "an action of one run starts a run of another automation",
	tendWaiting: "an approval it watches had nobody's answer in time",
} as const
const NOT_MOVES = {
	runsAs: "a read: the person it acts and spends as",
	draftRunsAs: "a read: the person its newest version would act and spend as",
	handOver: "a member is asked to take it over: nothing else changes",
	personGone:
		"its person was removed: it turns off, and its queued runs end as `turnOff` then `tidy` end them",
	mustRunAs: "a guard: refuses anyone but that person, moves nothing",
	get: "a read",
	version: "a read",
	paused: "a read: whether automations are paused",
	list: "a read",
	glances: "a read",
	versions: "a read",
	create: "an automation is made: it has no run yet",
	edit: "its title or words",
	saveDraft: "a draft is saved: runs are pinned to versions already turned on",
	turnOn: "a version goes live: runs queued for an older one end at tidy",
	nextQueue: "a read: when a queue is next looked at",
	nextScheduled: "a read: when a schedule next comes round",
	nextDate: "a read: when a record's date next comes",
	life: "a read: where a run is",
	run: "a read",
	runs: "a read",
	runRead: "a read: one run, with what it was started with",
	runsListed: "a read",
	runsWaiting: "a read: how many wait for the reader's yes",
	triggers: "a read",
	traced: "a read: the host's run behind a run",
	hostRunOf: "a read: the same, by its id alone",
	policies: "a read",
	work: "a read: what the runner has to do",
	makeHook: "its web hook's secret is set",
	makeHookIfNone: "the same, only when it has none: sent again, nothing is made twice",
	latestTriggerOf: "a read: the newest version's trigger, tested or not",
	hookDigests: "a read",
	yesFor: "a waiting step asks for a person's yes: the run waits on, and ends only by `ended`",
	yesSent: "the answer went to the host",
	pausing: "a read: whether automations are paused",
	drySent: "the host holds its dry version",
	sent: "the host holds its version",
	offWhy: "a read: why it turned itself off",
	hostLost: "the host forgot its copy: it is sent again, and a queued run waits for it, unmoved",
	copiesOver: "a read: copies on the host nothing needs any more",
	copyArchived: "the host archived a copy with no run going on it",
	remade: "its copy was made again on the host: its page says so",
	remadeAt: "a read: when its copy was made again",
	outputs: "what each step kira ran itself gave back: where the run stands is not changed",
	history:
		"old runs of a busy automation let go of their steps, then their rows: none that is not over",
	spentMonth: "a read: what its runs have spent this month",
	mailedTo: "a read: which automation an address is of",
	nextWaiting: "a read: when an unanswered approval is next looked at",
	onRecord: "a read: what can run on a record, and what watches it",
	callers: "a read of the live versions that call an automation",
	childOf: "a read: the run a step of another one started",
	yesDue: "a read: when an approval it waits for is next looked at",
	claimed: "lines of history are said to be its own: where it stands is not changed",
	secretsMoved: "its newest version is looked at again: no run moves",
	leftOnHost: "the host still has a run that is over here: it is asked again, the run stays ended",
	stoppedOnHost: "the host let go of such a run: nothing is left to ask, the run stays ended",
	matching: "a read: which event triggers a change is one for, for a bot's watch; it makes no run",
	typedTrigger: "a read: a trigger as a match reads it, for a bot's watch; it makes no run",
	matchingHappened: "a read: the same for what is no line of a history; it makes no run",
	neverStart: "a read: queued runs that can never start, for the runner to end by `ended`",
	actingFor: "a read: the run an action is made for, and whom as",
	actRefused: "why an action was refused is kept: where the run stands is not changed",
	refusalsOf: "a read: why each refused step was refused",
	chatOfStep:
		"a chat step's word is queued: the run waits on it, and where it stands is not changed",
	triggerOf:
		"a read: the live version's trigger — what its address starts, and how a delivery must be signed",
	turnOnMadeByBot:
		"the automation a bot made from its chat is turned on: no run starts until its trigger fires",
	atomically: "several acts in one write: what a turn-on refused in them left is taken back",
	countOfBot: "a read: how many automations a bot made from its chat and keeps",
	ofBot: "a read: the automations a bot made from its chat, for whoami",
} as const
type Unplaced = Exclude<
	keyof Board["automations"],
	(typeof MOVED_BY)[number] | keyof typeof MAKES_A_RUN | keyof typeof NOT_MOVES
>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** A run's state in a word or two: how it ended, what it waits on. */
const stateOf = (board: Board): string => {
	const life = board.automations.life(RUN)
	if (life === undefined) {
		return "gone"
	}
	if (life._tag === "Ended") {
		return `Ended: ${life.how}`
	}
	return life._tag === "Waiting" ? `Waiting on ${life.on}` : life._tag
}

/** What a move did: the state the run is in after, or the refusal's tag. */
const after = (state: State, move: Move): string => {
	const board = withRun()
	REACH[state](board)
	assert.strictEqual(board.automations.life(RUN)?._tag, state)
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
 * Where each move takes a run from each state.
 *
 * - Only the host taking it starts a queued run, and only once; what the host says of a run it
 *   has not taken, or one that is over, is not kept.
 * - A person's stop ends a queued run there and then. One that is going is Stopping until the
 *   host says it ended, and cannot be stopped twice. A bot never stops a run.
 * - Stopping, a run no longer follows what the host says of it running or waiting: it ends.
 * - Whatever the host says a run ended as is how it ended, from any state but Ended: over is over.
 * - Only a run that failed is run again, and that makes another run: this one stays as it ended.
 * - Turning its automation off, or the host refusing it, ends its queued runs (a turn off at the
 *   next tidy) and leaves one that is going to finish. Pausing all automations ends nothing here.
 * - A queued run of an automation that is off stays Queued until that tidy, and cannot start in
 *   between: the runner is handed only the queued runs of automations that are on (see the test
 *   below). The same holds while all automations are paused.
 */
const TABLE = {
	Queued: {
		"started: the host took it": "Running",
		"mirrored: the host says it runs": "Queued",
		"mirrored: the host says it waits": "Queued",
		"stop: a person stops it": "Ended: stopped",
		"stop: a bot tries": "refused: PeopleOnly",
		"ended: done": "Ended: done",
		"ended: failed": "Ended: failed",
		"ended: stopped": "Ended: stopped",
		"ended: over its budget": "Ended: over_budget",
		"retry: a person runs it again": "refused: NotAllowedHere",
		"turnOff: its automation is turned off": "Queued",
		"tidy, after a turn off": "Ended: stopped",
		"pause: all automations are paused": "Queued",
		"unsendable: the host cannot run its automation": "Ended: stopped",
	},
	Running: {
		"started: the host took it": "Running",
		"mirrored: the host says it runs": "Running",
		"mirrored: the host says it waits": "Waiting on post__ask",
		"stop: a person stops it": "Stopping",
		"stop: a bot tries": "refused: PeopleOnly",
		"ended: done": "Ended: done",
		"ended: failed": "Ended: failed",
		"ended: stopped": "Ended: stopped",
		"ended: over its budget": "Ended: over_budget",
		"retry: a person runs it again": "refused: NotAllowedHere",
		"turnOff: its automation is turned off": "Running",
		"tidy, after a turn off": "Running",
		"pause: all automations are paused": "Running",
		"unsendable: the host cannot run its automation": "Running",
	},
	Waiting: {
		"started: the host took it": "Waiting on post__ask",
		"mirrored: the host says it runs": "Running",
		"mirrored: the host says it waits": "Waiting on post__ask",
		"stop: a person stops it": "Stopping",
		"stop: a bot tries": "refused: PeopleOnly",
		"ended: done": "Ended: done",
		"ended: failed": "Ended: failed",
		"ended: stopped": "Ended: stopped",
		"ended: over its budget": "Ended: over_budget",
		"retry: a person runs it again": "refused: NotAllowedHere",
		"turnOff: its automation is turned off": "Waiting on post__ask",
		"tidy, after a turn off": "Waiting on post__ask",
		"pause: all automations are paused": "Waiting on post__ask",
		"unsendable: the host cannot run its automation": "Waiting on post__ask",
	},
	Stopping: {
		"started: the host took it": "Stopping",
		"mirrored: the host says it runs": "Stopping",
		"mirrored: the host says it waits": "Stopping",
		"stop: a person stops it": "refused: NotAllowedHere",
		"stop: a bot tries": "refused: PeopleOnly",
		"ended: done": "Ended: done",
		"ended: failed": "Ended: failed",
		"ended: stopped": "Ended: stopped",
		"ended: over its budget": "Ended: over_budget",
		"retry: a person runs it again": "refused: NotAllowedHere",
		"turnOff: its automation is turned off": "Stopping",
		"tidy, after a turn off": "Stopping",
		"pause: all automations are paused": "Stopping",
		"unsendable: the host cannot run its automation": "Stopping",
	},
	Ended: {
		"started: the host took it": "Ended: failed",
		"mirrored: the host says it runs": "Ended: failed",
		"mirrored: the host says it waits": "Ended: failed",
		"stop: a person stops it": "refused: NotAllowedHere",
		"stop: a bot tries": "refused: PeopleOnly",
		"ended: done": "Ended: failed",
		"ended: failed": "Ended: failed",
		"ended: stopped": "Ended: failed",
		"ended: over its budget": "Ended: failed",
		"retry: a person runs it again": "Ended: failed",
		"turnOff: its automation is turned off": "Ended: failed",
		"tidy, after a turn off": "Ended: failed",
		"pause: all automations are paused": "Ended: failed",
		"unsendable: the host cannot run its automation": "Ended: failed",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: string } }

/** The runs the runner is handed to start now. */
const starts = (board: Board) => board.automations.work().start.map((each) => each.run.id)

describe("a run's life", () => {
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

	it("is not handed to the runner to start while its automation is off, or all are paused", () => {
		const board = withRun()
		assert.deepStrictEqual(starts(board), [RUN])
		// turned off, before any tidy: still queued, and not offered
		board.automations.turnOff("a1", ada(30), "off")
		assert.deepStrictEqual([board.automations.life(RUN)?._tag, starts(board)], ["Queued", []])
		// the tidy ends it
		board.automations.tidy(31)
		assert.deepStrictEqual([stateOf(board), starts(board)], ["Ended: stopped", []])
		// paused, a queued run waits too, and starts once they go on
		const paused = withRun()
		paused.automations.pause(true, ada(30), "pause")
		assert.deepStrictEqual([paused.automations.life(RUN)?._tag, starts(paused)], ["Queued", []])
		paused.automations.pause(false, ada(31), "resume")
		assert.deepStrictEqual(starts(paused), [RUN])
	})

	it("ends whole, however it ends: a how and a time with the state, never one without the others", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const board = withRun()
				REACH[state](board)
				try {
					MOVES[move](board)
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
				}
				const run = board.automations.run(RUN)
				const over = run?.state === "ended"
				assert.deepStrictEqual(
					[run?.endedHow !== null, run?.endedAt !== null],
					[over, over],
					`${state}, ${move}: ${JSON.stringify(run)}`,
				)
			}
		}
	})
})
