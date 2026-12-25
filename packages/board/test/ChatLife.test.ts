import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { chatLifeOf } from "../src/HostedBots.ts"
import type { ChatLife } from "../src/HostedBots.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { copiesOf } from "./sqlite.ts"

// A chat with a bot, as a table: every state against every move the board offers on a chat, and
// where it lands or how it is refused. Each cell is what the board does, not what a test thinks
// it should. A new state, or a new method on the board's bots, does not compile until it is
// placed here.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const ada = (at: number) => person(ADA, at)

type State = ChatLife["_tag"]

/** A chat brought to each state by the board's own moves. */
const REACH = {
	Starting: () => undefined,
	NotStarted: ({ hosted }) => hosted.failChat(CHAT, "The host said no", 20),
	Working: ({ hosted }) => hosted.attach(CHAT, "run_1", 20),
	Waiting: ({ hosted }) => {
		hosted.attach(CHAT, "run_1", 20)
		hosted.stood(CHAT, "waiting", 21)
	},
	Resting: ({ hosted }) => {
		hosted.attach(CHAT, "run_1", 20)
		hosted.stood(CHAT, "idle", 21)
	},
} satisfies { readonly [Each in State]: (board: Board) => void }

/** The moves that may change a chat's life, each made once on a chat in some state. */
const MOVES = {
	attach: ({ hosted }) => hosted.attach(CHAT, "run_2", 30),
	failChat: ({ hosted }) => hosted.failChat(CHAT, "No again", 30),
	retryChat: ({ hosted }) => hosted.retryChat(CHAT, ada(30)),
	"tryWaiting: the agent service was away, and is back": ({ hosted }) => {
		hosted.failChat(CHAT, "It is away", 30, true)
		hosted.tryWaiting("all", 31)
	},
	// named for the chat's own person, the bot's: they have no key to fail, so it is never theirs
	keyFailed: ({ hosted }) => hosted.keyFailed(MAX, ADA, "No key", 30),
	"stood working": ({ hosted }) => hosted.stood(CHAT, "working", 30),
	"stood waiting": ({ hosted }) => hosted.stood(CHAT, "waiting", 30),
	"stood idle": ({ hosted }) => hosted.stood(CHAT, "idle", 30),
	touched: ({ hosted }) => hosted.touched(CHAT, 30),
	"startChat again": ({ hosted }) =>
		void hosted.startChat({ id: CHAT, bot: MAX, text: "Something else" }, ada(30)),
} satisfies { readonly [name: string]: (board: Board) => void }
type Move = keyof typeof MOVES

/**
 * Every method the board's bots have moves a chat's life and is in the table, or is here for not
 * doing so. A new method fails to compile at `EVERY_METHOD` until it is put in one of the two.
 */
const MOVED_BY = [
	"attach",
	"failChat",
	"retryChat",
	"tryWaiting",
	"keyFailed",
	"stood",
	"touched",
	"startChat",
] as const
const NOT_MOVES = {
	get: "a read of a bot",
	life: "a read: where a bot is",
	nameOf: "a read: a bot's name, whatever became of it",
	retired: "a read: the bots no longer here that a person can still read",
	retiredAt: "a read: when its person retired it",
	atWorkNow: "a read: the turns retiring a bot stops",
	letGo: "its bot is deleted for good: its chats stay where they stood, to read",
	agentsGone: "a read: host agents of bots deleted for good",
	agentArchived: "a chore done on the host",
	readChat: "a read of the caller's chat, whatever became of its bot",
	make: "makes a bot, not a chat",
	edit: "changes a bot",
	own: "a check that a bot is the caller's",
	of: "a read: a person's bots",
	templates: "a read: the bots teammates offer to copy",
	work: "a read: the bots the host is behind on",
	made: "the bot was made on the host: nothing of a chat",
	heard: "the host has the bot's latest: nothing of a chat",
	failed: "the bot could not be made on the host: nothing of a chat",
	retry: "its person tries making the bot again: nothing of a chat",
	hostLost: "the bot's host forgot it, and it is made again: nothing of a chat, which waits for it",
	unread: "its person marked it to come back to: their own state, not where the chat stands",
	seen: "its person read it up to an answer: their own state, not where the chat stands",
	mute: "a person hears less of a bot: their own choice, nothing of a chat",
	muted: "a read: the bots a person muted",
	voices: "a read: the voices a person chose",
	setVoice: "a person's own choice of a voice",
	dropChoicesOf: "the mutes of a bot or person that is gone: nothing of a chat",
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
	holdFile: "keeps a file for a chat that hasn't begun: no chat is there to move",
	sharedWith: "a read: the bots teammates share",
	keysWanted: "a read: teammates' keys the server has to make",
	keyMade: "a teammate's door key was made: their key's own life, not the bot's or a chat's",
	chatKey: "a read: whether a teammate's chat has its key",
	wantBareKey: "asks for the key of chats somebody else woke: the key's own life, not a chat's",
	isBare: "a read: whether a bot is at work without what is its person's alone",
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
	setSelf: "a bot changes its own name, look, model or effort: nothing of a chat",
	mayTell: "a read: a bot, for whoever may change what it is told",
	nameToTell: "a read: its bot's name, when a conversation has not heard it",
	nameTold: "what a conversation was told of its bot's name: how it stands is not changed",
	editFor: "a bot changes another of its person's: nothing of a chat",
	makeFor: "a bot makes another for its person: nothing of a chat",
	setInstructions: "a bot writes its own instructions: nothing of a chat",
	chatOnSession: "a read: the chat a host session is, and whose",
	sessionsOf: "a read: the sessions a change to a bot's agent has still to reach",
	instructionsToTell:
		"a read: what a bot's person changed of its instructions since a conversation heard them",
	instructionsTold:
		"what a conversation was told of its bot's instructions: where the chat stands is not changed",
	toolsHeld:
		"what its connected apps' tools are, as its agent was told them: where the chat stands is not changed",
	appsHeld: "a read: which servers those tools are on",
	toolsToTell: "a read: its connected apps' tools, when a conversation has not heard them",
	toolsTold:
		"what a conversation was told of its bot's tools: where the chat stands is not changed",
	nudge: "what the bot's agent should hold moved: nothing of a chat",
	holdsSecrets: "whether the bot's vault holds a secret of its own: nothing of a chat",
	openChat:
		"makes a chat for startChat and for an app that asks a bot: there is none before it to move",
	feedAfter: "a read: which events of its run are its own",
	asideEnds: "a read: when the next side question is put away",
	endAsides: "puts side questions away, as their person could: how each stands is not changed",
	firstOf: "a read: the bot of a person who ever had one",
	reaches: "a read: whether a person may use a bot",
	doorSeen: "a read: the door address any request through the door last said",
	onMachine: "a read: whether a conversation is on its person's machine",
	spoke: "its person's own words went to a conversation: where the chat stands is not changed",
	wordGoes: "words are on their way to a run: where the chat stands is not changed",
	seenDoor: "the workspace's door address, kept in its settings: nothing of a bot or a chat",
	open: "the person has a chat open: where they last were, nothing of a bot or a chat",
	wantBareKey: "a key is asked for, for chats somebody else woke: the key's own life, not a chat's",
	isBare: "a read: whether a caller has its bot without what is its person's alone",
	waitsOnHost: "a read: when what waits for the agent service was last tried",
	tryWaiting:
		"a chat that waits for the agent service is tried again, as by its person: BotTending.test.ts",
} as const
type Unplaced = Exclude<keyof Board["hosted"], (typeof MOVED_BY)[number] | keyof typeof NOT_MOVES>
const EVERY_METHOD: [Unplaced] extends [never] ? true : Unplaced = true

const isState = (name: string): name is State => name in REACH
const isMove = (name: string): name is Move => name in MOVES
const STATES = Object.keys(REACH).filter(isState)
const MOVE_NAMES = Object.keys(MOVES).filter(isMove)

/** A new workspace's database: copied, as each move from each state needs one. */
const fresh = copiesOf(makeBoard)

/** A chat's state; and, said beside it, a run or a standing its state does not account for. */
const stateOf = (board: Board): string => {
	const chat = board.hosted.chat(CHAT)
	if (chat === undefined) {
		return "gone"
	}
	const life = chatLifeOf(chat)
	if ("run" in life) {
		return life._tag
	}
	return `${life._tag}${chat.run === null ? "" : ", holding a run"}${chat.standing === null ? "" : ", holding a standing"}`
}

/** What a move did: the state the chat is in after, or the refusal's tag. */
const after = (state: State, move: Move): string => {
	const board = makeBoard(fresh())
	board.people.join(ADA, "Ada", ada(1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Fix the login bug" }, ada(10))
	REACH[state](board)
	assert.strictEqual(stateOf(board), state, `reaching ${state}`)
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
 * Where each move takes a chat from each state: the state after, or the refusal.
 *
 * No move on a chat refuses, and that is meant: attach, failChat and retryChat are made by the
 * server's tending, which may repeat itself, so one that no longer applies does nothing.
 *
 * - A run is attached once, to a chat that waits for one or whose start failed: it is then at
 *   work, and an older failure is gone. Attached again, nothing changes.
 * - A chat whose start failed is tried again by its person, and waits for a run as a new one.
 * - One that failed only because the agent service was away waits for a run again once it is back.
 * - Only a chat with its run stands some way: on one without, nothing is written.
 * - No move leaves a chat with both a run and a failure. A row that held both from before
 *   reads as not started (`chatLifeOf`), until its person tries again.
 */
const TABLE = {
	Starting: {
		attach: "Working",
		failChat: "NotStarted",
		retryChat: "Starting",
		"tryWaiting: the agent service was away, and is back": "Starting",
		keyFailed: "Starting",
		"stood working": "Starting",
		"stood waiting": "Starting",
		"stood idle": "Starting",
		touched: "Starting",
		"startChat again": "Starting",
	},
	NotStarted: {
		attach: "Working",
		failChat: "NotStarted",
		retryChat: "Starting",
		"tryWaiting: the agent service was away, and is back": "Starting",
		keyFailed: "NotStarted",
		"stood working": "NotStarted",
		"stood waiting": "NotStarted",
		"stood idle": "NotStarted",
		touched: "NotStarted",
		"startChat again": "NotStarted",
	},
	Working: {
		attach: "Working",
		failChat: "Working",
		retryChat: "Working",
		"tryWaiting: the agent service was away, and is back": "Working",
		keyFailed: "Working",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Resting",
		touched: "Working",
		"startChat again": "Working",
	},
	Waiting: {
		attach: "Waiting",
		failChat: "Waiting",
		retryChat: "Waiting",
		"tryWaiting: the agent service was away, and is back": "Waiting",
		keyFailed: "Waiting",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Resting",
		touched: "Waiting",
		"startChat again": "Waiting",
	},
	Resting: {
		attach: "Resting",
		failChat: "Resting",
		retryChat: "Resting",
		"tryWaiting: the agent service was away, and is back": "Resting",
		keyFailed: "Resting",
		"stood working": "Working",
		"stood waiting": "Waiting",
		"stood idle": "Resting",
		touched: "Resting",
		"startChat again": "Resting",
	},
} satisfies { readonly [S in State]: { readonly [M in Move]: State | `refused: ${string}` } }

describe("a chat's life", () => {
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
