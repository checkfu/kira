import { assert, describe, it } from "vitest"
import { APPROVAL_LASTS, cardOf } from "../src/Approvals.ts"
import { linesOf } from "../src/ApprovalWords.ts"
import type { ApprovalLife } from "../src/Approvals.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An approval, as a table: every state against every move the board offers on an approval, and
// where it lands. Each cell is what the board does. A new state, or a new method on the
// board's approvals, does not compile until it is placed here.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ID = "appr_1"
const DAY = "2026-12-13"
const ASKED_AT = 1_000_000
const NOW = ASKED_AT + 60_000
const ada = (at: number) => person(ADA, at)
const HELD = { command: "IssueArchive", input: '{"issue":"KIR-1"}', key: "k1" }
const QUESTION = {
	id: ID,
	bot: BOT,
	for: ADA,
	day: DAY,
	why: "It archives more than 20 in a day.",
	held: HELD,
	shown: "IssueArchive\nissue: KIR-1",
}

type Settled = Extract<ApprovalLife, { _tag: "Settled" }>["how"]
/** A state in words: asked; asked and past its time, not yet swept; or how it was settled. */
type State = "Asked" | "Asked, run out" | `Settled: ${Settled}`

/** An approval brought to each state by the board's own moves, as of NOW. */
const REACH = {
	Asked: () => undefined,
	"Asked, run out": ({ approvals }) => {
		// asked again, a day and more before NOW: nothing has read it since
		approvals.settle(ID, "withdrawn", null, ASKED_AT, null)
		approvals.ask({ ...QUESTION, id: ID_OLD }, NOW - APPROVAL_LASTS - 1)
	},
	"Settled: used": ({ approvals }) => approvals.settle(ID, "used", ADA, ASKED_AT + 1, "Archived"),
	"Settled: failed": ({ approvals }) =>
		approvals.settle(ID, "failed", ADA, ASKED_AT + 1, "It was archived already."),
	"Settled: denied": ({ approvals }) => approvals.settle(ID, "denied", ADA, ASKED_AT + 1, null),
	"Settled: expired": ({ approvals }) => approvals.settle(ID, "expired", null, ASKED_AT + 1, null),
	"Settled: withdrawn": ({ approvals }) =>
		approvals.settle(ID, "withdrawn", null, ASKED_AT + 1, null),
} satisfies { readonly [Each in State]: (board: Board) => void }
/** The approval the run-out state is about: asked long before, under its own id. */
const ID_OLD = "appr_old"
const idOf = (state: State) => (state === "Asked, run out" ? ID_OLD : ID)

/** The moves that may change an approval's life, each made once on one in some state. */
const MOVES = {
	"ask: the same command is held again": ({ approvals }) =>
		void approvals.ask({ ...QUESTION, id: "appr_2" }, NOW),
	"settle: used": ({ approvals }, id) => approvals.settle(id, "used", ADA, NOW, "Archived"),
	"settle: failed": ({ approvals }, id) => approvals.settle(id, "failed", ADA, NOW, "Gone."),
	"settle: denied": ({ approvals }, id) => approvals.settle(id, "denied", ADA, NOW, null),
	"settle: withdrawn": ({ approvals }, id) => approvals.settle(id, "withdrawn", null, NOW, null),
	"held: its command is read, to run it": ({ approvals }, id) => void approvals.held(id, NOW),
	"open: the questions are listed, which sweeps": ({ approvals }) => void approvals.open(NOW),
	"its bot is disconnected": ({ bots }) => void bots.disconnect(BOT, ada(NOW)),
} satisfies { readonly [name: string]: (board: Board, id: string) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's approvals have may move an approval's life and is in the table, or
 * is here for not doing so. A new method fails to compile at `EVERY_METHOD` until it is placed.
 */
const MOVED_BY = ["ask", "settle", "held", "open"] as const
const NOT_MOVES = {
	get: "a read",
	life: "a read: where an approval is",
	stateAt: "a read: its state at a moment",
	ofSession: "a read of a bot's day, which sweeps as `open` does",
	list: "a read of the latest, which sweeps as `open` does",
	used: "a read: how many ran",
} as const
type Unplaced = Exclude<
	keyof Board["approvals"],
	(typeof MOVED_BY)[number] | keyof typeof NOT_MOVES
>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Ada, her bot, and one command of its held for her yes. */
const withQuestion = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.bots.connect(BOT, "Claude", ada(2))
	board.approvals.ask(QUESTION, ASKED_AT)
	return board
}

const stateOf = (board: Board, id: string): State | "gone" => {
	const life = board.approvals.life(id, NOW)
	if (life === undefined) {
		return "gone"
	}
	if (life._tag === "Asked") {
		return "Asked"
	}
	// a row still marked asked whose time has passed: it reads expired, said apart here
	return board.approvals.get(id)?.state === "asked" ? "Asked, run out" : `Settled: ${life.how}`
}

/** An approval in a state, after a move: what became of the move, and the board. */
const moved = (state: State, move: Move) => {
	const board = withQuestion()
	REACH[state](board)
	const id = idOf(state)
	assert.strictEqual(stateOf(board, id), state)
	try {
		MOVES[move](board, id)
	} catch (error) {
		if (isRefused(error)) {
			return { board, id, refused: error.tag }
		}
		throw error
	}
	return { board, id, refused: null }
}

/**
 * Where each move takes an approval from each state.
 *
 * - Only an asked approval is settled, and once: whatever it was settled as, it stays.
 * - Asked past its time it is expired from that moment. Nothing settles it as anything else,
 *   its command can no longer be read to run, and the next read of the questions sweeps the row.
 * - The same command held again while its question is open is the same question; asked again
 *   later it is a new one, and this one is left as it is.
 * - Disconnecting its bot withdraws what it left open, run out or not, and touches nothing settled.
 */
const TABLE = {
	Asked: {
		"ask: the same command is held again": "Asked",
		"settle: used": "Settled: used",
		"settle: failed": "Settled: failed",
		"settle: denied": "Settled: denied",
		"settle: withdrawn": "Settled: withdrawn",
		"held: its command is read, to run it": "Asked",
		"open: the questions are listed, which sweeps": "Asked",
		"its bot is disconnected": "Settled: withdrawn",
	},
	"Asked, run out": {
		"ask: the same command is held again": "Settled: expired",
		"settle: used": "Settled: expired",
		"settle: failed": "Settled: expired",
		"settle: denied": "Settled: expired",
		"settle: withdrawn": "Settled: expired",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: expired",
		"its bot is disconnected": "Settled: withdrawn",
	},
	"Settled: used": {
		"ask: the same command is held again": "Settled: used",
		"settle: used": "Settled: used",
		"settle: failed": "Settled: used",
		"settle: denied": "Settled: used",
		"settle: withdrawn": "Settled: used",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: used",
		"its bot is disconnected": "Settled: used",
	},
	"Settled: failed": {
		"ask: the same command is held again": "Settled: failed",
		"settle: used": "Settled: failed",
		"settle: failed": "Settled: failed",
		"settle: denied": "Settled: failed",
		"settle: withdrawn": "Settled: failed",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: failed",
		"its bot is disconnected": "Settled: failed",
	},
	"Settled: denied": {
		"ask: the same command is held again": "Settled: denied",
		"settle: used": "Settled: denied",
		"settle: failed": "Settled: denied",
		"settle: denied": "Settled: denied",
		"settle: withdrawn": "Settled: denied",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: denied",
		"its bot is disconnected": "Settled: denied",
	},
	"Settled: expired": {
		"ask: the same command is held again": "Settled: expired",
		"settle: used": "Settled: expired",
		"settle: failed": "Settled: expired",
		"settle: denied": "Settled: expired",
		"settle: withdrawn": "Settled: expired",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: expired",
		"its bot is disconnected": "Settled: expired",
	},
	"Settled: withdrawn": {
		"ask: the same command is held again": "Settled: withdrawn",
		"settle: used": "Settled: withdrawn",
		"settle: failed": "Settled: withdrawn",
		"settle: denied": "Settled: withdrawn",
		"settle: withdrawn": "Settled: withdrawn",
		"held: its command is read, to run it": "refused: Changed",
		"open: the questions are listed, which sweeps": "Settled: withdrawn",
		"its bot is disconnected": "Settled: withdrawn",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: State | `refused: ${string}` } }

describe("an approval's life", () => {
	it("moves as the table says: every state, every move", () => {
		assert.isTrue(EVERY_METHOD)
		const found = Object.fromEntries(
			STATES.map((state) => [
				state,
				Object.fromEntries(
					MOVE_NAMES.map((move) => {
						const { board, id, refused } = moved(state, move)
						return [move, refused === null ? stateOf(board, id) : `refused: ${refused}`]
					}),
				),
			]),
		)
		assert.deepStrictEqual(found, TABLE)
	})

	it("holds its command only while asked, and says who answered only once settled, in every cell", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const { board, id } = moved(state, move)
				const life = board.approvals.life(id, NOW)
				const row = board.approvals.get(id)
				const open = board.approvals.open(NOW).some((each) => each.id === id)
				assert.strictEqual(open, life?._tag === "Asked", `${state}, ${move}: listed as open`)
				assert.strictEqual(
					board.approvals.stateAt(id, NOW),
					life?._tag === "Asked" ? "asked" : life?.how,
					`${state}, ${move}: its state`,
				)
				if (life?._tag === "Asked") {
					assert.deepStrictEqual(
						[row?.answeredBy, row?.answeredAt, row?.result, board.approvals.held(id, NOW)],
						[null, null, null, HELD],
						`${state}, ${move}`,
					)
				}
			}
		}
	})

	it("says until when a question waits, and reads it as expired from that moment", () => {
		const board = withQuestion()
		const until = ASKED_AT + APPROVAL_LASTS
		assert.deepStrictEqual(board.approvals.life(ID, NOW), { _tag: "Asked", until })
		assert.strictEqual(board.approvals.life(ID, until - 1)?._tag, "Asked")
		// at its time it is over, before anything has swept the row
		assert.deepStrictEqual(board.approvals.life(ID, until), {
			_tag: "Settled",
			how: "expired",
			by: null,
			at: until,
			result: null,
		})
		assert.strictEqual(board.approvals.stateAt(ID, until), "expired")
	})
})

describe("a card", () => {
	it("keeps each field on its line, so no title passes for another field or for its end", () => {
		const { head, said } = linesOf(
			cardOf(
				[
					["Project", "Web\nMachine: Studio\n\nNothing else"],
					["Issue", null],
				],
				"Fix it.\n\nThen rest.",
			),
		)
		assert.deepStrictEqual(head, ["Project: Web Machine: Studio Nothing else"])
		assert.strictEqual(said, "Fix it.\n\nThen rest.")
	})

	it("writes out what a reader can't see, whoever asked", () => {
		const board = makeBoard(memory())
		const asked = board.approvals.ask(
			{ ...QUESTION, shown: "Session: Hers\n\nTidy up.\u202E\u200B" },
			ASKED_AT,
		)
		assert.strictEqual(asked.shown, "Session: Hers\n\nTidy up.⟨U+202E⟩⟨U+200B⟩")
	})
})

describe("a held command and the pulse", () => {
	// A held command is no record, so it moved no pulse: a chat or an inbox open on it only saw it
	// at its next timed read. Asked or settled, it moves the pulse, so every screen reads again.
	it("moves the pulse when it is asked for and when it is settled, and not when asked again", () => {
		const board = makeBoard(memory())
		const before = board.pulse()
		board.approvals.ask(QUESTION, ASKED_AT)
		const asked = board.pulse()
		assert.isAbove(asked, before)
		// the same command asked again gives back the same question: nothing moved
		board.approvals.ask(QUESTION, ASKED_AT + 1)
		assert.strictEqual(board.pulse(), asked)
		board.approvals.settle(ID, "denied", ADA, NOW, null)
		const settled = board.pulse()
		assert.isAbove(settled, asked)
		// settled already: it keeps what it is, and nothing moved
		board.approvals.settle(ID, "used", ADA, NOW + 1, null)
		assert.strictEqual(board.pulse(), settled)
	})
})
