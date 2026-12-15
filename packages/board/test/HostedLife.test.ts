import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import type { HostedLife } from "../src/HostedBots.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot that lives here, as a table: every state against every move the board offers on such a
// bot, and where it lands. Each cell is what the board does. A new state, or a new method on
// the board's hosted bots, does not compile until it is placed here.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const ada = (at: number) => person(ADA, at)
const HOST = { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }

/** A state in words: a failed bot says whether it was ever made, a ready one what it is now. */
const named = (life: HostedLife) => {
	if (life._tag === "Failed") {
		return life.made ? "Failed, made before" : "Failed, never made"
	}
	return life._tag === "Ready" ? (`Ready: ${life.now}` as const) : life._tag
}
type State = ReturnType<typeof named>

/** A bot brought to each state by the board's own moves. */
const REACH = {
	Making: () => undefined,
	"Failed, never made": ({ hosted }) => hosted.failed(MAX, "The host said no", 20),
	"Failed, made before": ({ hosted }) => {
		hosted.made(MAX, HOST, 20)
		hosted.failed(MAX, "The host said no", 21)
	},
	"Ready: Live": ({ hosted }) => hosted.made(MAX, HOST, 20),
	"Ready: Updating": ({ hosted }) => {
		hosted.made(MAX, HOST, 20)
		hosted.edit(MAX, { instructions: "Be brief." }, ada(21))
	},
	"Ready: Paused": ({ hosted, bots }) => {
		hosted.made(MAX, HOST, 20)
		bots.set(MAX, "paused", true, ada(21))
	},
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a bot's life, each made once on a bot in some state. */
const MOVES = {
	"make again": ({ hosted }) =>
		void hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(30), null),
	"edit: its instructions": ({ hosted }) =>
		void hosted.edit(MAX, { instructions: "Be thorough." }, ada(30)),
	"edit: only its look": ({ hosted }) => void hosted.edit(MAX, { emoji: "🐙" }, ada(30)),
	"made: the host made it": ({ hosted }) => hosted.made(MAX, HOST, 30),
	"heard: the host has its latest": ({ hosted }) => hosted.heard(MAX, 30),
	"heard: the host has what it was before": ({ hosted }) => hosted.heard(MAX, 5),
	"failed: the host said no": ({ hosted }) => hosted.failed(MAX, "No again", 30),
	"retry: its person tries again": ({ hosted }) => hosted.retry(MAX, ada(30)),
	"its person pauses it": ({ bots }) => void bots.set(MAX, "paused", true, ada(30)),
	"its person resumes it": ({ bots }) => void bots.set(MAX, "paused", false, ada(30)),
	"its person disconnects it": ({ bots }) => void bots.disconnect(MAX, ada(30)),
	"hostLost: the host forgot its agent": ({ hosted }) => void hosted.hostLost(MAX, HOST.agent, 30),
	"nudge: what its agent should hold moved": ({ hosted }) => hosted.nudge(MAX, 30),
	"setInstructions: it writes its own": ({ hosted }) =>
		void hosted.setInstructions(MAX, "Be kind.", actorOf(ADA, MAX, "mcp", 30), "i1"),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's hosted bots have may move a bot's life and is in the table, or is
 * here for not doing so. A new method fails to compile at `EVERY_METHOD` until it is placed.
 * (Pausing and disconnecting are moves of any bot, on the board's bots: they are in the table.)
 */
const MOVED_BY = [
	"make",
	"edit",
	"made",
	"heard",
	"failed",
	"retry",
	"hostLost",
	"nudge",
	"setInstructions",
] as const
const NOT_MOVES = {
	get: "a read",
	life: "a read: where a bot is",
	own: "a check that a bot is the caller's",
	of: "a read: a person's bots",
	templates: "a read: the bots teammates offer to copy",
	work: "a read: the bots the host is behind on",
	seen: "its person read a chat up to an answer: nothing of the bot",
	mute: "a person hears less of a bot: their own choice, nothing of its life",
	muted: "a read: the bots a person muted",
	unmuteAllOf: "the mutes of a bot or person that is gone: nothing of its life",
	byKey: "a read: whose key this is",
	chat: "a read of a chat",
	zoneOf: "a read: where a person's clock is",
	chats: "a read",
	chatsOf: "a read",
	atWork: "a read",
	onHost: "a read",
	ownChat: "a read of the caller's chat",
	unstarted: "a read: the chats that wait for a run",
	holdFile: "a file is kept for a chat about to begin: nothing of the bot",
	startChat: "a chat with it begins: nothing of the bot",
	say: "its person says something in a chat",
	attach: "a chat's run started",
	failChat: "a chat's run could not start: the chat failed, not the bot",
	retryChat: "a chat is tried again",
	stood: "how a chat's run stands",
	touched: "a chat was looked at",
	sharedWith: "a read: the bots teammates share",
	keysWanted: "a read: teammates' keys the server has to make",
	keyMade: "a teammate's door key was made: their key's own life, not the bot's or a chat's",
	keyFailed: "a teammate's key wasn't made: their key's own life, not the bot's or a chat's",
	vaultsGone: "a read: host vaults of keys that went",
	vaultDropped: "a chore done on the host",
	teammate: "a read: whether a person is a teammate of a bot",
	doorOf: "a read: the bot's own door, for a step Kira sends as it",
	used: "a count of what a chat has used: where the chat or its bot stands is not changed",
	onTheHost:
		"a read: the bots on the host whose agents' connections are kept as the board has them",
	conversation: "a read: a person's one conversation with a bot",
	vaultFor: "a read: the vault a person's chats with a bot run under, and its agent",
} as const
type Unplaced = Exclude<keyof Board["hosted"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Ada and her bot Max, just asked for: the host has yet to make it. */
const withBot = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	return board
}

const stateOf = (board: Board): State | "gone" => {
	const life = board.hosted.life(MAX)
	return life === undefined ? "gone" : named(life)
}

/** A bot in a state, after a move: what became of the move, and the board. */
const moved = (state: State, move: Move) => {
	const board = withBot()
	REACH[state](board)
	assert.strictEqual(stateOf(board), state)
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
 * Where each move takes a bot from each state.
 *
 * - Only the host making it takes a bot out of Making, and a bot is made once.
 * - A failure stays until its person tries again: then a bot never made is Making again, and
 *   one made before is Ready as it was.
 * - Changing what the host must hear of (its instructions, name or model) makes a live bot
 *   Updating until the host has heard that change; its look alone does not. Word from the host
 *   of what it was before leaves it Updating.
 * - Paused wins over Updating: a paused bot reads Paused whatever is yet to be heard, and is
 *   Updating or Live again when resumed.
 * - Pausing or resuming a bot that is not Ready changes nothing a person sees until it is.
 * - Disconnected, it is gone from here.
 * - The host forgetting the agent it made (a host replaced) makes a bot Making again, its failure
 *   gone, whatever it was: it is made there again as new. One never made holds no agent to forget.
 * - Writing its own instructions is as its person changing them: a live bot is Updating.
 * - A key set for one of its connections has its agent looked at again, and leaves it where it is.
 * - The host making a bot that was marked failed makes it Ready: that it exists there outranks
 *   an older "couldn't". (A bot made before that failed since keeps its failure: `made` is once.)
 */
const TABLE = {
	Making: {
		"make again": "Making",
		"edit: its instructions": "Making",
		"edit: only its look": "Making",
		"made: the host made it": "Ready: Live",
		"heard: the host has its latest": "Making",
		"heard: the host has what it was before": "Making",
		"failed: the host said no": "Failed, never made",
		"retry: its person tries again": "Making",
		"its person pauses it": "Making",
		"its person resumes it": "Making",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Making",
		"setInstructions: it writes its own": "Making",
	},
	"Failed, never made": {
		"make again": "Failed, never made",
		"edit: its instructions": "Failed, never made",
		"edit: only its look": "Failed, never made",
		"made: the host made it": "Ready: Live",
		"heard: the host has its latest": "Failed, never made",
		"heard: the host has what it was before": "Failed, never made",
		"failed: the host said no": "Failed, never made",
		"retry: its person tries again": "Making",
		"its person pauses it": "Failed, never made",
		"its person resumes it": "Failed, never made",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Failed, never made",
		"nudge: what its agent should hold moved": "Failed, never made",
		"setInstructions: it writes its own": "Failed, never made",
	},
	"Failed, made before": {
		"make again": "Failed, made before",
		"edit: its instructions": "Failed, made before",
		"edit: only its look": "Failed, made before",
		"made: the host made it": "Failed, made before",
		"heard: the host has its latest": "Failed, made before",
		"heard: the host has what it was before": "Failed, made before",
		"failed: the host said no": "Failed, made before",
		"retry: its person tries again": "Ready: Live",
		"its person pauses it": "Failed, made before",
		"its person resumes it": "Failed, made before",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Failed, made before",
		"setInstructions: it writes its own": "Failed, made before",
	},
	"Ready: Live": {
		"make again": "Ready: Live",
		"edit: its instructions": "Ready: Updating",
		"edit: only its look": "Ready: Live",
		"made: the host made it": "Ready: Live",
		"heard: the host has its latest": "Ready: Live",
		"heard: the host has what it was before": "Ready: Live",
		"failed: the host said no": "Failed, made before",
		"retry: its person tries again": "Ready: Live",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Live",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Live",
		"setInstructions: it writes its own": "Ready: Updating",
	},
	"Ready: Updating": {
		"make again": "Ready: Updating",
		"edit: its instructions": "Ready: Updating",
		"edit: only its look": "Ready: Updating",
		"made: the host made it": "Ready: Updating",
		"heard: the host has its latest": "Ready: Live",
		"heard: the host has what it was before": "Ready: Updating",
		"failed: the host said no": "Failed, made before",
		"retry: its person tries again": "Ready: Updating",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Updating",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Updating",
		"setInstructions: it writes its own": "Ready: Updating",
	},
	"Ready: Paused": {
		"make again": "Ready: Paused",
		"edit: its instructions": "Ready: Paused",
		"edit: only its look": "Ready: Paused",
		"made: the host made it": "Ready: Paused",
		"heard: the host has its latest": "Ready: Paused",
		"heard: the host has what it was before": "Ready: Paused",
		"failed: the host said no": "Failed, made before",
		"retry: its person tries again": "Ready: Paused",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Live",
		"its person disconnects it": "gone",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Paused",
		"setInstructions: it writes its own": "Ready: Paused",
	},
} satisfies {
	readonly [S in State]: { readonly [M in Move]: State | "gone" | `refused: ${string}` }
}

describe("the life of a bot that lives here", () => {
	it("moves as the table says: every state, every move", () => {
		assert.isTrue(EVERY_METHOD)
		const found = Object.fromEntries(
			STATES.map((state) => [
				state,
				Object.fromEntries(
					MOVE_NAMES.map((move) => {
						const { board, refused } = moved(state, move)
						return [move, refused === null ? stateOf(board) : `refused: ${refused}`]
					}),
				),
			]),
		)
		assert.deepStrictEqual(found, TABLE)
	})

	it("has a chat started for it only while it is ready and live, in every state", () => {
		for (const state of STATES) {
			for (const move of MOVE_NAMES) {
				const { board } = moved(state, move)
				const now = stateOf(board)
				if (now === "gone") {
					continue
				}
				board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, ada(40))
				assert.deepStrictEqual(
					board.hosted.unstarted(10).map((waiting) => waiting.chat.id),
					now === "Ready: Live" ? [CHAT] : [],
					`${state}, ${move}: ${now}`,
				)
			}
		}
	})

	it("reads ready on its person's page once the host has made it, whatever was said before", () => {
		const board = withBot()
		board.hosted.failed(MAX, "The host could not be reached", 20)
		assert.deepStrictEqual(
			[board.hosted.get(MAX)?.state, board.hosted.get(MAX)?.failure],
			["failed", "The host could not be reached"],
		)
		// the host did make it: the answer that it couldn't came first, or was wrong
		board.hosted.made(MAX, HOST, 21)
		const [listed] = board.hosted.of(ADA)
		assert.deepStrictEqual([listed?.state, listed?.failure], ["ready", null])
		// and a chat with it may start, with nothing for its person to retry
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, ada(22))
		assert.deepStrictEqual(
			board.hosted.unstarted(10).map((waiting) => waiting.chat.id),
			[CHAT],
		)
	})

	it("answers a page one word for it, as before: making, failed or ready", () => {
		const words = STATES.map((state) => {
			const board = withBot()
			REACH[state](board)
			return [state, board.hosted.get(MAX)?.state]
		})
		assert.deepStrictEqual(words, [
			["Making", "making"],
			["Failed, never made", "failed"],
			["Failed, made before", "failed"],
			["Ready: Live", "ready"],
			["Ready: Updating", "ready"],
			["Ready: Paused", "ready"],
		])
	})
})
