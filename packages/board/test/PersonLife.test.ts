import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { INVITE_LASTS } from "../src/People.ts"
import type { PersonLife } from "../src/People.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A person, as a table: every state against every move the board offers on a person, and where
// it lands. Each cell is what the board does. A new state, or a new method on the board's
// people, does not compile until it is placed here.

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const CAL = "cal@example.com"
const BOT = `agent_${"c".repeat(32)}`
const DAY = 86_400_000
/** When the moves are made: more than an invitation's 7 days after the workspace began. */
const NOW = 100 * DAY
const ada = (at: number) => person(ADA, at)

/** Bea's state: one of a person's lives, or never seen here; a lapsed invitation is told apart. */
type State = PersonLife["_tag"] | "Never seen" | "Invited, run out"

/** Bea brought to each state by the board's own moves. Ada and Cal are members throughout. */
const REACH = {
	"Never seen": () => undefined,
	Invited: ({ people }) => void people.invite(BEA, ada(NOW - DAY)),
	"Invited, run out": ({ people }) => void people.invite(BEA, ada(NOW - INVITE_LASTS - DAY)),
	Member: ({ people }) => {
		people.invite(BEA, ada(NOW - DAY))
		people.join(BEA, "Bea", person(BEA, NOW - DAY + 1))
	},
	Removed: ({ people }) => {
		people.invite(BEA, ada(NOW - DAY))
		people.join(BEA, "Bea", person(BEA, NOW - DAY + 1))
		people.remove(BEA, ada(NOW - DAY + 2))
	},
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a person's life, each made once on Bea in some state. */
const MOVES = {
	"join: she signs in": ({ people }) => void people.join(BEA, "Bea", person(BEA, NOW)),
	"join: someone else signs in as her": ({ people }) => void people.join(BEA, "Bea", ada(NOW)),
	"invite: a member invites her": ({ people }) => void people.invite(BEA, ada(NOW)),
	"invite: a bot tries": ({ people }) => void people.invite(BEA, actorOf(ADA, BOT, "mcp", NOW)),
	"withdraw: a member takes the invitation back": ({ people }) => people.withdraw(BEA, ada(NOW)),
	"remove: a member removes her": ({ people }) => people.remove(BEA, ada(NOW)),
	"removePerson: with what follows from it": (board) => board.removePerson(BEA, ada(NOW), "gone"),
	"everyone: the list is read, which sweeps": ({ people }) => void people.everyone(NOW),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's people have may move a person's life and is in the table, or is here
 * for not doing so. A new method fails to compile at `EVERY_METHOD` until it is placed.
 */
const MOVED_BY = ["join", "invite", "withdraw", "remove", "everyone"] as const
const NOT_MOVES = {
	member: "a read: whether an address is a member",
	works: "a read: whether an address does work here, more than looking",
	claiming: "a read: whether nobody has joined yet",
	mayJoin: "a read: whether an address may join now",
	get: "a read",
	life: "a read: where a person is",
	has: "a read: whether an address is a member",
	list: "a read: the members",
	signInsDue: "a read: who left long enough ago for their bots' sign-ins to go",
	needs: "a read: whether a person's role reaches this far",
	setRole: "what a member may do: they are one before and after (Roles.test.ts)",
	rename: "a person's name: who they are named, not whether they are a member",
} as const
type Unplaced = Exclude<keyof Board["people"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Ada, who claimed the workspace, and Cal, whom she invited: two members, long ago. */
const withPeople = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(CAL, ada(2))
	board.people.join(CAL, "Cal", person(CAL, 3))
	board.bots.connect(BOT, "Claude", ada(4))
	return board
}

const stateOf = (board: Board, at: number): State => {
	const life = board.people.life(BEA, at)
	if (life === undefined) {
		return "Never seen"
	}
	// a row still marked invited whose time has passed: it reads Removed, said apart here
	return life._tag === "Removed" && board.people.get(BEA)?.state === "invited"
		? "Invited, run out"
		: life._tag
}

/** Bea in a state, after a move: what became of the move, and the board. */
const moved = (state: State, move: Move) => {
	const board = withPeople()
	REACH[state](board)
	assert.strictEqual(stateOf(board, NOW), state)
	try {
		MOVES[move](board)
	} catch (error) {
		if (isRefused(error)) {
			return { board, refused: error.tag }
		}
		throw error
	}
	return { board, refused: null }
}

/**
 * Where each move takes a person from each state.
 *
 * - A person joins only as themselves, and only while invited (the first ever to sign in aside).
 * - Only a member who is a person invites, withdraws or removes; a bot never does.
 * - An invitation past its 7 days is over from that moment: she cannot join, and there is
 *   nothing to withdraw. Reading the list of everyone sweeps the row to Removed.
 * - Anyone not a member can be invited, again or anew; a member cannot.
 * - Only a member is removed.
 */
const TABLE = {
	"Never seen": {
		"join: she signs in": "refused: NotInvited",
		"join: someone else signs in as her": "refused: NotYours",
		"invite: a member invites her": "Invited",
		"invite: a bot tries": "refused: PeopleOnly",
		"withdraw: a member takes the invitation back": "refused: NotFound",
		"remove: a member removes her": "refused: NotFound",
		"removePerson: with what follows from it": "refused: NotFound",
		"everyone: the list is read, which sweeps": "Never seen",
	},
	Invited: {
		"join: she signs in": "Member",
		"join: someone else signs in as her": "refused: NotYours",
		"invite: a member invites her": "Invited",
		"invite: a bot tries": "refused: PeopleOnly",
		"withdraw: a member takes the invitation back": "Removed",
		"remove: a member removes her": "refused: NotFound",
		"removePerson: with what follows from it": "refused: NotFound",
		"everyone: the list is read, which sweeps": "Invited",
	},
	"Invited, run out": {
		"join: she signs in": "refused: NotInvited",
		"join: someone else signs in as her": "refused: NotYours",
		"invite: a member invites her": "Invited",
		"invite: a bot tries": "refused: PeopleOnly",
		"withdraw: a member takes the invitation back": "refused: NotFound",
		"remove: a member removes her": "refused: NotFound",
		"removePerson: with what follows from it": "refused: NotFound",
		"everyone: the list is read, which sweeps": "Removed",
	},
	Member: {
		"join: she signs in": "Member",
		"join: someone else signs in as her": "refused: NotYours",
		"invite: a member invites her": "refused: NameTaken",
		"invite: a bot tries": "refused: PeopleOnly",
		"withdraw: a member takes the invitation back": "refused: NotFound",
		"remove: a member removes her": "Removed",
		"removePerson: with what follows from it": "Removed",
		"everyone: the list is read, which sweeps": "Member",
	},
	Removed: {
		"join: she signs in": "refused: NotInvited",
		"join: someone else signs in as her": "refused: NotYours",
		"invite: a member invites her": "Invited",
		"invite: a bot tries": "refused: PeopleOnly",
		"withdraw: a member takes the invitation back": "refused: NotFound",
		"remove: a member removes her": "refused: NotFound",
		"removePerson: with what follows from it": "refused: NotFound",
		"everyone: the list is read, which sweeps": "Removed",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: State | `refused: ${string}` } }

describe("a person's life", () => {
	it("moves as the table says: every state, every move", () => {
		assert.isTrue(EVERY_METHOD)
		const found = Object.fromEntries(
			STATES.map((state) => [
				state,
				Object.fromEntries(
					MOVE_NAMES.map((move) => {
						const { board, refused } = moved(state, move)
						return [move, refused === null ? stateOf(board, NOW) : `refused: ${refused}`]
					}),
				),
			]),
		)
		assert.deepStrictEqual(found, TABLE)
	})

	it("may join exactly when her life says so, and is a member only as a Member, in every cell", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const { board } = moved(state, move)
				const life = board.people.life(BEA, NOW)
				assert.deepStrictEqual(
					[board.people.mayJoin(BEA, NOW), board.people.member(BEA), board.people.has(BEA)],
					[
						life !== undefined && life._tag !== "Removed",
						life?._tag === "Member",
						life?._tag === "Member",
					],
					`${state}, ${move}`,
				)
			}
		}
	})

	it("says until when an invitation stands, and reads it as over from that moment", () => {
		const board = withPeople()
		board.people.invite(BEA, ada(NOW))
		assert.deepStrictEqual(board.people.life(BEA, NOW), {
			_tag: "Invited",
			by: ADA,
			until: NOW + INVITE_LASTS,
		})
		assert.strictEqual(board.people.life(BEA, NOW + INVITE_LASTS - 1)?._tag, "Invited")
		// at its time it is over, before anything has swept the row
		assert.strictEqual(board.people.life(BEA, NOW + INVITE_LASTS)?._tag, "Removed")
		assert.isFalse(board.people.mayJoin(BEA, NOW + INVITE_LASTS))
	})
})
