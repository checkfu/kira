import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import type { BotLife } from "../src/HostedBots.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { copiesOf } from "./sqlite.ts"

// A bot that lives here, as a table: every state against every move the board offers on such a
// bot, and where it lands. Each cell is what the board does. A new state, or a new method on
// the board's hosted bots, does not compile until it is placed here.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OTHER = `agent_${"f".repeat(32)}`
const CHAT = "chat_00000001"
const ada = (at: number) => person(ADA, at)
const HOST = { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }

/** A state in words: a failed bot says whether it was ever made, a ready one what it is now. */
const named = (life: BotLife) => {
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
	Retired: (board) => {
		board.hosted.made(MAX, HOST, 20)
		board.disconnectBot(MAX, ada(21))
	},
	Gone: (board) => {
		board.hosted.made(MAX, HOST, 20)
		board.disconnectBot(MAX, ada(21))
		board.deleteBot(MAX, ada(22))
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
	"tryWaiting: the agent service was away, and is back": ({ hosted }) => {
		hosted.failed(MAX, "It is away", 30, true)
		hosted.tryWaiting("all", 31)
	},
	"its person pauses it": ({ bots }) => void bots.set(MAX, "paused", true, ada(30)),
	"its person resumes it": ({ bots }) => void bots.set(MAX, "paused", false, ada(30)),
	"its person retires it": (board) => void board.disconnectBot(MAX, ada(30)),
	"its person restores it": (board) => void board.restoreBot(MAX, ada(30)),
	"its person deletes it for good": (board) => board.deleteBot(MAX, ada(30)),
	"hostLost: the host forgot its agent": ({ hosted }) => void hosted.hostLost(MAX, HOST.agent, 30),
	"nudge: what its agent should hold moved": ({ hosted }) => hosted.nudge(MAX, 30),
	"holdsSecrets: it was given a secret of its own": ({ hosted }) =>
		hosted.holdsSecrets(MAX, true, 30),
	"setInstructions: it writes its own": ({ hosted }) =>
		void hosted.setInstructions(MAX, "Be kind.", actorOf(ADA, MAX, "mcp", 30), "i1"),
	"setSelf: it takes another name": ({ hosted }) =>
		void hosted.setSelf(MAX, { name: "Scout" }, actorOf(ADA, MAX, "mcp", 30), "s1"),
	"editFor: another of its person's bots renames it": ({ hosted }) =>
		void hosted.editFor(MAX, { name: "Scout" }, actorOf(ADA, OTHER, "mcp", 30), "o1"),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's hosted bots have may move a bot's life and is in the table, or is
 * here for not doing so. A new method fails to compile at `EVERY_METHOD` until it is placed.
 * (Pausing is a move of any bot, and retiring, restoring and deleting reach other records: they are
 * the board's, and in the table.)
 */
const MOVED_BY = [
	"make",
	"edit",
	"made",
	"heard",
	"failed",
	"retry",
	"tryWaiting",
	"hostLost",
	"nudge",
	"holdsSecrets",
	"setInstructions",
	"setSelf",
	"editFor",
	"letGo",
] as const
const NOT_MOVES = {
	makeFor: "a bot makes another: its own life is not moved, and the other's begins as with make",
	get: "a read",
	life: "a read: where a bot is",
	nameOf: "a read: a bot's name, whatever became of it",
	retired: "a read: the bots no longer here that a person can still read",
	retiredAt: "a read: when its person retired it",
	atWorkNow: "a read: the turns retiring it stops",
	readChat: "a read of the caller's chat, whatever became of its bot",
	agentsGone: "a read: host agents of bots deleted for good",
	agentArchived: "a chore done on the host",
	own: "a check that a bot is the caller's",
	of: "a read: a person's bots",
	templates: "a read: the bots teammates offer to copy",
	work: "a read: the bots the host is behind on",
	unread: "its person marked a chat to come back to: nothing of the bot",
	seen: "its person read a chat up to an answer: nothing of the bot",
	mute: "a person hears less of a bot: their own choice, nothing of its life",
	muted: "a read: the bots a person muted",
	voices: "a read: the voices a person chose",
	setVoice: "a person's own choice of a voice",
	dropChoicesOf: "the mutes of a bot or person that is gone: nothing of its life",
	byKey: "a read: whose key this is",
	chat: "a read of a chat",
	zoneOf: "a read: where a person's clock is",
	chats: "a read",
	chatsOf: "a read",
	atWork: "a read",
	onHost: "a read",
	ownChat: "a read of the caller's chat",
	replyPins: "a read of the person's saved replies",
	pinReply: "changes the person's saved references without moving the chat or bot",
	unstarted: "a read: the chats that wait for a run",
	holdFile: "a file is kept for a chat about to begin: nothing of the bot",
	startChat: "a chat with it begins: nothing of the bot",
	openChat: "the same, from an app that asks it",
	attach: "a chat's run started",
	failChat: "a chat's run could not start: the chat failed, not the bot",
	retryChat: "a chat is tried again",
	stood: "how a chat's run stands",
	touched: "a chat was looked at",
	sharedWith: "a read: the bots teammates share",
	keysWanted: "a read: teammates' keys the server has to make",
	keyMade: "a teammate's door key was made: their key's own life, not the bot's or a chat's",
	keyFailed: "a teammate's key wasn't made: their key's own life, not the bot's or a chat's",
	chatKey: "a read: whether a teammate's chat has its key",
	wantBareKey: "asks for the key of chats somebody else woke: the key's own life, not the bot's",
	isBare: "a read: whether it is at work without what is its person's alone",
	waitsOnHost: "a read: when what waits for the agent service was last tried",
	vaultsGone: "a read: host vaults of keys that went",
	vaultDropped: "a chore done on the host",
	folderOf: "a read: where the host keeps its files for a person",
	folderMade: "a chore done on the host",
	folderLost: "a chore: the host forgot it",
	foldersGone: "a read: host folders of deleted bots",
	folderDropped: "a chore done on the host",
	runsWith: "a read: the host sessions of a person's last conversations",
	keptOf: "a read: files it keeps",
	keptSeen: "what the host holds, written down",
	keptGone: "what the host no longer holds",
	foldersLeft: "folders of people long gone",
	signInsGone: "what the host holds for bots whose person left",
	starting: "what its session is asked for with",
	startRefused: "what its session is asked for with",
	teammate: "a read: whether a person is a teammate of a bot",
	doorOf: "a read: the bot's own door, for a step kira sends as it",
	used: "a count of what a chat has used: where the chat or its bot stands is not changed",
	onTheHost:
		"a read: the bots on the host whose agents' connections are kept as the board has them",
	conversation: "a read: a person's one conversation with a bot",
	vaultFor: "a read: the vault a person's chats with a bot run under, and its agent",
	chatOnSession: "a read: the chat a host session is, and whose",
	sessionsOf: "a read: the sessions a change to a bot's agent has still to reach",
	instructionsToTell:
		"a read: what a bot's person changed of its instructions since a conversation heard them",
	instructionsTold:
		"what a conversation was told of its bot's instructions: the bot's own state is not changed",
	toolsHeld:
		"what its connected apps' tools are, as its agent was told them: the bot's own state is not changed",
	appsHeld: "a read: which servers those tools are on",
	nameToTell: "a read: its name, when a conversation has not heard it",
	nameTold: "what a conversation was told of its bot's name: the bot's own state is not changed",
	mayTell: "a read: the bot, for whoever may change what it is told",
	toolsToTell: "a read: its connected apps' tools, when a conversation has not heard them",
	toolsTold: "what a conversation was told of its bot's tools: the bot's own state is not changed",
	feedAfter: "a read: which events of a chat are its own",
	asideEnds: "a read: when the next side question is put away",
	endAsides: "puts side questions away: nothing of a bot",
	firstOf: "a read: the bot of a person who ever had one",
	reaches: "a read: whether a person may use a bot",
	doorSeen: "a read: the door address any request through the door last said",
	onMachine: "a read: whether a conversation is on its person's machine",
	spoke: "its person's own words went to a conversation: nothing of the bot",
	wordGoes: "words are on their way to a run: nothing of the bot",
	seenDoor: "the workspace's door address, kept in its settings: nothing of a bot or a chat",
	open: "the person has a chat open: where they last were, nothing of a bot or a chat",
	wantBareKey:
		"a key is asked for, for chats somebody else woke: the key's own life, not the bot's",
	isBare: "a read: whether a caller has the bot without what is its person's alone",
	waitsOnHost: "a read: when what waits for the agent service was last tried",
	tryWaiting:
		"a bot that waits for the agent service is tried again, as by its person: BotTending.test.ts",
} as const
type Unplaced = Exclude<keyof Board["hosted"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** Ada and her bot Max, just asked for, copied: the migrations run once, and no two boards share. */
const fresh = copiesOf((sql) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
})
const withBot = (): Board => makeBoard(fresh())

const stateOf = (board: Board): State => {
	const life = board.hosted.life(MAX)
	assert.isDefined(life)
	return named(life ?? { _tag: "Gone" })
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
 * - A failure for the agent service's being away is gone by itself once it is back: the bot is as it was.
 * - Changing what the host must hear of (its instructions, name or model) makes a live bot
 *   Updating until the host has heard that change; its look alone does not. Word from the host
 *   of what it was before leaves it Updating.
 * - Paused wins over Updating: a paused bot reads Paused whatever is yet to be heard, and is
 *   Updating or Live again when resumed.
 * - Pausing or resuming a bot that is not Ready changes nothing a person sees until it is.
 * - Retired, it stays so whatever the host says, and only its person moves it: restored, it is as it
 *   was; deleted for good, it is Gone, which nothing leaves. A bot is deleted only once retired.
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
		"tryWaiting: the agent service was away, and is back": "Making",
		"its person pauses it": "Making",
		"its person resumes it": "Making",
		"its person retires it": "Retired",
		"its person restores it": "Making",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Making",
		"holdsSecrets: it was given a secret of its own": "Making",
		"setInstructions: it writes its own": "Making",
		"setSelf: it takes another name": "Making",
		"editFor: another of its person's bots renames it": "Making",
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
		"tryWaiting: the agent service was away, and is back": "Making",
		"its person pauses it": "Failed, never made",
		"its person resumes it": "Failed, never made",
		"its person retires it": "Retired",
		"its person restores it": "Failed, never made",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Failed, never made",
		"nudge: what its agent should hold moved": "Failed, never made",
		"holdsSecrets: it was given a secret of its own": "Failed, never made",
		"setInstructions: it writes its own": "Failed, never made",
		"setSelf: it takes another name": "Failed, never made",
		"editFor: another of its person's bots renames it": "Failed, never made",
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
		"tryWaiting: the agent service was away, and is back": "Ready: Live",
		"its person pauses it": "Failed, made before",
		"its person resumes it": "Failed, made before",
		"its person retires it": "Retired",
		"its person restores it": "Failed, made before",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Failed, made before",
		"holdsSecrets: it was given a secret of its own": "Failed, made before",
		"setInstructions: it writes its own": "Failed, made before",
		"setSelf: it takes another name": "Failed, made before",
		"editFor: another of its person's bots renames it": "Failed, made before",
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
		"tryWaiting: the agent service was away, and is back": "Ready: Live",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Live",
		"its person retires it": "Retired",
		"its person restores it": "Ready: Live",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Live",
		"holdsSecrets: it was given a secret of its own": "Ready: Updating",
		"setInstructions: it writes its own": "Ready: Updating",
		"setSelf: it takes another name": "Ready: Updating",
		"editFor: another of its person's bots renames it": "Ready: Updating",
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
		"tryWaiting: the agent service was away, and is back": "Ready: Updating",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Updating",
		"its person retires it": "Retired",
		"its person restores it": "Ready: Updating",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Updating",
		"holdsSecrets: it was given a secret of its own": "Ready: Updating",
		"setInstructions: it writes its own": "Ready: Updating",
		"setSelf: it takes another name": "Ready: Updating",
		"editFor: another of its person's bots renames it": "Ready: Updating",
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
		"tryWaiting: the agent service was away, and is back": "Ready: Paused",
		"its person pauses it": "Ready: Paused",
		"its person resumes it": "Ready: Live",
		"its person retires it": "Retired",
		"its person restores it": "Ready: Paused",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Making",
		"nudge: what its agent should hold moved": "Ready: Paused",
		"holdsSecrets: it was given a secret of its own": "Ready: Paused",
		"setInstructions: it writes its own": "Ready: Paused",
		"setSelf: it takes another name": "Ready: Paused",
		"editFor: another of its person's bots renames it": "Ready: Paused",
	},
	Retired: {
		"make again": "Retired",
		"edit: its instructions": "refused: NotFound",
		"edit: only its look": "refused: NotFound",
		"made: the host made it": "Retired",
		"heard: the host has its latest": "Retired",
		"heard: the host has what it was before": "Retired",
		"failed: the host said no": "Retired",
		"retry: its person tries again": "refused: NotFound",
		"tryWaiting: the agent service was away, and is back": "Retired",
		"its person pauses it": "Retired",
		"its person resumes it": "Retired",
		"its person retires it": "Retired",
		"its person restores it": "Ready: Live",
		"its person deletes it for good": "Gone",
		"hostLost: the host forgot its agent": "Retired",
		"nudge: what its agent should hold moved": "Retired",
		"holdsSecrets: it was given a secret of its own": "Retired",
		"setInstructions: it writes its own": "refused: NotFound",
		"setSelf: it takes another name": "refused: NotFound",
		"editFor: another of its person's bots renames it": "refused: NotFound",
	},
	Gone: {
		"make again": "Gone",
		"edit: its instructions": "refused: NotFound",
		"edit: only its look": "refused: NotFound",
		"made: the host made it": "Gone",
		"heard: the host has its latest": "Gone",
		"heard: the host has what it was before": "Gone",
		"failed: the host said no": "Gone",
		"retry: its person tries again": "refused: NotFound",
		"tryWaiting: the agent service was away, and is back": "Gone",
		"its person pauses it": "Gone",
		"its person resumes it": "Gone",
		"its person retires it": "Gone",
		"its person restores it": "refused: NotFound",
		"its person deletes it for good": "refused: NotFound",
		"hostLost: the host forgot its agent": "Gone",
		"nudge: what its agent should hold moved": "Gone",
		"holdsSecrets: it was given a secret of its own": "Gone",
		"setInstructions: it writes its own": "refused: NotFound",
		"setSelf: it takes another name": "refused: NotFound",
		"editFor: another of its person's bots renames it": "refused: NotFound",
	},
} satisfies {
	readonly [S in State]: { readonly [M in Move]: State | `refused: ${string}` }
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
		for (const state of STATES.filter((each) => each !== "Retired" && each !== "Gone")) {
			for (const move of MOVE_NAMES) {
				const { board } = moved(state, move)
				const now = stateOf(board)
				if (now === "Retired" || now === "Gone") {
					assert.strictEqual(
						refusedAs(() => board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, ada(40))),
						"NotFound",
					)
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
			// no longer here, it is in no list of bots that are
			["Retired", undefined],
			["Gone", undefined],
		])
	})

	it("is retired and restored as lines its person can undo, with its work back", () => {
		const board = withBot()
		board.hosted.made(MAX, HOST, 20)
		board.issues.file({ id: "i1", title: "One" }, ada(21), "k1")
		board.issues.file({ id: "i2", title: "Two" }, ada(22), "k2")
		for (const id of ["i1", "i2"]) {
			board.issues.edit(id, "delegate", null, MAX, ada(23), `give:${id}`)
		}
		const delegates = () => ["i1", "i2"].map((id) => board.issues.get(id)?.delegate)
		board.disconnectBot(MAX, ada(30))
		assert.deepStrictEqual([stateOf(board), delegates()], ["Retired", [null, null]])
		assert.isUndefined(board.hosted.byKey("d1"), "its key opens nothing")
		// Ctrl+Z is the same as Restore, and can itself be put back
		board.undoLast(ada(31), 0, "u1")
		assert.deepStrictEqual([stateOf(board), delegates()], ["Ready: Live", [MAX, MAX]])
		assert.strictEqual(board.hosted.byKey("d1")?.bot, MAX)
		board.disconnectBot(MAX, ada(32))
		// one was archived since: only the other comes back
		board.issues.edit("i2", "archived", false, true, ada(33), "away")
		board.restoreBot(MAX, ada(34))
		assert.deepStrictEqual([stateOf(board), delegates()], ["Ready: Live", [MAX, null]])
		const restored = board.lastLine()
		board.undo(restored, ada(35), "u2")
		assert.strictEqual(stateOf(board), "Retired")
	})

	it("restored while paused, comes back without the channel it listened to, which it may not hear while paused", () => {
		const board = withBot()
		board.hosted.made(MAX, HOST, 20)
		board.channels.create({ id: "c1", title: "ops" }, ada(21), "c1")
		board.channels.edit("c1", "listener", null, MAX, ada(22), "listen")
		board.issues.file({ id: "i1", title: "One" }, ada(23), "k1")
		board.issues.edit("i1", "delegate", null, MAX, ada(24), "give")
		// paused, it keeps its channel and its work
		board.bots.set(MAX, "paused", true, ada(25))
		board.disconnectBot(MAX, ada(30))
		assert.strictEqual(stateOf(board), "Retired")
		assert.isNull(board.channels.get("c1")?.listener)
		// restoring it is not refused for the channel: it comes back, with its work, without the channel
		board.restoreBot(MAX, ada(31))
		assert.strictEqual(stateOf(board), "Ready: Paused")
		assert.strictEqual(board.issues.get("i1")?.delegate, MAX)
		assert.isNull(board.channels.get("c1")?.listener)
	})

	it("let go before bots could be retired, can be deleted, and what it held on the host is then queued", () => {
		const board = withBot()
		board.hosted.made(MAX, HOST, 20)
		// as it was then: only its access ended, nothing recorded of its agent and its vault
		board.bots.disconnect(MAX, ada(30))
		assert.strictEqual(stateOf(board), "Gone")
		assert.deepStrictEqual(board.hosted.agentsGone(5), [])
		// nobody else's to delete
		board.people.invite("bob@example.com", ada(31))
		board.people.join("bob@example.com", "Bob", person("bob@example.com", 32))
		assert.strictEqual(
			refusedAs(() => board.deleteBot(MAX, person("bob@example.com", 33))),
			"NotYours",
		)
		board.deleteBot(MAX, ada(34))
		assert.deepStrictEqual(board.hosted.agentsGone(5), [HOST.agent])
		assert.deepStrictEqual(board.hosted.vaultsGone(5), [HOST.vault])
		// deleted, it is gone for good: nothing left to delete
		assert.strictEqual(
			refusedAs(() => board.deleteBot(MAX, ada(35))),
			"NotFound",
		)
	})

	it("deleted for good, leaves its name and what was said, and nothing of it on the host", () => {
		const board = withBot()
		board.hosted.made(MAX, HOST, 20)
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello" }, ada(21))
		board.hosted.attach(CHAT, "run_1", 22)
		board.botNotes.save(MAX, "people/ada.md", "Likes tea", "", ada(23))
		const retired = (() => {
			board.disconnectBot(MAX, ada(30))
			return board.lastLine()
		})()
		assert.deepStrictEqual(board.hosted.agentsGone(5), [], "retired, the host keeps its agent")
		assert.deepStrictEqual(board.hosted.vaultsGone(5), [])
		board.deleteBot(MAX, ada(31))
		assert.deepStrictEqual(board.hosted.agentsGone(5), [HOST.agent])
		assert.deepStrictEqual(board.hosted.vaultsGone(5), [HOST.vault])
		board.hosted.agentArchived(HOST.agent)
		assert.deepStrictEqual(board.hosted.agentsGone(5), [])
		assert.strictEqual(board.hosted.nameOf(MAX), "Max")
		assert.strictEqual(board.hosted.readChat(CHAT, ada(32)).id, CHAT)
		assert.throws(() => board.hosted.ownChat(CHAT, ada(32)), "read and not changed")
		assert.deepStrictEqual(
			board.hosted.retired(ADA).map(({ id, stay, chats }) => [id, stay, chats]),
			[[MAX, "gone", 1]],
		)
		// nothing brings it back: not the line that retired it, nor Ctrl+Z
		assert.throws(() => board.undo(retired, ada(33), "u1"), "deleted for good")
		assert.strictEqual(
			refusedAs(() => board.undoLast(ada(33), 0, "u2")),
			"CannotUndo",
		)
		assert.strictEqual(stateOf(board), "Gone")
	})

	it("keeps one folder of files for each person, until it is deleted for good", () => {
		const board = withBot()
		board.hosted.made(MAX, HOST, 20)
		assert.isNull(board.hosted.folderOf(MAX, ADA))
		assert.strictEqual(board.hosted.folderMade(MAX, ADA, "memstore_1", 21), "memstore_1")
		// two conversations starting at once: the second one made is let go
		assert.strictEqual(board.hosted.folderMade(MAX, ADA, "memstore_2", 22), "memstore_1")
		assert.deepStrictEqual(board.hosted.foldersGone(5), ["memstore_2"])
		board.hosted.folderDropped("memstore_2")
		board.hosted.folderMade(MAX, "ben@example.com", "memstore_3", 23)
		assert.strictEqual(board.hosted.folderOf(MAX, "ben@example.com"), "memstore_3")
		// the host forgot one: only that one is made again
		board.hosted.folderLost("memstore_3")
		assert.isNull(board.hosted.folderOf(MAX, "ben@example.com"))
		board.disconnectBot(MAX, ada(30))
		assert.strictEqual(board.hosted.folderOf(MAX, ADA), "memstore_1", "retired, it keeps them")
		assert.deepStrictEqual(board.hosted.foldersGone(5), [])
		board.deleteBot(MAX, ada(31))
		assert.isNull(board.hosted.folderOf(MAX, ADA))
		// one being made while it was deleted goes too
		board.hosted.folderMade(MAX, ADA, "memstore_4", 32)
		assert.isNull(board.hosted.folderOf(MAX, ADA))
		assert.deepStrictEqual(board.hosted.foldersGone(5), ["memstore_1", "memstore_4"])
	})

	it("keeps the newest file of each path, and not an older one in place of one deleted", () => {
		const board = withBot()
		const kept = () => board.hosted.keptOf(MAX, ADA).map(({ path, file }) => [path, file])
		const one = (file: string, at: number, path = "budget.xlsx") => ({ path, file, size: 9, at })
		board.hosted.keptSeen(MAX, ADA, [
			one("file_2", 20),
			one("file_1", 10),
			one("file_3", 5, "a.png"),
		])
		assert.deepStrictEqual(kept(), [
			["budget.xlsx", "file_2"],
			["a.png", "file_3"],
		])
		assert.deepStrictEqual(board.hosted.keptOf(MAX, "ben@example.com"), [])
		board.hosted.keptGone("file_2", 30)
		board.hosted.keptSeen(MAX, ADA, [one("file_1", 10)])
		assert.deepStrictEqual(kept(), [["a.png", "file_3"]])
		board.hosted.keptSeen(MAX, ADA, [one("file_4", 40)])
		assert.deepStrictEqual(kept()[0], ["budget.xlsx", "file_4"])
	})

	it("deleted while the host was making it, leaves nothing there", () => {
		const board = withBot()
		board.disconnectBot(MAX, ada(10))
		board.deleteBot(MAX, ada(11))
		board.hosted.made(MAX, HOST, 20)
		assert.strictEqual(stateOf(board), "Gone")
		assert.deepStrictEqual(
			[board.hosted.agentsGone(5), board.hosted.vaultsGone(5)],
			[[HOST.agent], [HOST.vault]],
		)
	})
})
