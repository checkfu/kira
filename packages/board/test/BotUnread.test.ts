import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { migrate } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

// What a person has not read of their bots, and the bots they muted (KIR-466).

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

/** Ada's bot Max, on the host and shared, with her conversation with it at work since 10. */
const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	made.hosted.made(MAX, { agent: "host-agent", vault: "vlt", keyDigest: "d1" }, 3)
	made.hosted.edit(MAX, { shared: true }, person(ADA, 4))
	made.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(ADA, 5))
	made.hosted.attach(CHAT, "sess_1", 10)
	return made
}
const unread = (b: ReturnType<typeof board>) => b.hosted.chatsOf(ADA)[0]?.unreadAt ?? null
const refusedTag = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return null
}

describe("what a bot said that its person has not read", () => {
	it("is unread from its answer until the chat is opened, and again at the next answer", () => {
		const b = board()
		assert.isNull(unread(b), "at work: nothing to read yet")
		b.hosted.stood(CHAT, "idle", 20)
		assert.strictEqual(unread(b), 20)
		b.hosted.seen(CHAT, 20, person(ADA, 21))
		assert.isNull(unread(b))
		b.hosted.stood(CHAT, "working", 30)
		assert.isNull(unread(b))
		b.hosted.stood(CHAT, "idle", 40)
		assert.strictEqual(unread(b), 40)
	})

	it("never goes back: a second tab that saw less undoes no read, and reads no answer it did not see", () => {
		const b = board()
		b.hosted.stood(CHAT, "idle", 20)
		b.hosted.stood(CHAT, "working", 30)
		b.hosted.stood(CHAT, "idle", 40)
		// a tab still on the first answer says so: the second stays unread
		b.hosted.seen(CHAT, 20, person(ADA, 41))
		assert.strictEqual(unread(b), 40)
		b.hosted.seen(CHAT, 40, person(ADA, 42))
		b.hosted.seen(CHAT, 20, person(ADA, 43))
		assert.isNull(unread(b))
		// nor does a time past the answer read what is not said yet
		b.hosted.seen(CHAT, 9000, person(ADA, 44))
		b.hosted.stood(CHAT, "working", 50)
		b.hosted.stood(CHAT, "idle", 60)
		assert.strictEqual(unread(b), 60)
	})

	it("is its person's to read, and no one else's", () => {
		const b = board()
		b.hosted.stood(CHAT, "idle", 20)
		assert.strictEqual(
			refusedTag(() => b.hosted.seen(CHAT, 20, person(BOB, 21))),
			"NotFound",
		)
		assert.strictEqual(unread(b), 20)
	})

	it("leaves every chat from before as read, whatever it stood at", () => {
		const sql = unmigrated()
		const step = MIGRATIONS.findIndex((entry) => entry.includes("CREATE TABLE bot_mutes"))
		assert.isAbove(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		sql.run(
			"INSERT INTO bots (id, client, owner, connected, connected_at, may_write, trusted) VALUES (?, 'Max', ?, 1, 1, 1, 1)",
			MAX,
			ADA,
		)
		sql.run(
			`INSERT INTO hosted_bots (bot, name, emoji, instructions, agent, vault, created_at, updated_at)
			VALUES (?, 'Max', '', '', 'host-agent', 'vlt', 1, 1)`,
			MAX,
		)
		for (const standing of ["idle", "waiting", "working", null]) {
			sql.run(
				`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, checkfu, standing, created_at, updated_at)
				VALUES (?, ?, ?, 'Old', 'Old', 'pi', ?, ?, 1, 1)`,
				`chat_old00${standing ?? "none"}`,
				MAX,
				ADA,
				`sess_${standing ?? "none"}`,
				standing,
			)
		}
		const b = makeBoard(sql)
		const chats = b.hosted.chatsOf(ADA)
		assert.strictEqual(chats.length, 4)
		assert.deepStrictEqual(
			chats.map((chat) => chat.unreadAt ?? null),
			[null, null, null, null],
		)
		// one that had never said how it stood is said to rest as its page opens: no answer
		b.hosted.stood("chat_old00none", "idle", 20)
		assert.isNull(
			b.hosted.chatsOf(ADA).find((chat) => chat.id === "chat_old00none")?.unreadAt ?? null,
		)
	})
})

describe("a bot's voice", () => {
	it("is each person's own, and goes with the bot", () => {
		const b = board()
		const chosen = { bot: MAX, voice: "Daniel", speed: 1.25, aloud: true }
		assert.deepStrictEqual(b.hosted.voices(ADA), [])
		b.hosted.setVoice(chosen, person(ADA, 11))
		assert.deepStrictEqual(b.hosted.voices(ADA), [chosen])
		assert.deepStrictEqual(b.hosted.voices(BOB), [])
		b.hosted.setVoice({ ...chosen, voice: null, aloud: false }, person(ADA, 12))
		assert.deepStrictEqual(b.hosted.voices(ADA), [{ ...chosen, voice: null, aloud: false }])
		// a teammate it is shared with chooses for themselves, and only while it is
		b.hosted.setVoice(chosen, person(BOB, 13))
		assert.deepStrictEqual(b.hosted.voices(BOB), [chosen])
		b.hosted.edit(MAX, { shared: false }, person(ADA, 14))
		assert.strictEqual(
			refusedTag(() => b.hosted.setVoice(chosen, person(BOB, 15))),
			"NotFound",
		)
		b.disconnectBot(MAX, person(ADA, 16))
		b.deleteBot(MAX, person(ADA, 17))
		assert.deepStrictEqual([b.hosted.voices(ADA), b.hosted.voices(BOB)], [[], []])
	})
})

describe("a muted bot", () => {
	/** What its person was told of the bot's chats: causes, listed or not. */
	const botCauses = (sql: ReturnType<typeof memory>) =>
		sql.all(
			"SELECT notice_causes.key AS key FROM notice_causes JOIN notices ON notices.id = notice_causes.notice WHERE notices.subject_type = 'bot'",
		)
	const told = (b: ReturnType<typeof board>, who = ADA) =>
		b.notices.inbox(who).entries.filter((entry) => entry.subjectType === "bot").length
	/** A run kira woke, in the conversation: what its answer tells its person. */
	const woken = (b: ReturnType<typeof board>, sql: ReturnType<typeof memory>, at: number) => {
		sql.run("UPDATE code_sessions SET woken_at = ?, standing = 'working' WHERE id = ?", at, CHAT)
		return b
	}

	it("puts no answer in its person's inbox, and what waits on their yes still stands", () => {
		const sql = memory()
		const b = board(sql)
		b.hosted.mute(MAX, true, person(ADA, 11))
		assert.deepStrictEqual(b.hosted.muted(ADA), [MAX])
		// muted, its answer tells her nothing at all: no notice, no cause
		woken(b, sql, 12).tasks.told(CHAT, { _tag: "Said", text: "All quiet." }, 13)
		assert.strictEqual(told(b), 0)
		assert.deepStrictEqual(botCauses(sql), [])
		// waiting for a yes stands where it is answered on, and is no inbox row either
		woken(b, sql, 14).tasks.waitingOnYes(CHAT, "send_message", 1, 15)
		assert.strictEqual(told(b), 0)
		assert.isTrue(b.notices.botWaits(CHAT))
		b.tasks.told(CHAT, { _tag: "Asked", what: "send_message" }, 16)
		// the second in place of the first: it waits no more
		assert.isFalse(b.notices.botWaits(CHAT))
	})

	it("tells them again once it is no longer muted, as a cause no inbox row lists", () => {
		const sql = memory()
		const b = board(sql)
		b.hosted.mute(MAX, true, person(ADA, 11))
		b.hosted.mute(MAX, true, person(ADA, 12))
		b.hosted.mute(MAX, false, person(ADA, 13))
		assert.deepStrictEqual(b.hosted.muted(ADA), [])
		woken(b, sql, 14).tasks.told(CHAT, { _tag: "Said", text: "All quiet." }, 15)
		// its answer is theirs to read in the chat: the inbox lists no chat's say
		assert.strictEqual(told(b), 0)
		assert.strictEqual(botCauses(sql).length, 1)
	})

	it("is muted for one person: a teammate it is shared with chooses for themselves", () => {
		const b = board()
		b.hosted.mute(MAX, true, person(BOB, 11))
		assert.deepStrictEqual([b.hosted.muted(ADA), b.hosted.muted(BOB)], [[], [MAX]])
		b.hosted.edit(MAX, { shared: false }, person(ADA, 12))
		assert.strictEqual(
			refusedTag(() => b.hosted.mute(MAX, true, person(BOB, 13))),
			"NotFound",
		)
	})

	it("leaves no mute behind when it is removed, nor when its person is", () => {
		const left = (sql: ReturnType<typeof memory>) => sql.all("SELECT person, bot FROM bot_mutes")
		const one = memory()
		const removed = board(one)
		removed.hosted.mute(MAX, true, person(ADA, 11))
		removed.hosted.mute(MAX, true, person(BOB, 12))
		assert.strictEqual(left(one).length, 2)
		// retired, it can come back, and comes back as muted as it was
		removed.disconnectBot(MAX, person(ADA, 13))
		assert.strictEqual(left(one).length, 2)
		removed.deleteBot(MAX, person(ADA, 14))
		assert.deepStrictEqual(left(one), [])

		const two = memory()
		const gone = board(two)
		gone.hosted.mute(MAX, true, person(BOB, 11))
		// she leaves, with another owner to stay
		gone.people.setRole(BOB, "owner", person(ADA, 11))
		gone.removePerson(ADA, person(ADA, 12), "k1")
		assert.deepStrictEqual(left(two), [])

		// and the mutes of one who left go with them, the bot staying
		const three = memory()
		const stays = board(three)
		stays.hosted.mute(MAX, true, person(BOB, 11))
		stays.removePerson(BOB, person(ADA, 12), "k2")
		assert.deepStrictEqual(left(three), [])
	})
})
