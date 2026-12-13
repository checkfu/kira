import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { titleOf } from "../src/HostedBots.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const DOOR = "https://kira-door-x.example.workers.dev"
const NEW = { id: MAX, name: "Max", emoji: "🦊", instructions: "Keep my week tidy." } as const

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return made
}
const madeOnHost = (b: ReturnType<typeof board>) =>
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "digest-1" }, 5)

describe("bots that live in Kira", () => {
	it("is made by its person as a bot that may write and is trusted, waiting for the host", () => {
		const b = board()
		const bot = b.hosted.make(NEW, person(ADA, 2), DOOR)
		assert.deepStrictEqual(
			{ state: bot.state, owner: bot.owner, mayWrite: bot.mayWrite, model: bot.model },
			{ state: "making", owner: ADA, mayWrite: true, model: null },
		)
		const identity = b.bots.get(MAX)
		assert.deepStrictEqual(
			{ client: identity?.client, connected: identity?.connected, trusted: identity?.trusted },
			{ client: "Max", connected: true, trusted: true },
		)
		// made again with the same id: the same bot
		assert.strictEqual(b.hosted.make(NEW, person(ADA, 3), DOOR).createdAt, 2)
		assert.deepStrictEqual(
			b.hosted.work().map((work) => [work.bot.id, work.door, work.agent]),
			[[MAX, DOOR, null]],
		)
	})

	it("refuses a bot to make one, and another person to reuse its id", () => {
		const b = board()
		refused("PeopleOnly", () =>
			b.hosted.make(NEW, actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 2), DOOR),
		)
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		refused("NotYours", () => b.hosted.make(NEW, person(BOB, 3), DOOR))
		refused("BadInput", () => b.hosted.make({ ...NEW, id: "nope" }, person(ADA, 3), DOOR))
	})

	it("is ready once the host made it, and its key opens the door as it, for its person", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		const before = b.pulse()
		madeOnHost(b)
		// open pages hear the host's answer: no person changed anything, but the bot is ready
		assert.isAbove(b.pulse(), before)
		assert.strictEqual(b.hosted.get(MAX)?.state, "ready")
		assert.deepStrictEqual(b.hosted.work(), [])
		assert.deepStrictEqual(b.hosted.byKey("digest-1"), { bot: MAX, person: ADA })
		assert.strictEqual(b.hosted.byKey("other"), undefined)
		// the door's own check passes: it is signed in, as any connected bot is
		assert.isTrue(b.bots.signedIn(ADA, MAX))
	})

	it("tells the host what changed, and is not found once removed", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		const edited = b.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
		assert.isTrue(edited.behind)
		const [work] = b.hosted.work()
		assert.strictEqual(work?.asOf, 6)
		b.hosted.heard(MAX, 6)
		assert.isFalse(b.hosted.get(MAX)?.behind)
		// a look alone is not the host's to hear
		assert.isFalse(b.hosted.edit(MAX, { emoji: "🐙" }, person(ADA, 7)).behind)
		assert.strictEqual(b.bots.get(MAX)?.client, "Max")
		refused("NotYours", () => b.hosted.edit(MAX, { name: "Mine" }, person(BOB, 8)))
		b.disconnectBot(MAX, person(ADA, 9))
		assert.strictEqual(b.hosted.get(MAX), undefined)
		assert.deepStrictEqual(b.hosted.of(ADA), [])
		assert.strictEqual(b.hosted.byKey("digest-1"), undefined)
	})

	it("starts a chat that waits for the host to make its bot, then for its run", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		const chat = b.hosted.startChat(
			{ id: "chat_00000001", bot: MAX, text: "What's on my plate this week?\nThanks" },
			person(ADA, 3),
		)
		assert.strictEqual(chat.title, "What's on my plate this week?")
		refused("NotYours", () =>
			b.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(BOB, 3)),
		)
		assert.deepStrictEqual(b.hosted.unstarted(5), [])
		madeOnHost(b)
		const [waiting] = b.hosted.unstarted(5)
		assert.deepStrictEqual(
			{ id: waiting?.chat.id, first: waiting?.first, agent: waiting?.agent, vault: waiting?.vault },
			{
				id: "chat_00000001",
				first: "What's on my plate this week?\nThanks",
				agent: "agent_host_1",
				vault: "vlt_1",
			},
		)
		b.hosted.attach("chat_00000001", "sesn_1", 7)
		b.hosted.attach("chat_00000001", "sesn_2", 8)
		assert.strictEqual(b.hosted.chat("chat_00000001")?.run, "sesn_1")
		assert.deepStrictEqual(b.hosted.unstarted(5), [])
		b.hosted.stood("chat_00000001", "idle", 9)
		assert.strictEqual(b.hosted.chats(MAX, ADA)[0]?.standing, "idle")
		refused("NotFound", () => b.hosted.ownChat("chat_00000001", person(BOB, 10)))
	})

	it("keeps a chat among its bot's, never among the coding sessions", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Plan my week" }, person(ADA, 3))
		assert.deepStrictEqual(
			b.hosted.chats(MAX, ADA).map((each) => each.id),
			["chat_00000001"],
		)
		assert.deepStrictEqual(b.code.list(null, {}, { take: 10 }).entries, [])
		assert.isUndefined(b.code.get("chat_00000001"))
		assert.deepStrictEqual(b.code.unstarted(5), [])
	})

	it("keeps a refused chat until its person asks again", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		b.hosted.startChat({ id: "chat_00000003", bot: MAX, text: "Hi" }, person(ADA, 3))
		b.hosted.failChat("chat_00000003", "The host answered 500", 4)
		assert.deepStrictEqual(b.hosted.unstarted(5), [])
		b.hosted.retryChat("chat_00000003", person(ADA, 5))
		assert.strictEqual(b.hosted.unstarted(5).length, 1)
	})

	it("titles a chat by its first line, cut at a word", () => {
		assert.strictEqual(titleOf("  Hello there  \nmore"), "Hello there")
		const long = `${"word ".repeat(30)}end`
		assert.isTrue(titleOf(long).endsWith("…"))
		assert.isAtMost(titleOf(long).length, 81)
	})
})
