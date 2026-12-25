import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { botLifeOf, MAY_ACT_NOW } from "../src/Bots.ts"
import type { BotLife } from "../src/Bots.ts"
import { isRefused } from "../src/Refused.ts"
import { any } from "../src/Sql.ts"
import type { Sql } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot, as a table: connected, paused or disconnected, against every move the board offers on
// a bot, and where it lands. Each cell is what the board does. A new state, or a new method on
// the board's bots, does not compile until it is placed here.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

type State = BotLife["_tag"]

/** A bot brought to each state by the board's own moves. */
const REACH = {
	Connected: () => undefined,
	Paused: ({ bots }) => void bots.set(BOT, "paused", true, ada(10)),
	Disconnected: ({ bots }) => void bots.disconnect(BOT, ada(10)),
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a bot's life, each made once on a bot in some state. */
const MOVES = {
	"connect: its person allows the app again": ({ bots }) =>
		void bots.connect(BOT, "Claude", ada(20)),
	"disconnect: its person ends its access": ({ bots }) => void bots.disconnect(BOT, ada(20)),
	"disconnect: someone else tries": ({ bots }) => void bots.disconnect(BOT, person(BOB, 20)),
	"reconnect: its person is given it back": ({ bots }) => bots.reconnect(BOT, ada(20)),
	"reconnect: someone else tries": ({ bots }) => bots.reconnect(BOT, person(BOB, 20)),
	"set: its person pauses it": ({ bots }) => void bots.set(BOT, "paused", true, ada(20)),
	"set: its person resumes it": ({ bots }) => void bots.set(BOT, "paused", false, ada(20)),
	"set: its person makes it read-only": ({ bots }) =>
		void bots.set(BOT, "mayWrite", false, ada(20)),
	"admit: it calls the door": ({ bots }) => void bots.admit(ADA, BOT, "mcp", 20),
	"its person is removed from the workspace": (board) =>
		board.removePerson(ADA, person(BOB, 20), "gone"),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's bots have may move a bot's life and is in the table, or is here for
 * not doing so. A new method fails to compile at `EVERY_METHOD` until it is put in one of the two.
 */
const MOVED_BY = ["connect", "disconnect", "reconnect", "set", "admit"] as const
const NOT_MOVES = {
	get: "a read",
	mayActNow: "a read: whether it is connected and not paused",
	mark: "its session today was handed something from outside: what it writes is marked, it acts on",
	marked: "a read",
	heardOutside: "a read: whether words from outside may have reached it that day",
	mayActUnasked: "a read: whether it goes ahead, or its person is asked first",
	writesOutside: "a read: whether what it writes is marked as from outside",
	outsideWhy: "a read: why a bot's words are marked as from outside, so a screen says it plainly",
	names: "a read",
	of: "a read: a person's bots",
	signedIn: "a read: whether its sign-in stands, which a pause does not end",
} as const
type Unplaced = Exclude<keyof Board["bots"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Bob, who claimed the workspace; Ada, whom he invited; and Ada's bot, connected. */
const withBot = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.people.invite(ADA, person(BOB, 2))
	board.people.join(ADA, "Ada", ada(3))
	board.bots.connect(BOT, "Claude", ada(5))
	return { sql, board }
}

const tagOf = (board: Board): State | "gone" => {
	const bot = board.bots.get(BOT)
	return bot === undefined ? "gone" : botLifeOf(bot)._tag
}

/** What a move did: the state the bot is in after, or the refusal's tag. */
const after = (state: State, move: Move): string => {
	const { board } = withBot()
	REACH[state](board)
	assert.strictEqual(tagOf(board), state)
	try {
		MOVES[move](board)
	} catch (error) {
		if (isRefused(error)) {
			return `refused: ${error.tag}`
		}
		throw error
	}
	return tagOf(board)
}

/**
 * Where each move takes a bot from each state.
 *
 * - Only its person pauses, resumes or disconnects it; anyone else is refused.
 * - Paused, its calls are refused as paused: it keeps its sign-in. Its other choices (read-only,
 *   trusted) change without resuming it.
 * - Disconnected is for good for an app: its id is never signed in again. Only a bot that lives in
 *   kira is given its access back, by its person (Board.ts, `restoreBot`). Its calls are refused as signed
 *   out, and pausing or resuming it changes nothing a caller can see.
 * - Removing its person from the workspace disconnects it.
 */
const TABLE = {
	Connected: {
		"connect: its person allows the app again": "Connected",
		"disconnect: its person ends its access": "Disconnected",
		"disconnect: someone else tries": "refused: NotYours",
		"reconnect: its person is given it back": "Connected",
		"reconnect: someone else tries": "refused: NotYours",
		"set: its person pauses it": "Paused",
		"set: its person resumes it": "Connected",
		"set: its person makes it read-only": "Connected",
		"admit: it calls the door": "Connected",
		"its person is removed from the workspace": "Disconnected",
	},
	Paused: {
		"connect: its person allows the app again": "Paused",
		"disconnect: its person ends its access": "Disconnected",
		"disconnect: someone else tries": "refused: NotYours",
		"reconnect: its person is given it back": "Paused",
		"reconnect: someone else tries": "refused: NotYours",
		"set: its person pauses it": "Paused",
		"set: its person resumes it": "Connected",
		"set: its person makes it read-only": "Paused",
		"admit: it calls the door": "refused: Paused",
		"its person is removed from the workspace": "Disconnected",
	},
	Disconnected: {
		"connect: its person allows the app again": "refused: IdTaken",
		"disconnect: its person ends its access": "Disconnected",
		"disconnect: someone else tries": "refused: NotYours",
		"reconnect: its person is given it back": "Connected",
		"reconnect: someone else tries": "refused: NotYours",
		"set: its person pauses it": "Disconnected",
		"set: its person resumes it": "Disconnected",
		"set: its person makes it read-only": "Disconnected",
		"admit: it calls the door": "refused: SignedOut",
		"its person is removed from the workspace": "Disconnected",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: string } }

/** Whether a query's "may act now" condition holds for the bot. */
const queried = (sql: Sql): boolean =>
	any(sql, `SELECT 1 FROM bots AS b WHERE b.id = ? AND ${MAY_ACT_NOW("b")}`, BOT) &&
	any(sql, `SELECT 1 FROM bots WHERE id = ? AND ${MAY_ACT_NOW()}`, BOT)

describe("a bot's life", () => {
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

	it("may act only while connected, and a query and the board agree on it in every state", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const { sql, board } = withBot()
				REACH[state](board)
				try {
					MOVES[move](board)
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
				}
				const may = tagOf(board) === "Connected"
				assert.deepStrictEqual(
					[board.bots.mayActNow(BOT), queried(sql)],
					[may, may],
					`${state}, ${move}`,
				)
			}
		}
	})

	it("reads a bot that was paused and then disconnected as disconnected, with when", () => {
		const { board } = withBot()
		board.bots.set(BOT, "paused", true, ada(10))
		board.bots.disconnect(BOT, ada(11))
		const bot = board.bots.get(BOT)
		assert.deepStrictEqual(bot === undefined ? undefined : botLifeOf(bot), {
			_tag: "Disconnected",
			at: 11,
		})
		assert.isFalse(board.bots.mayActNow(BOT))
		assert.isFalse(board.bots.mayActNow(`agent_${"0".repeat(32)}`))
	})
})
