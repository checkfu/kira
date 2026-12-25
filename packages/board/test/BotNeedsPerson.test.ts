import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { chatLifeOf } from "../src/HostedBots.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot that asked for a secret, offered an app or holds a command for a yes has ended its turn and
// can't go on: the chat it asked in waits on its person, that chat alone, until there is an answer.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const SAM = `agent_${"b".repeat(32)}`
const TALK = "chat_0000talk"
const OTHER = "chat_000other"
const BOBS = "chat_0000bobs"
const GROUP = "group_00000001"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	const { hosted } = board
	hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	hosted.startChat({ id: TALK, bot: MAX, text: "Hello", main: true }, person(ADA, 4))
	hosted.attach(TALK, "run_talk", 5)
	hosted.stood(TALK, "idle", 6)
	hosted.startChat({ id: OTHER, bot: MAX, text: "Look at the pulls" }, person(ADA, 7))
	hosted.attach(OTHER, "run_other", 8)
	const bot = (at: number) => actorOf(ADA, MAX, "mcp", at)
	const lives = () =>
		Object.fromEntries(hosted.chatsOf(ADA).map((chat) => [chat.id, chatLifeOf(chat)._tag]))
	const needs = (id: string) => hosted.chat(id)?.needs ?? null
	const askSecret = (id: string, at: number) =>
		board.secretAsks.ask(
			{
				id,
				secret: {
					name: "GITHUB_KEY",
					site: "https://api.github.com",
					header: "Authorization",
					before: "Bearer ",
				},
				why: "To read your pull requests",
			},
			MAX,
			bot(at),
		)
	const offer = (id: string, at: number) =>
		board.connectionOffers.offer(
			{ id, app: "notes", name: "Notes App", address: "notes.example", why: "To read your notes" },
			bot(at),
		)
	const hold = (id: string, at: number) =>
		board.approvals.ask(
			{
				id,
				bot: MAX,
				for: ADA,
				day: "2026-12-24",
				why: "It asks first",
				held: { command: "IssueArchive", input: "{}", key: id },
				shown: "Archive an issue",
			},
			at,
		)
	return { board, hosted, lives, needs, askSecret, offer, hold }
}

describe("a bot that can't go on until its person acts", () => {
	it("waits in the chat it asked for a secret in, once its turn is over, until it is given or refused", () => {
		const { board, hosted, lives, needs, askSecret } = setUp()
		askSecret("ask_one1", 9)
		// at work still: that is said while it is so
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Working" })
		hosted.stood(OTHER, "idle", 10)
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Waiting" })
		assert.strictEqual(needs(OTHER), "answer")
		// what the host was last seen to say is kept as it was: nothing takes this for a question it holds
		assert.strictEqual(hosted.chat(OTHER)?.standing, "idle")
		board.secretAsks.declined("ask_one1", person(ADA, 11))
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Resting" })
		hosted.stood(TALK, "working", 12)
		askSecret("ask_two2", 13)
		hosted.stood(TALK, "idle", 14)
		assert.deepStrictEqual(lives(), { [TALK]: "Waiting", [OTHER]: "Resting" })
		board.secretAsks.saved("ask_two2", person(ADA, 15))
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Resting" })
	})

	it("waits for an answer to an app it offered", () => {
		const { board, hosted, lives, needs, offer } = setUp()
		offer("offer_one1", 9)
		hosted.stood(OTHER, "idle", 10)
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Waiting" })
		assert.strictEqual(needs(OTHER), "answer")
		board.connectionOffers.declined("offer_one1", person(ADA, 11))
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Resting" })
	})

	it("waits for a yes to a command kira holds, and says that apart: the inbox has a row for it already", () => {
		const { board, hosted, lives, needs, hold, askSecret } = setUp()
		hold("approval_one1", 9)
		hosted.stood(OTHER, "idle", 10)
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Waiting" })
		assert.strictEqual(needs(OTHER), "yes")
		// an answer only the chat takes is said before it
		askSecret("ask_one1", 11)
		assert.strictEqual(needs(OTHER), "answer")
		board.secretAsks.declined("ask_one1", person(ADA, 12))
		board.approvals.settle("approval_one1", "denied", ADA, 13, null)
		assert.deepStrictEqual(lives(), { [TALK]: "Resting", [OTHER]: "Resting" })
	})

	it("waits in its conversation where the chat it asked in was put away", () => {
		const { board, hosted, lives, needs, askSecret } = setUp()
		askSecret("ask_one1", 9)
		hosted.stood(OTHER, "idle", 10)
		board.editChat(OTHER, "archived", false, true, person(ADA, 11), "away")
		assert.deepStrictEqual(lives(), { [TALK]: "Waiting" })
		assert.isNull(needs(OTHER))
	})

	it("is its own person's alone: a teammate it is shared with is not waited on, and sees none of it", () => {
		const { board, hosted, askSecret } = setUp()
		hosted.edit(MAX, { shared: true }, person(ADA, 9))
		hosted.startChat({ id: BOBS, bot: MAX, text: "Hello from Bob" }, person(BOB, 10))
		hosted.attach(BOBS, "run_bobs", 11)
		hosted.stood(BOBS, "idle", 12)
		askSecret("ask_one1", 13)
		hosted.stood(OTHER, "idle", 14)
		assert.deepStrictEqual(
			hosted.chatsOf(BOB).map((chat) => [chat.id, chat.needs ?? null]),
			[[BOBS, null]],
		)
		// gone with its bot: nobody is there to hear the answer
		board.disconnectBot(MAX, person(ADA, 15))
		assert.isNull(hosted.chat(OTHER)?.needs ?? null)
	})

	it("is said of the bot in a conversation of several", () => {
		const { board, hosted, askSecret } = setUp()
		hosted.stood(OTHER, "idle", 9)
		hosted.make({ id: SAM, name: "Sam", emoji: "🐢", instructions: "" }, person(ADA, 9), null)
		hosted.made(SAM, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, 9)
		board.botGroups.create(
			{ id: GROUP, title: "Planning", bots: [MAX, SAM] },
			person(ADA, 10),
			"g1",
		)
		board.botGroups.say(GROUP, "Read my pulls", person(ADA, 11))
		const lane = board.botGroups.get(GROUP)?.members[0]?.chat ?? ""
		hosted.attach(lane, "run_lane", 12)
		askSecret("ask_one1", 13)
		hosted.stood(lane, "idle", 14)
		const member = () => board.botGroups.list(person(ADA, 15))[0]?.members[0]
		assert.deepStrictEqual([member()?.standing, member()?.needs], ["waiting", "answer"])
		board.secretAsks.declined("ask_one1", person(ADA, 16))
		assert.deepStrictEqual([member()?.standing, member()?.needs], ["idle", null])
	})

	it("moves the pulse when it asks and when it is answered, so open screens read it again", () => {
		const { board, askSecret, offer } = setUp()
		const moved = (work: () => unknown) => {
			const before = board.pulse()
			work()
			return board.pulse() > before
		}
		assert.isTrue(moved(() => askSecret("ask_one1", 9)))
		assert.isTrue(moved(() => board.secretAsks.declined("ask_one1", person(ADA, 10))))
		assert.isTrue(moved(() => offer("offer_one1", 11)))
		assert.isTrue(moved(() => board.connectionOffers.declined("offer_one1", person(ADA, 12))))
	})
})
