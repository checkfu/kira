import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import {
	CHATS_LISTED,
	CHATS_OF_BOT_LISTED,
	chatLifeOf,
	chatLifeSeen,
	chatWord,
	HELD_FILES_MOST,
	titleOf,
} from "../src/HostedBots.ts"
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

describe("bots that live in kira", () => {
	// SEEN: a run went on calling the address its bot was made with after the door had moved
	it("a run reaches the door where it was last seen, not where it was when the bot was made", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		assert.strictEqual(b.hosted.doorOf(NEW.id), DOOR)
		b.hosted.seenDoor("https://moved.example")
		assert.strictEqual(b.hosted.doorOf(NEW.id), "https://moved.example")
	})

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

	// KIR-672: a bot may be made to only read: it keeps the rest of what a bot is made with
	it("is made to only read and post messages when its person says so", () => {
		const b = board()
		const bot = b.hosted.make({ ...NEW, mayWrite: false }, person(ADA, 2), DOOR)
		assert.isFalse(bot.mayWrite)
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

	it("tells the host when its person is renamed, since the bot is told who it acts for", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		b.hosted.heard(MAX, 3)
		assert.isFalse(b.hosted.get(MAX)?.behind)
		b.people.rename(ADA, "Ada Lovelace", person(ADA, 5))
		assert.isTrue(b.hosted.get(MAX)?.behind)
		// what the host is to hear is the person's name as it is now
		assert.strictEqual(b.people.get(ADA)?.name, "Ada Lovelace")
		b.hosted.heard(MAX, 5)
		assert.isFalse(b.hosted.get(MAX)?.behind)
		// someone else's bot is not told of it
		const other = b.people.rename(BOB, "Bob B", person(BOB, 6))
		assert.strictEqual(other.name, "Bob B")
		assert.isFalse(b.hosted.get(MAX)?.behind)
	})

	it("tells the host a change made while it was being told of the one before", () => {
		const other = `agent_${"f".repeat(32)}`
		const changes = {
			"the bot itself": (b: ReturnType<typeof board>) =>
				void b.hosted.setInstructions(MAX, "Be brief.", actorOf(ADA, MAX, "mcp", 7), "k"),
			"another of its person's bots": (b: ReturnType<typeof board>) =>
				void b.hosted.editFor(MAX, { name: "Scout" }, actorOf(ADA, other, "mcp", 7), "k"),
			"its person, that it isn't trusted": (b: ReturnType<typeof board>) =>
				void b.bots.set(MAX, "trusted", false, person(ADA, 7)),
			"its person's new name": (b: ReturnType<typeof board>) =>
				void b.people.rename(ADA, "Ada Lovelace", person(ADA, 7)),
		}
		for (const [who, change] of Object.entries(changes)) {
			const b = board()
			b.hosted.make(NEW, person(ADA, 2), DOOR)
			madeOnHost(b)
			b.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
			const [work] = b.hosted.work()
			change(b)
			b.hosted.heard(MAX, work?.asOf ?? 0)
			assert.isTrue(b.hosted.get(MAX)?.behind, who)
		}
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

	it("keeps what a chat has used as its host's running total: it only grows", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 3))
		const tokens = () => b.hosted.chats(MAX, ADA)[0]?.tokens
		assert.strictEqual(tokens(), 0)
		b.hosted.used("chat_00000001", 11_620)
		assert.strictEqual(tokens(), 11_620)
		// a count that is less (an answer that came late), nothing, or not a count changes nothing
		b.hosted.used("chat_00000001", 9000)
		b.hosted.used("chat_00000001", 0)
		b.hosted.used("chat_00000001", Number.NaN)
		assert.strictEqual(tokens(), 11_620)
		b.hosted.used("chat_00000001", 67_200)
		assert.strictEqual(tokens(), 67_200)
		// of a chat there is none of: nothing
		b.hosted.used("chat_00000009", 5)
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

	it("starts a chat with the files its person sent ahead of it, and no one else's", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		const chat = "chat_00000009"
		b.hosted.holdFile({ chat, file: "file_1", path: "a/report.pdf" }, person(ADA, 3))
		b.hosted.holdFile({ chat, file: "file_2", path: "b/data.csv" }, person(ADA, 4))
		// sent twice it is kept once; someone else's is not the chat's
		b.hosted.holdFile({ chat, file: "file_2", path: "b/data.csv" }, person(ADA, 5))
		b.hosted.holdFile({ chat, file: "file_x", path: "x/theirs.txt" }, person(BOB, 5))
		b.hosted.startChat({ id: chat, bot: MAX, text: "Read these." }, person(ADA, 6))
		assert.deepStrictEqual(b.hosted.unstarted(5)[0]?.files, [
			{ file: "file_1", path: "a/report.pdf" },
			{ file: "file_2", path: "b/data.csv" },
		])
		// a chat that has begun takes files itself; a bot keeps none; eight at most
		refused("BadInput", () =>
			b.hosted.holdFile({ chat, file: "file_3", path: "c/late.txt" }, person(ADA, 7)),
		)
		refused("PeopleOnly", () =>
			b.hosted.holdFile(
				{ chat: "chat_00000010", file: "file_1", path: "a/a.txt" },
				actorOf(ADA, MAX, "mcp", 7),
			),
		)
		for (let n = 0; n < HELD_FILES_MOST; n += 1) {
			b.hosted.holdFile(
				{ chat: "chat_00000011", file: `file_${n}`, path: `${n}/a.txt` },
				person(ADA, 8),
			)
		}
		refused("BadInput", () =>
			b.hosted.holdFile(
				{ chat: "chat_00000011", file: "file_more", path: "m/a.txt" },
				person(ADA, 9),
			),
		)
	})

	it("is offered to teammates as a template only when its person says so, and never to themselves", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		assert.deepStrictEqual(b.hosted.templates(BOB), [])
		refused("NotYours", () => b.hosted.edit(MAX, { offered: true }, person(BOB, 3)))
		assert.isTrue(b.hosted.edit(MAX, { offered: true }, person(ADA, 3)).offered)
		assert.deepStrictEqual(b.hosted.templates(BOB), [
			{
				id: MAX,
				name: "Max",
				emoji: "🦊",
				instructions: "Keep my week tidy.",
				model: null,
				by: ADA,
			},
		])
		assert.deepStrictEqual(b.hosted.templates(ADA), [])
		// offering it is not a change the host needs to hear
		assert.isFalse(b.hosted.get(MAX)?.behind ?? true)
		b.hosted.edit(MAX, { offered: false }, person(ADA, 4))
		assert.deepStrictEqual(b.hosted.templates(BOB), [])
	})

	it("is copied with its tasks and watches in one change, naming what did not come with it", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		b.hosted.edit(MAX, { offered: true }, person(ADA, 3))
		b.tasks.add(
			{
				id: `task_${"1".repeat(12)}`,
				bot: MAX,
				prompt: "Sort what came in.",
				cron: "0 9 * * 1-5",
				timezone: "UTC",
			},
			person(ADA, 4),
		)
		b.tasks.add(
			{
				id: `task_${"2".repeat(12)}`,
				bot: MAX,
				prompt: "Once.",
				cron: "0 9 * * *",
				timezone: "UTC",
				once: 100_000,
			},
			person(ADA, 4),
		)
		b.watches.add(
			{ id: `watch_${"1".repeat(12)}`, bot: MAX, prompt: "Look.", phrase: "outage" },
			person(ADA, 4),
		)
		b.watches.add(
			{ id: `watch_${"2".repeat(12)}`, bot: MAX, prompt: "Read.", kind: "hook" },
			person(ADA, 4),
		)
		const COPY = `agent_${"b".repeat(32)}`
		const copied = b.copyBot(MAX, COPY, "Europe/London", person(BOB, 5), DOOR)
		assert.deepStrictEqual([copied.bot.id, copied.bot.name, copied.bot.owner], [COPY, "Max", BOB])
		// what did not come with it is said, each
		assert.deepStrictEqual(copied.left, [
			"A task set for one time, which has passed",
			"A watch that starts on a webhook: its address is its owner's",
			"Its memory, its chats, and its connections with their keys: connect them again",
		])
		// its task comes over as an automation of the copy's, in the copier's zone (KIR-771)
		assert.deepStrictEqual(b.tasks.of(COPY, BOB), [])
		assert.deepStrictEqual(
			b.automations
				.ofBot(COPY, 5)
				.map((each) => [
					each.prompt,
					each.trigger?.kind === "schedule" ? each.trigger.timezone : null,
				]),
			[["Sort what came in.", "Europe/London"]],
		)
		assert.deepStrictEqual(
			b.watches.of(COPY, BOB).map((each) => [each.prompt, each.phrase, each.kind]),
			[["Look.", "outage", "phrase"]],
		)
		// the owner's own bot is untouched
		assert.strictEqual(b.tasks.of(MAX, ADA).length, 2)
	})

	it("leaves nothing when a part of the copy cannot be made: no bot with some of its tasks", () => {
		const sql = memory()
		const b = makeBoard(sql)
		b.people.join(ADA, "Ada", person(ADA, 1))
		b.people.invite(BOB, person(ADA, 1))
		b.people.join(BOB, "Bob", person(BOB, 1))
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		b.hosted.edit(MAX, { offered: true }, person(ADA, 3))
		b.tasks.add(
			{
				id: `task_${"1".repeat(12)}`,
				bot: MAX,
				prompt: "Sort.",
				cron: "0 9 * * 1-5",
				timezone: "UTC",
			},
			person(ADA, 4),
		)
		// a watch the board would refuse now, as one from before a rule might be found
		sql.run(
			`INSERT INTO bot_watches (id, bot, person, prompt, phrase, seen_at, created_at, updated_at)
			VALUES ('watch_aaaaaaaaaaaa', ?, ?, 'Look.', 'a', 1, 1, 1)`,
			MAX,
			ADA,
		)
		const COPY = `agent_${"b".repeat(32)}`
		refused("BadInput", () => b.copyBot(MAX, COPY, "UTC", person(BOB, 5), DOOR))
		assert.isUndefined(b.hosted.get(COPY))
		assert.isUndefined(b.bots.get(COPY))
		assert.deepStrictEqual(b.tasks.of(COPY, BOB), [])
		// not a template, not copied: a bot that is not offered, or one's own
		b.hosted.edit(MAX, { offered: false }, person(ADA, 6))
		refused("NotFound", () => b.copyBot(MAX, COPY, "UTC", person(BOB, 7), DOOR))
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
		// all a person's chats, across their bots, newest first: theirs alone, and gone with a bot
		const OWL = `agent_${"c".repeat(32)}`
		b.hosted.make({ id: OWL, name: "Owl", emoji: "🦉", instructions: "" }, person(ADA, 4), DOOR)
		b.hosted.startChat({ id: "chat_00000002", bot: OWL, text: "Sort the inbox" }, person(ADA, 5))
		assert.deepStrictEqual(
			b.hosted.chatsOf(ADA).map((each) => [each.id, each.bot]),
			[
				["chat_00000002", OWL],
				["chat_00000001", MAX],
			],
		)
		assert.deepStrictEqual(b.hosted.chatsOf(BOB), [])
		b.bots.disconnect(OWL, person(ADA, 6))
		assert.deepStrictEqual(
			b.hosted.chatsOf(ADA).map((each) => each.id),
			["chat_00000001"],
		)
		assert.isUndefined(b.code.get("chat_00000001"))
		assert.deepStrictEqual(b.code.unstarted(5), [])
	})

	it("lists a chat that waits for its person however many newer ones there are", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		const started = (id: string, at: number) => {
			b.hosted.startChat({ id, bot: MAX, text: "Plan my week" }, person(ADA, at))
			b.hosted.attach(id, `run_${id}`, at)
		}
		started("chat_waiting1", 10)
		b.hosted.stood("chat_waiting1", "waiting", 11)
		started("chat_resting1", 12)
		for (let n = 0; n < CHATS_LISTED; n++) {
			started(`chat_${String(n).padStart(8, "0")}`, 20 + n)
		}
		for (const [listed, most] of [
			[b.hosted.chats(MAX, ADA), CHATS_OF_BOT_LISTED],
			[b.hosted.chatsOf(ADA), CHATS_LISTED],
		] as const) {
			assert.strictEqual(listed.length, most + 1)
			assert.strictEqual(listed.at(-1)?.id, "chat_waiting1")
		}
	})

	it("is renamed and put away by its person alone, and put away it leaves their lists", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		b.hosted.edit(MAX, { shared: true }, person(ADA, 2))
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Plan my week" }, person(ADA, 3))
		b.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Sort the inbox" }, person(ADA, 4))
		b.hosted.startChat({ id: "chat_00000003", bot: MAX, text: "Hello" }, person(BOB, 4))
		const listed = () => b.hosted.chats(MAX, ADA).map((each) => [each.id, each.title])
		// someone else, even one who chats with the same bot, is told there is no such chat
		refused("NotFound", () =>
			b.editChat("chat_00000001", "title", "Plan my week", "Mine", person(BOB, 5), "e1"),
		)
		// nor may a bot rename it for its person
		refused("PeopleOnly", () =>
			b.editChat(
				"chat_00000001",
				"title",
				"Plan my week",
				"Mine",
				actorOf(ADA, MAX, "mcp", 5),
				"e2",
			),
		)
		// a title must be words, and what was seen must still be so
		refused("BadInput", () =>
			b.editChat("chat_00000001", "title", "Plan my week", "  ", person(ADA, 5), "e3"),
		)
		refused("Changed", () =>
			b.editChat("chat_00000001", "title", "Plan my day", "Week", person(ADA, 5), "e4"),
		)
		const renamed = b.editChat(
			"chat_00000001",
			"title",
			"Plan my week",
			"The week ahead",
			person(ADA, 6),
			"e5",
		)
		assert.strictEqual(renamed.title, "The week ahead")
		// sent again with the same key it is the same rename, not a clash with itself
		assert.strictEqual(
			b.editChat("chat_00000001", "title", "Plan my week", "The week ahead", person(ADA, 7), "e5")
				.title,
			"The week ahead",
		)
		assert.deepStrictEqual(listed(), [
			["chat_00000001", "The week ahead"],
			["chat_00000002", "Sort the inbox"],
		])
		const archived = b.editChat("chat_00000002", "archived", false, true, person(ADA, 8), "e6")
		assert.isTrue(archived.archived)
		assert.deepStrictEqual(listed(), [["chat_00000001", "The week ahead"]])
		assert.deepStrictEqual(
			b.hosted.chatsOf(ADA).map((each) => each.id),
			["chat_00000001"],
		)
		// its page still reads it, and it can be put back
		assert.isTrue(b.hosted.ownChat("chat_00000002", person(ADA, 9)).archived)
		b.editChat("chat_00000002", "archived", true, false, person(ADA, 10), "e7")
		assert.deepStrictEqual(
			b.hosted.chatsOf(ADA).map((each) => each.id),
			["chat_00000002", "chat_00000001"],
		)
		// a teammate's own chats are theirs: untouched
		assert.deepStrictEqual(
			b.hosted.chatsOf(BOB).map((each) => each.id),
			["chat_00000003"],
		)
	})

	it("lists the chats left at work that nothing else looks after, oldest first", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		madeOnHost(b)
		b.hosted.startChat({ id: "chat_00000005", bot: MAX, text: "Hi" }, person(ADA, 10))
		// no run yet: nothing on the host to ask after
		assert.deepStrictEqual(b.hosted.atWork(100), [])
		b.hosted.attach("chat_00000005", "sess_5", 20)
		assert.deepStrictEqual(b.hosted.atWork(100), [
			{
				chat: "chat_00000005",
				run: "sess_5",
				movedAt: 20,
				bot: MAX,
				person: ADA,
				paused: false,
				over: false,
				putAway: false,
			},
		])
		// one that moved since then is someone's open page at work: left to it
		assert.deepStrictEqual(b.hosted.atWork(19), [])
		// at rest, it is no longer listed
		b.hosted.stood("chat_00000005", "idle", 30)
		assert.deepStrictEqual(b.hosted.atWork(100), [])
	})

	it("says which agent and vault on the host a bot runs as, once the host made it", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		assert.isNull(b.hosted.onHost(MAX))
		madeOnHost(b)
		assert.deepStrictEqual(b.hosted.onHost(MAX), { agent: "agent_host_1", vault: "vlt_1" })
		assert.isNull(b.hosted.onHost(`agent_${"e".repeat(32)}`))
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

	it("keeps every change of a setting that is saved more than once in one moment", () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		const now = person(ADA, 6)
		for (const name of ["Maxine", "Max", "Maxine"]) {
			b.hosted.edit(MAX, { name }, now)
		}
		for (const limit of [1_000_000, 2_000_000]) {
			b.hosted.edit(MAX, { limit }, now)
		}
		assert.strictEqual(b.hosted.get(MAX)?.name, "Maxine")
		const fields = b.history("hosted_bot", MAX).map(({ field }) => field)
		assert.lengthOf(
			fields.filter((field) => field === "name"),
			3,
		)
		assert.lengthOf(
			fields.filter((field) => field === "spend_limit"),
			2,
		)
	})
})

/** A chat with its run, in one of the states a run can be in. */
const of = (tag: "Working" | "Waiting" | "Resting") => ({ _tag: tag, run: "r1" }) as const

describe("a chat's life", () => {
	/** What a chat's three columns hold, the state they are, and its word. */
	const STATES = [
		[{ run: null, failure: null, standing: null }, { _tag: "Starting" }, "starting"],
		[
			{ run: null, failure: "The host said no." },
			{ _tag: "NotStarted", why: "The host said no." },
			"didn't start",
		],
		[{ run: "r1", failure: null, standing: null }, { _tag: "Resting", run: "r1" }, "ready for you"],
		[
			{ run: "r1", failure: null, standing: "idle" },
			{ _tag: "Resting", run: "r1" },
			"ready for you",
		],
		[{ run: "r1", failure: null, standing: "working" }, { _tag: "Working", run: "r1" }, "working"],
		[
			{ run: "r1", failure: null, standing: "waiting" },
			{ _tag: "Waiting", run: "r1" },
			"waiting for you",
		],
		// its turn is over, and it asked for what only its person can give
		[
			{ run: "r1", failure: null, standing: "idle", needs: "answer" },
			{ _tag: "Waiting", run: "r1" },
			"waiting for you",
		],
		[
			{ run: "r1", failure: null, standing: "working", needs: "yes" },
			{ _tag: "Working", run: "r1" },
			"working",
		],
	] as const

	it("is one state at a time, read off its columns in one place, each with its word", () => {
		for (const [columns, life, word] of STATES) {
			const read = chatLifeOf({ standing: null, ...columns })
			assert.deepStrictEqual(read, life)
			assert.strictEqual(chatWord(read), word)
		}
	})

	it("a failed start is said even when a run is named: it did not start", () => {
		assert.deepStrictEqual(chatLifeOf({ run: "r1", failure: "Lost.", standing: "working" }), {
			_tag: "NotStarted",
			why: "Lost.",
		})
	})

	it("on its open page, the feed says whether the bot is at work; nothing else changes", () => {
		// at work in the feed: working, whatever the server last saw
		for (const tag of ["Working", "Waiting", "Resting"] as const) {
			assert.deepStrictEqual(chatLifeSeen(of(tag), true), of("Working"))
		}
		// at rest in the feed: a stored "working" is behind, a wait for its person still stands
		assert.deepStrictEqual(chatLifeSeen(of("Working"), false), of("Resting"))
		assert.deepStrictEqual(chatLifeSeen(of("Waiting"), false), of("Waiting"))
		assert.deepStrictEqual(chatLifeSeen(of("Resting"), false), of("Resting"))
		// with no run there is no feed to say anything
		assert.deepStrictEqual(chatLifeSeen({ _tag: "Starting" }, true), { _tag: "Starting" })
		assert.deepStrictEqual(chatLifeSeen({ _tag: "NotStarted", why: "No." }, true), {
			_tag: "NotStarted",
			why: "No.",
		})
	})
})

describe("a bot's one conversation with a person", () => {
	const started = () => {
		const b = board()
		b.hosted.make(NEW, person(ADA, 2), DOOR)
		b.hosted.edit(MAX, { shared: true }, person(ADA, 2))
		return b
	}
	const OLD = "chat_00000001"
	const MAIN = "chat_00000002"
	const NEWER = "chat_00000003"

	it("is the one chat marked main: the first message makes it, and chats of before are not promoted", () => {
		const b = started()
		b.hosted.startChat({ id: OLD, bot: MAX, text: "An old chat" }, person(ADA, 3))
		assert.isUndefined(b.hosted.conversation(MAX, ADA))
		b.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(ADA, 4))
		assert.strictEqual(b.hosted.conversation(MAX, ADA)?.id, MAIN)
		assert.deepStrictEqual(
			b.hosted.chats(MAX, ADA).map((each) => [each.id, each.main]),
			[
				[MAIN, true],
				[OLD, false],
			],
		)
		// one at a time: a second is refused, in words that say what to do
		refused("IdTaken", () =>
			b.hosted.startChat({ id: NEWER, bot: MAX, text: "Again", main: true }, person(ADA, 5)),
		)
		// a teammate's is their own, with their own session
		b.hosted.startChat({ id: "chat_00000004", bot: MAX, text: "Hi", main: true }, person(BOB, 6))
		assert.strictEqual(b.hosted.conversation(MAX, BOB)?.id, "chat_00000004")
		assert.strictEqual(b.hosted.conversation(MAX, ADA)?.id, MAIN)
	})

	it("is reset by its person as a recorded change: the next message makes a new one, and undo is refused then", () => {
		const b = started()
		b.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(ADA, 3))
		refused("NotFound", () => b.editChat(MAIN, "main", true, false, person(BOB, 4), "r0"))
		b.editChat(MAIN, "main", true, false, person(ADA, 5), "r1")
		// it is an earlier conversation now, still listed and readable; there is none until a message
		assert.isUndefined(b.hosted.conversation(MAX, ADA))
		assert.deepStrictEqual(
			b.hosted.chats(MAX, ADA).map((each) => each.id),
			[MAIN],
		)
		// undone while none was started since: it is the conversation again
		const reset = b.history("code_session", MAIN).at(-1)
		b.undo(reset?.seq ?? 0, person(ADA, 6), "undo-1")
		assert.strictEqual(b.hosted.conversation(MAX, ADA)?.id, MAIN)
		// reset, then a message makes the new one; the first can no longer come back
		b.editChat(MAIN, "main", true, false, person(ADA, 7), "r2")
		b.hosted.startChat({ id: NEWER, bot: MAX, text: "Fresh start", main: true }, person(ADA, 8))
		const again = b.history("code_session", MAIN).at(-1)
		refused("IdTaken", () => b.undo(again?.seq ?? 0, person(ADA, 9), "undo-2"))
		assert.strictEqual(b.hosted.conversation(MAX, ADA)?.id, NEWER)
	})

	it("is never put away: Reset is how it starts afresh", () => {
		const b = started()
		b.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(ADA, 3))
		refused("NotAllowedHere", () => b.editChat(MAIN, "archived", false, true, person(ADA, 4), "a1"))
	})

	it("is not ended for being idle, and takes none of its person's slots while it sleeps", () => {
		const b = started()
		b.hosted.startChat({ id: MAIN, bot: MAX, text: "Hello", main: true }, person(ADA, 3))
		b.hosted.attach(MAIN, "sess_main", 4)
		b.hosted.stood(MAIN, "idle", 5)
		const YEAR = 365 * 24 * 60 * 60 * 1000
		// the code deadlines look at runs on the host that are not a bot's: this is not among them
		assert.deepStrictEqual(b.code.overdue(YEAR, 20), [])
		assert.deepStrictEqual(b.code.live(20), [])
		assert.strictEqual(b.code.slotsTaken(ADA), 0)
		assert.isFalse(b.hosted.conversation(MAX, ADA)?.archived ?? true)
	})
})
