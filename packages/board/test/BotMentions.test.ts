import { assert, describe, it } from "vitest"
import { MENTION_KEPT_MS, MENTIONS_A_READ, WAKES_AN_HOUR } from "../src/BotMentions.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`
/** A bot of Ada's that lives in kira. */
const MAX = `agent_${"a".repeat(32)}`
const ada = (at = 10) => person(ADA, at)
const bob = (at = 10) => person(BOB, at)
const claude = (at = 20) => actorOf(ADA, CLAUDE, "mcp", at)
const codex = (at = 20) => actorOf(BOB, CODEX, "mcp", at)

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
	made.bots.connect(CLAUDE, "Claude", ada(2))
	made.bots.connect(CODEX, "Codex", bob(2))
	made.channels.create({ id: "c1", title: "general" }, ada(3), "c1")
	return made
}
const say = (made: ReturnType<typeof board>, id: string, body: string, actor = bob()) =>
	made.messages.post({ id, homeType: "channel", home: "c1", body }, actor, `post:${id}`)
const read = (made: ReturnType<typeof board>, actor = claude()) =>
	made.botMentions.read(actor).mentions.map((mention) => mention.message)

describe("bot mentions", () => {
	it("a message that names a bot waits for it, once, and reading marks it seen", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} can you look at this? @${CLAUDE}`, bob(11))
		say(made, "m2", "Nobody named here", bob(12))
		// a name that only starts like a bot's is not one
		say(made, "m3", `@${CLAUDE}0 is not a bot`, bob(13))
		assert.strictEqual(made.botMentions.count(claude()), 1)
		assert.deepStrictEqual(made.botMentions.read(claude()), {
			mentions: [{ message: "m1", at: 11 }],
			more: 0,
		})
		assert.strictEqual(made.botMentions.count(claude()), 0)
		assert.deepStrictEqual(read(made), [])
		// a person's inbox hears nothing of it: a bot is not a person
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
	})

	it("only the bot named reads its own, and a person has none", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} hello`, bob(11))
		assert.deepStrictEqual(read(made, codex()), [])
		assert.strictEqual(made.botMentions.count(codex()), 0)
		refused("BadInput", () => made.botMentions.read(ada()))
		refused("BadInput", () => made.botMentions.count(ada()))
		assert.deepStrictEqual(read(made), ["m1"])
	})

	it("a bot may name a bot, never itself; an edit tells only whom it newly names", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} and @${CODEX}: sync up`, claude(11))
		assert.strictEqual(made.botMentions.count(claude()), 0)
		assert.deepStrictEqual(read(made, codex()), ["m1"])
		say(made, "m2", "Draft", bob(12))
		made.messages.edit("m2", "body", "Draft", `Draft for @${CLAUDE}`, bob(13), "e1")
		made.messages.edit("m2", "body", `Draft for @${CLAUDE}`, `Final for @${CLAUDE}`, bob(14), "e2")
		assert.deepStrictEqual(made.botMentions.read(claude()).mentions, [{ message: "m2", at: 13 }])
		// seen stays seen: the later edit named nobody new
		assert.strictEqual(made.botMentions.count(claude()), 0)
	})

	it("hands the oldest twenty and says how many more; marks only what it handed", () => {
		const made = board()
		for (let n = 0; n < MENTIONS_A_READ + 3; n++) {
			say(made, `m${String(n).padStart(2, "0")}`, `@${CLAUDE} ${n}`, bob(100 + n))
		}
		const first = made.botMentions.read(claude(200))
		assert.strictEqual(first.mentions.length, MENTIONS_A_READ)
		assert.strictEqual(first.mentions[0]?.message, "m00")
		assert.strictEqual(first.more, 3)
		assert.strictEqual(made.botMentions.count(claude(200)), 3)
		assert.deepStrictEqual(read(made, claude(201)), ["m20", "m21", "m22"])
	})

	it("leaves out a retracted message, and one older than thirty days, which the read deletes", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} old`, bob(11))
		say(made, "m2", `@${CLAUDE} taken back`, bob(12))
		say(made, "m3", `@${CLAUDE} fresh`, bob(MENTION_KEPT_MS))
		made.messages.edit("m2", "archived", false, true, bob(13), "r1")
		const late = claude(MENTION_KEPT_MS + 11)
		assert.strictEqual(made.botMentions.count(late), 1)
		assert.deepStrictEqual(read(made, late), ["m3"])
		assert.deepStrictEqual(
			(made.backup().tables["bot_mentions"] ?? []).map((row) => row["message"]),
			["m2", "m3"],
		)
	})

	it("names no bot that is not connected, and drops what named one whose access ends", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} one`, bob(11))
		made.bots.disconnect(CLAUDE, ada(12))
		assert.deepStrictEqual(made.backup().tables["bot_mentions"] ?? [], [])
		say(made, "m2", `@${CLAUDE} two, and @agent_${"e".repeat(32)} who never was`, bob(13))
		assert.deepStrictEqual(made.backup().tables["bot_mentions"] ?? [], [])
	})

	it("writes no history and goes with a backup; a backup from before it still restores", () => {
		const made = board()
		say(made, "m1", `@${CLAUDE} one`, bob(11))
		const lines = made.history("message", "m1").length
		read(made)
		assert.strictEqual(made.history("message", "m1").length, lines)
		const taken = made.backup()
		const copy = makeBoard(memory())
		copy.restore(taken)
		assert.strictEqual(copy.botMentions.count(claude()), 0)
		assert.deepStrictEqual(copy.backup().tables["bot_mentions"], taken.tables["bot_mentions"])
		const { bot_mentions: _, ...before } = taken.tables
		const older = makeBoard(memory())
		older.restore({ ...taken, tables: before })
		assert.strictEqual(older.botMentions.count(claude()), 0)
		assert.strictEqual(older.messages.get("m1")?.body, `@${CLAUDE} one`)
	})
})

/** Sets the channel's listener, as Ada. */
const listen = (made: ReturnType<typeof board>, bot: string | null, was: string | null = null) =>
	made.channels.edit("c1", "listener", was, bot, ada(4), `listen:${bot}`)

describe("a channel's listener", () => {
	it("is set by a person, only to a bot that is connected and not paused, and put back by undo", () => {
		const made = board()
		// a bot never sets one, not even itself
		refused("PeopleOnly", () =>
			made.channels.edit("c1", "listener", null, CLAUDE, claude(4), "self"),
		)
		refused("BadInput", () => listen(made, `agent_${"e".repeat(32)}`))
		made.bots.set(CODEX, "paused", true, bob(4))
		refused("BadInput", () => listen(made, CODEX))
		listen(made, CLAUDE)
		assert.strictEqual(made.channels.get("c1")?.listener, CLAUDE)
		const [line] = made.history("channel", "c1").filter((each) => each.field === "listener")
		made.undo(line?.seq ?? 0, ada(5), "undo")
		assert.strictEqual(made.channels.get("c1")?.listener, null)
	})

	it("is a bot its person may use, and whichever listens is anyone's to take out", () => {
		const made = board()
		const set = (to: string | null, was: string | null, actor: Actor, key: string) =>
			made.channels.edit("c1", "listener", was, to, actor, key)
		// an app is only its person's, and a bot that lives here is, until it is shared
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(4), null)
		made.hosted.made(MAX, { agent: "h", vault: "v", keyDigest: "k" }, 5)
		refused("NotYours", () => set(CLAUDE, null, bob(6), "app"))
		refused("NotYours", () => set(MAX, null, bob(6), "private"))
		assert.isNull(made.channels.get("c1")?.listener)
		set(MAX, null, ada(7), "hers")
		// saved again as it is, nothing is chosen: a retry of it is not refused
		set(MAX, MAX, bob(8), "same")
		set(null, MAX, bob(9), "out")
		assert.isNull(made.channels.get("c1")?.listener)
		// nor does an undo of taking it out choose it for them; for its person it does
		const out = made.lastLine()
		refused("NotYours", () => made.undo(out, bob(10), "back"))
		refused("NotYours", () => made.undoLast(bob(10), 0, "ctrl-z"))
		made.undo(out, ada(11), "back-hers")
		assert.strictEqual(made.channels.get("c1")?.listener, MAX)
		set(null, MAX, ada(12), "out-again")
		// shared, by name or with everyone, it is Bob's to choose, and stays when it is shared no more
		made.hosted.edit(MAX, { sharing: { _tag: "People", people: [BOB] } }, ada(13))
		set(MAX, null, bob(14), "chosen")
		made.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(15))
		assert.strictEqual(made.channels.get("c1")?.listener, MAX)
		set(null, MAX, bob(16), "out-last")
		refused("NotYours", () => set(MAX, null, bob(17), "after"))
	})

	it("that lives in kira hears only who may use it, from the moment it is shared no more", () => {
		const made = board()
		const max = (at: number) => actorOf(ADA, MAX, "mcp", at)
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(4), null)
		made.hosted.made(MAX, { agent: "h", vault: "v", keyDigest: "k" }, 5)
		made.hosted.edit(MAX, { shared: true }, ada(6))
		listen(made, MAX)
		say(made, "m1", "Anyone?", bob(11))
		assert.deepStrictEqual(read(made, max(12)), ["m1"])
		// what waits for it as it stops being shared is not read either, but for its person's own words
		// and a message that names it
		say(made, "m2", "And this?", bob(13))
		say(made, "m3", `@${MAX} this one?`, bob(14))
		say(made, "m4", "Mine too", ada(15))
		made.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(16))
		assert.deepStrictEqual(read(made, max(17)), ["m3", "m4"])
		say(made, "m5", "Still there?", bob(18))
		say(made, "m6", "Are you?", ada(19))
		assert.deepStrictEqual(read(made, max(20)), ["m6"])
		assert.strictEqual(made.channels.get("c1")?.listener, MAX)
		// shared again, with him by name, it hears him from then on
		made.hosted.edit(MAX, { sharing: { _tag: "People", people: [BOB] } }, ada(21))
		assert.strictEqual(made.botMentions.count(max(22)), 0)
		say(made, "m7", "Back?", bob(23))
		assert.deepStrictEqual(read(made, max(24)), ["m7"])
	})

	it("hears a person's top-level message that names nobody, and nothing else", () => {
		const made = board()
		listen(made, CLAUDE)
		say(made, "m1", "Can someone look at the login bug?", bob(11))
		// a reply is for its thread
		made.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", parent: "m1", body: "Seen it too" },
			ada(12),
			"post:m2",
		)
		// one that names a person is for them, and one that names a bot for that bot
		say(made, "m3", `@${ADA} what do you think?`, bob(13))
		say(made, "m4", `@${CODEX} take this one`, ada(14))
		// a bot's own message wakes no bot
		say(made, "m5", "Done.", codex(15))
		assert.deepStrictEqual(read(made), ["m1"])
		assert.deepStrictEqual(read(made, codex()), ["m4"])
	})

	it("is not woken while paused: nothing waits for it when it resumes", () => {
		const made = board()
		listen(made, CLAUDE)
		made.bots.set(CLAUDE, "paused", true, ada(5))
		say(made, "m1", "Anyone?", bob(11))
		made.bots.set(CLAUDE, "paused", false, ada(12))
		say(made, "m2", "Anyone now?", bob(13))
		assert.deepStrictEqual(read(made), ["m2"])
	})

	it("is woken at most WAKES_AN_HOUR times an hour in one channel", () => {
		const made = board()
		listen(made, CLAUDE)
		for (let index = 0; index < WAKES_AN_HOUR + 5; index += 1) {
			say(made, `m${index}`, `Question ${index}`, bob(100 + index))
		}
		assert.strictEqual(made.botMentions.count(claude(200)), WAKES_AN_HOUR)
		// an hour on, it hears again
		say(made, "later", "Another question", bob(100 + 60 * 60 * 1000))
		assert.strictEqual(made.botMentions.count(claude(100 + 60 * 60 * 1000)), WAKES_AN_HOUR + 1)
	})

	it("stops when its bot is disconnected, or its person removed: each a change that can be put back", () => {
		const made = board()
		listen(made, CLAUDE)
		made.disconnectBot(CLAUDE, ada(5))
		assert.strictEqual(made.channels.get("c1")?.listener, null)
		const other = board()
		other.channels.edit("c1", "listener", null, CODEX, bob(4), "listen")
		other.removePerson(BOB, ada(5), "gone")
		assert.strictEqual(other.channels.get("c1")?.listener, null)
	})
})
