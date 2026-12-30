import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { withMessageFacts, withNewMentions } from "../src/ChatEvents.ts"
import { mentionsByEmail } from "../src/Notices.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CAT = "cat@example.com"
const ada = (at = 10) => person(ADA, at)
const bob = (at = 10) => person(BOB, at)
const cat = (at = 10) => person(CAT, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)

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
	for (const [email, name] of [
		[BOB, "Bob"],
		[CAT, "Cat"],
	] as const) {
		made.people.invite(email, person(ADA, 1))
		made.people.join(email, name, person(email, 1))
	}
	made.channels.create({ id: "c1", title: "general" }, ada(), "c1")
	return made
}
const heard = (made: ReturnType<typeof board>, who: string) =>
	made.notices
		.inbox(who)
		.entries.map((entry) => `${entry.subjectType}:${entry.title}:${entry.reason}`)

describe("channels", () => {
	it("a person makes one; a bot does not, and no two live ones share a name", () => {
		const { channels, history } = board()
		assert.deepStrictEqual(channels.get("c1"), {
			id: "c1",
			title: "general",
			description: "",
			project: null,
			listener: null,
			bridged: null,
			direct: false,
			private: false,
			members: [],
			createdBy: ADA,
			archived: false,
			createdAt: 10,
			updatedAt: 10,
		})
		assert.strictEqual(history("channel", "c1")[0]?.field, "created")
		refused("PeopleOnly", () => channels.create({ id: "c2", title: "bots" }, claude, "k1"))
		refused("NameTaken", () => channels.create({ id: "c2", title: "General" }, bob(), "k2"))
		refused("BadInput", () => channels.create({ id: "c2", title: "x".repeat(81) }, bob(), "k3"))
		// sent again, the same channel answers
		assert.strictEqual(channels.create({ id: "c1", title: "general" }, ada(), "c1").id, "c1")
		assert.strictEqual(channels.named("# GENERAL")?.id, "c1")
	})

	it("keeps an archived id distinct from a reused name", () => {
		const { channels } = board()
		channels.edit("c1", "archived", false, true, ada(11), "away")
		channels.create({ id: "c2", title: "C1" }, ada(12), "c2")
		assert.isUndefined(channels.named("c1"))
		assert.strictEqual(channels.named("# c1")?.id, "c2")
		assert.strictEqual(channels.named("C1")?.id, "c2")
		channels.edit("c2", "archived", false, true, ada(13), "archive")
		channels.create({ id: "c3", title: "C1" }, ada(14), "c3")
		assert.strictEqual(channels.named("#c1", true)?.id, "c3")
		channels.edit("c3", "archived", false, true, ada(15), "archive-again")
		assert.strictEqual(channels.named("#c1", true)?.id, "c3")
		assert.strictEqual(channels.named("c1", true)?.id, "c1")
	})

	it("any person renames, describes, archives and restores it; a taken name is refused", () => {
		const { channels } = board()
		channels.create({ id: "c2", title: "design" }, bob(), "k1")
		assert.strictEqual(channels.edit("c1", "title", "general", "lobby", bob(), "k2").title, "lobby")
		refused("PeopleOnly", () => channels.edit("c1", "title", "lobby", "bots", claude, "k3"))
		refused("NameTaken", () => channels.edit("c1", "title", "lobby", "Design", bob(), "k4"))
		channels.edit("c1", "description", "", "Say hello", cat(), "k5")
		channels.edit("c2", "archived", false, true, ada(), "k6")
		// the name is free while its channel is archived, and restoring into a taken name is refused
		channels.edit("c1", "title", "lobby", "design", ada(), "k7")
		refused("NameTaken", () => channels.edit("c2", "archived", true, false, ada(), "k8"))
		assert.deepStrictEqual(
			channels.list(ADA).map((each) => each.title),
			["design"],
		)
		assert.deepStrictEqual(
			channels.list(ADA, true).map((each) => `${each.title}:${each.archived}`),
			["design:false", "design:true"],
		)
	})

	it("people and bots post and reply in it, and nothing is posted once it is archived", () => {
		const made = board()
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Hello" }, ada(), "k1")
		made.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", parent: "m1", body: "Hi" },
			claude,
			"k2",
		)
		assert.deepStrictEqual(
			made.messages.thread("channel", "c1").map((each) => `${each.body}:${each.author}:${each.by}`),
			[`Hello:${ADA}:${ADA}`, `Hi:${ADA}:${claude.by}`],
		)
		assert.deepStrictEqual(
			made.search("hello", 5, ADA).messages.map((each) => each.homeTitle),
			["general"],
		)
		made.channels.edit("c1", "archived", false, true, bob(), "k3")
		refused("Archived", () =>
			made.messages.post({ id: "m3", homeType: "channel", home: "c1", body: "Late" }, ada(), "k4"),
		)
		refused("Archived", () => made.messages.edit("m1", "body", "Hello", "Changed", ada(), "k5"))
		// an archived channel's messages stay findable, and say so
		assert.deepStrictEqual(
			made.search("hello", 5, ADA).messages.map((each) => [each.id, each.homeArchived]),
			[["m1", true]],
		)
	})

	it("a post is news to nobody in the inbox; the thread and its counts still work", () => {
		const made = board()
		const post = (id: string, body: string, by: ReturnType<typeof ada>, parent?: string) =>
			made.messages.post(
				{ id, homeType: "channel", home: "c1", body, ...(parent === undefined ? {} : { parent }) },
				by,
				id,
			)
		post("m1", "Shipping today", ada(11))
		post("m2", "Lunch?", bob(12))
		// two posts, and nobody was told: not even the two who posted
		assert.deepStrictEqual([heard(made, ADA), heard(made, BOB), heard(made, CAT)], [[], [], []])
		// a mention tells the one it names: it counts in their channel, and lists nowhere
		post("m3", `Ask @${CAT}`, ada(13))
		assert.deepStrictEqual(heard(made, CAT), [])
		const listed = (who: string) => made.channels.list(who).find((each) => each.id === "c1")
		assert.deepStrictEqual([listed(CAT)?.unread, listed(CAT)?.mentions], [3, 1])
		// a reply tells who started the thread, and not who posted elsewhere in the channel
		post("m4", "Nice", cat(14), "m1")
		assert.deepStrictEqual(heard(made, ADA), [])
		assert.deepStrictEqual(
			made.channels.threads(ADA).map((each) => [each.top, each.unread]),
			[["m1", 1]],
		)
		assert.deepStrictEqual(heard(made, BOB), [])
		// and the next reply tells both who are in the thread, but not its own writer
		post("m5", "Thanks", ada(15), "m1")
		assert.deepStrictEqual(
			made.channels.threads(CAT).map((each) => [each.top, each.unread]),
			[["m1", 1]],
		)
		assert.deepStrictEqual(
			made.channels.threads(ADA).map((each) => each.unread),
			[1],
		)
		// a channel is not followed whole
		refused("BadInput", () => made.notices.follow("channel", "c1", true, bob()))
	})

	it("keeps a channel broadcast distinct from someone named here", () => {
		const made = board()
		const email = "h@example.com"
		made.people.invite(email, ada(2))
		made.people.join(email, "here", person(email, 3))
		made.messages.post(
			{ id: "call", homeType: "channel", home: "c1", body: "Check @here" },
			ada(1000),
			"call",
		)
		assert.strictEqual(made.channels.list(email)[0]?.mentions, 0)
		const members = made.people.list()
		assert.strictEqual(mentionsByEmail("Check @here", members, true), "Check @here")
		const record = { home_type: "channel", body: "Check @here" }
		assert.strictEqual(withMessageFacts(record, members).mentions, "[]")
		assert.strictEqual(withNewMentions(record, ["Check"], members).mentions, "[]")
		assert.strictEqual(mentionsByEmail("Check @here", members), "Check @h@example.com")
		made.messages.post(
			{ id: "direct", homeType: "channel", home: "c1", body: "Check @h@example.com" },
			ada(1100),
			"direct",
		)
		assert.strictEqual(made.channels.list(email)[0]?.mentions, 1)
	})

	it("@channel counts every member, @here those who spoke in it in the last day, never the writer", () => {
		const made = board()
		const DAY = 86_400_000
		const post = (id: string, body: string, by: ReturnType<typeof ada>) =>
			made.messages.post({ id, homeType: "channel", home: "c1", body }, by, id)
		const mentions = (who: string) =>
			made.channels.list(who).find((each) => each.id === "c1")?.mentions
		post("m1", "Lunch?", bob(1000))
		post("contact", "Ask @channel+help@example.com", ada(1050))
		assert.deepStrictEqual([mentions(BOB), mentions(CAT)], [0, 0])
		post("m2", "Heads up: @here the build is red", ada(1100))
		// Bob spoke a moment ago and is counted; Cat has said nothing here, and is not
		assert.deepStrictEqual([mentions(BOB), mentions(CAT), mentions(ADA)], [1, 0, 0])
		// none of it is inbox news, whoever it calls
		assert.deepStrictEqual([heard(made, BOB), heard(made, CAT), heard(made, ADA)], [[], [], []])
		post("m3", "Everyone: @channel standup moved", ada(1200))
		assert.deepStrictEqual([mentions(BOB), mentions(CAT)], [2, 1])
		// a day later, someone who spoke then has gone quiet: @here no longer reaches them
		post("m4", "Back: @here is it fixed", cat(1300 + DAY + 100))
		assert.deepStrictEqual([mentions(BOB), mentions(ADA)], [2, 0])
		// a word that only starts like one is no mention
		post("m5", "see @channels and @hereafter and a@channel.example", ada(1400 + DAY))
		assert.deepStrictEqual([mentions(CAT), mentions(BOB)], [1, 2])
	})

	it("muted, only a mention still counts, and it sits last in their list", () => {
		const made = board()
		made.channels.create({ id: "c0", title: "alpha" }, ada(), "c0")
		const post = (id: string, body: string, by: ReturnType<typeof ada>, parent?: string) =>
			made.messages.post(
				{ id, homeType: "channel", home: "c1", body, ...(parent === undefined ? {} : { parent }) },
				by,
				id,
			)
		post("m1", "Shipping today", ada(11))
		made.channels.mute("c1", true, ada(12))
		refused("PeopleOnly", () => made.channels.mute("c1", true, claude))
		// a reply in the thread Ada started tells her nothing now
		post("m2", "Nice", bob(13), "m1")
		assert.deepStrictEqual(heard(made, ADA), [])
		// a mention still counts for her
		post("m3", `Look @${ADA}`, bob(14))
		assert.deepStrictEqual(heard(made, ADA), [])
		const listed = (who: string) => made.channels.list(who).find((each) => each.id === "c1")
		assert.strictEqual(listed(ADA)?.mentions, 1)
		// her list: general last and muted; Bob's as before
		assert.deepStrictEqual(
			made.channels.list(ADA).map((each) => [each.title, each.muted]),
			[
				["alpha", false],
				["general", true],
			],
		)
		assert.deepStrictEqual(
			made.channels.list(BOB).map((each) => each.title),
			["alpha", "general"],
		)
		made.channels.mute("c1", false, ada(15))
		post("m4", "Again", cat(16), "m1")
		assert.deepStrictEqual(heard(made, ADA), [])
		// the reply is news to the thread she started, and named nobody: no new mention
		assert.deepStrictEqual(
			[made.channels.threads(ADA).map((each) => [each.top, each.unread]), listed(ADA)?.mentions],
			[[["m1", 2]], 1],
		)
	})

	it("lists a person's threads, latest talk first, with what is new to them until they look", () => {
		const made = board()
		const post = (id: string, body: string, by: ReturnType<typeof ada>, parent?: string) =>
			made.messages.post(
				{ id, homeType: "channel", home: "c1", body, ...(parent === undefined ? {} : { parent }) },
				by,
				id,
			)
		post("m1", "Shipping today", ada(11))
		post("m2", "Who has the release notes?", bob(12))
		// nobody replied: a plain message is no thread, so neither is listed yet
		assert.deepStrictEqual(made.channels.threads(ADA), [])
		assert.deepStrictEqual(made.channels.threads(BOB), [])
		post("r1", "Nice", bob(13), "m1")
		post("r2", "Me", ada(14), "m2")
		post("r3", "Thanks", cat(15), "m1")
		// replying to Bob's thread follows it; Ada's own reply is not news to her
		assert.deepStrictEqual(
			made.channels
				.threads(ADA)
				.map((each) => [each.top, each.channelTitle, each.replies, each.unread]),
			[
				["m1", "general", 2, 2],
				["m2", "general", 1, 0],
			],
		)
		// Cat follows only the one she replied in
		assert.deepStrictEqual(
			made.channels.threads(CAT).map((each) => each.top),
			["m1"],
		)
		made.channels.threadSeen("m1", ada(16))
		assert.strictEqual(made.channels.threads(ADA)[0]?.unread, 0)
		// the mark never moves back
		made.channels.threadSeen("m1", ada(12))
		assert.strictEqual(made.channels.threads(ADA)[0]?.unread, 0)
		refused("PeopleOnly", () => made.channels.threadSeen("m1", claude))
		// muted, it is still listed and says so; archived, the channel's threads go
		made.channels.mute("c1", true, ada(17))
		assert.isTrue(made.channels.threads(ADA)[0]?.muted)
		made.channels.edit("c1", "archived", false, true, ada(18), "away")
		assert.deepStrictEqual(made.channels.threads(ADA), [])
	})

	it("names a project, shows on its page, and lets go of one that is purged", () => {
		const made = board()
		made.projects.create({ id: "p1", title: "Billing" }, ada(), "p1")
		refused("NotFound", () => made.channels.edit("c1", "project", null, "nope", ada(), "x"))
		refused("PeopleOnly", () => made.channels.edit("c1", "project", null, "p1", claude, "y"))
		assert.strictEqual(made.channels.edit("c1", "project", null, "p1", bob(11), "k1").project, "p1")
		assert.deepStrictEqual(
			made.channels.of("p1", ADA).map((each) => each.id),
			["c1"],
		)
		// a line of history, and undone like any
		assert.strictEqual(made.history("channel", "c1").at(-1)?.field, "project")
		made.projects.edit("p1", "archived", false, true, ada(12), "a")
		assert.strictEqual(made.channels.get("c1")?.project, "p1")
		made.projects.purge("p1", ada(13), "gone")
		assert.strictEqual(made.channels.get("c1")?.project, null)
		assert.deepStrictEqual(made.channels.of("p1", ADA), [])
	})

	it("counts what is new to each person, until they have seen it", () => {
		const made = board()
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "One" }, ada(11), "k1")
		made.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Two" }, ada(12), "k2")
		assert.deepStrictEqual(
			[made.channels.list(ADA)[0]?.unread, made.channels.list(BOB)[0]?.unread],
			[0, 2],
		)
		assert.strictEqual(made.channels.list(BOB)[0]?.lastAt, 12)
		made.notices.seen("channel", "c1", bob(13))
		assert.strictEqual(made.channels.list(BOB)[0]?.unread, 0)
		assert.strictEqual(made.notices.unreadIn(BOB, "channel", "c1"), 0)
	})

	it("counts apart the new messages that call a person, by name or all at once, until they look", () => {
		const made = board()
		const post = (id: string, body: string, at: number) =>
			made.messages.post({ id, homeType: "channel", home: "c1", body }, ada(at), id)
		post("m1", "Plain words", 11)
		post("m2", `Over to @${BOB}`, 12)
		post("m3", `Over to @${CAT}`, 13)
		post("m4", "Everyone: @channel", 14)
		const listed = (who: string) => [
			made.channels.list(who)[0]?.unread,
			made.channels.list(who)[0]?.mentions,
		]
		assert.deepStrictEqual(listed(BOB), [4, 2])
		assert.deepStrictEqual(listed(CAT), [4, 2])
		// the writer is called by nobody
		assert.deepStrictEqual(listed(ADA), [0, 0])
		made.notices.seen("channel", "c1", bob(15))
		assert.deepStrictEqual(listed(BOB), [0, 0])
		post("m5", "More plain words", 16)
		assert.deepStrictEqual(listed(BOB), [1, 0])
		assert.deepStrictEqual(listed(CAT), [5, 2])
	})

	it("says where each person last looked: when they joined until they look, then when they did", () => {
		const made = board()
		const joined = made.channels.list(BOB)[0]?.seenAt
		assert.isNumber(joined)
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "One" }, ada(11), "k1")
		assert.strictEqual(made.channels.list(BOB)[0]?.seenAt, joined)
		made.notices.seen("channel", "c1", bob(13))
		assert.strictEqual(made.channels.list(BOB)[0]?.seenAt, 13)
		// what came after it is what the count counts
		made.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Two" }, ada(14), "k2")
		assert.deepStrictEqual(
			[made.channels.list(BOB)[0]?.seenAt, made.channels.list(BOB)[0]?.unread],
			[13, 1],
		)
	})

	// An emoji is outside history: no change line says it happened. The pages on its thread
	// are told all the same, or the other person sees it only when something else is written.
	it("an emoji put on a message, or taken off, moves the pulse and nudges its thread", () => {
		const made = board()
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Hello" }, ada(), "k1")
		made.toNudge()
		const before = made.pulse()
		made.emoji.set("m1", "👍", true, bob())
		assert.deepStrictEqual(made.toNudge(), ["c1"])
		const put = made.pulse()
		assert.isAbove(put, before)
		made.emoji.set("m1", "👍", false, bob())
		assert.deepStrictEqual(made.toNudge(), ["c1"])
		assert.isAbove(made.pulse(), put)
		// one on a message that is not there is refused, and tells nobody
		refused("NotFound", () => made.emoji.set("nope", "👍", true, bob()))
		assert.deepStrictEqual(made.toNudge(), [])
	})

	it("goes with a backup, and a purge erases what was said in it", () => {
		const made = board()
		made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Hello" }, ada(), "k1")
		made.emoji.set("m1", "👍", true, bob())
		const copy = makeBoard(memory())
		copy.restore(made.backup())
		assert.deepStrictEqual(copy.channels.get("c1"), made.channels.get("c1"))
		assert.deepStrictEqual(
			copy.messages.thread("channel", "c1"),
			made.messages.thread("channel", "c1"),
		)
		refused("NotArchived", () => made.channels.purge("c1", ada(), "k2"))
		made.channels.edit("c1", "archived", false, true, ada(), "k3")
		refused("PeopleOnly", () => made.channels.purge("c1", claude, "k4"))
		made.channels.purge("c1", ada(), "k5")
		assert.strictEqual(made.channels.get("c1"), undefined)
		assert.strictEqual(made.messages.get("m1"), undefined)
		assert.deepStrictEqual(made.emoji.on(["m1"]), [])
		assert.isFalse(JSON.stringify(made.backup()).includes("Hello"))
	})

	it("lists the projects whose thread has talk in it, latest first, and no others", () => {
		const made = board()
		for (const [id, title] of [
			["p1", "Launch"],
			["p2", "Billing"],
			["p3", "Quiet"],
			["p4", "Put away"],
		] as const) {
			made.projects.create({ id, title }, ada(), `make-${id}`)
		}
		const say = (id: string, home: string, at: number) =>
			made.messages.post({ id, homeType: "project", home, body: "Hello" }, ada(at), `say-${id}`)
		say("m1", "p1", 20)
		say("m2", "p2", 30)
		say("m3", "p4", 40)
		// talk elsewhere is not a project's
		made.channels.create({ id: "c9", title: "elsewhere" }, ada(), "c")
		made.messages.post({ id: "m4", homeType: "channel", home: "c9", body: "Hi" }, ada(50), "k4")
		made.projects.edit("p4", "archived", false, true, ada(), "away")
		assert.deepStrictEqual(
			made.messages.projectThreads().map((each) => [each.title, each.lastAt]),
			[
				["Billing", 30],
				["Launch", 20],
			],
		)
		// the latest talk moves a project up; a thread whose only message is retracted has none
		say("m5", "p1", 60)
		made.messages.edit("m2", "archived", false, true, ada(70), "retract")
		assert.deepStrictEqual(
			made.messages.projectThreads().map((each) => each.title),
			["Launch"],
		)
	})
})

describe("threads that changed", () => {
	it("names each home once whose thread a message changed, posted, edited, retracted or restored, then empties", () => {
		const made = board()
		made.projects.create({ id: "p1", title: "Launch" }, ada(), "p1")
		// a new channel is no message: no thread changed yet
		made.toNudge()
		made.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Shipping Friday" },
			ada(),
			"m1",
		)
		made.messages.post(
			{ id: "m2", homeType: "channel", home: "c1", parent: "m1", body: "Good" },
			bob(),
			"m2",
		)
		made.messages.post({ id: "m3", homeType: "project", home: "p1", body: "On track" }, ada(), "m3")
		assert.deepStrictEqual([...made.toNudge()].toSorted(), ["c1", "p1"])
		// asked again with nothing new: nothing
		assert.deepStrictEqual(made.toNudge(), [])
		made.messages.edit("m1", "body", "Shipping Friday", "Shipping Monday", ada(11), "e1")
		assert.deepStrictEqual(made.toNudge(), ["c1"])
		made.messages.edit("m3", "archived", false, true, ada(12), "e2")
		assert.deepStrictEqual(made.toNudge(), ["p1"])
		made.messages.edit("m3", "archived", true, false, ada(13), "e3")
		assert.deepStrictEqual(made.toNudge(), ["p1"])
	})

	it("names none for a change that is no message", () => {
		const made = board()
		made.toNudge()
		made.channels.edit("c1", "description", "", "Where we talk", ada(), "d1")
		assert.deepStrictEqual(made.toNudge(), [])
	})
})
