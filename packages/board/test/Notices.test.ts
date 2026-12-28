import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { backup, restore } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { mentionsByEmail, mentionsIn, NotifySettings } from "../src/Notices.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const cy = (at = 1000): Actor => person(CY, at)
const adasClaude: Actor = { by: "agent_claude", kind: "agent", for: ADA, door: "mcp", at: 2000 }

const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person("ada@example.com", 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.people.invite(CY, person("ada@example.com", 1))
	made.people.join(CY, "Cy", person(CY, 1))
	return made
}
let keys = 0
const key = () => `k${++keys}`
const timed = (work: () => void) => {
	const started = performance.now()
	work()
	return performance.now() - started
}
const say = (
	made: ReturnType<typeof board>,
	id: string,
	home: string,
	body: string,
	actor: Actor,
) => made.messages.post({ id, homeType: "issue", home, body }, actor, key())
const tagOf = (work: () => void) => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}
const inboxOf = (made: ReturnType<typeof board>, who: string) => made.notices.inbox(who)

describe("notices", () => {
	it("are shown by the browser unless a person turns it off, for themselves only", () => {
		const from = memory()
		const made = board(from)
		assert.deepStrictEqual(made.notices.settings(ADA), { browser: true, sound: false })
		assert.deepStrictEqual(made.notices.setSettings({ browser: false, sound: true }, ada()), {
			browser: false,
			sound: true,
		})
		// a page from before the sound names no sound: it stays on
		made.notices.setSettings({ browser: false }, ada())
		assert.deepStrictEqual(made.notices.settings(ADA), { browser: false, sound: true })
		assert.deepStrictEqual(made.notices.settings(BEN), { browser: true, sound: false })
		// the sound alone is changed: the other choices and the timezone stay as they were
		from.run("UPDATE person_settings SET timezone = 'America/Los_Angeles' WHERE person = ?", ADA)
		made.notices.setSettings({ sound: false }, ada())
		made.notices.setSettings({ sound: true }, ada())
		assert.deepStrictEqual(
			from.all("SELECT notify_browser, notify_sound, timezone FROM person_settings"),
			[{ notify_browser: 0, notify_sound: 1, timezone: "America/Los_Angeles" }],
		)
		// a server from before the sound does not say it: off
		assert.deepStrictEqual(Schema.decodeSync(NotifySettings)({ browser: true }), {
			browser: true,
			sound: false,
		})
		assert.throws(
			() => made.notices.setSettings({ browser: true }, adasClaude),
			"Only a person can do this",
		)
		// a backup carries the choice
		const into = memory()
		const copy = makeBoard(into)
		restore(into, backup(from))
		assert.deepStrictEqual(copy.notices.settings(ADA), { browser: false, sound: true })
	})

	it("does not also notify the member whose name starts another address", () => {
		const members = [
			{ name: "Ben", email: BEN },
			{ name: "Bee", email: "ben.team+work@example.com" },
		]
		const text = "Ask @ben.team+work@example.com or @ben@elsewhere.example"
		assert.deepStrictEqual(mentionsIn(text, members), ["ben.team+work@example.com"])
		assert.strictEqual(mentionsByEmail(text, members), text)
	})

	it("reads mentions as member emails, or a name exactly one member has, each once", () => {
		const members = [
			{ email: BEN, name: "Ben" },
			{ email: CY, name: "Cy Twombly" },
			{ email: "dee@example.com", name: "Dee" },
			{ email: "dee2@example.com", name: "Dee" },
		]
		assert.deepStrictEqual(
			mentionsIn(
				"@ben@example.com and @Ben@example.com, cc @cy@example.com. @nobody@example.com",
				members,
			),
			[BEN, CY],
		)
		// a name counts when one member has it; two Dees, so neither; "@Bent" isn't Ben
		assert.deepStrictEqual(mentionsIn("@Cy Twombly and @ben, ask @Dee or @Bent", members), [
			CY,
			BEN,
		])
		// a name inside an email or a longer word is no mention
		assert.deepStrictEqual(
			mentionsIn("write to x@ben.example or to @Benjamin, and cc team@cy twombly.org", members),
			[],
		)
	})

	it("a bot's @Name mentions the one member with that name; an edit tells only who it adds", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.messages.post(
			{ id: "m", homeType: "issue", home: "t", body: "Over to @Ben" },
			adasClaude,
			key(),
		)
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.reason, "mention")
		made.messages.edit("m", "body", "Over to @Ben", "Over to @Ben and @Cy", adasClaude, key())
		assert.strictEqual(inboxOf(made, CY).entries[0]?.reason, "mention")
		// ben was mentioned already: the edit adds no cause for him
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.count, 1)
	})

	it("story 27: a mention is retracted, then restored; the notice is withdrawn, then back", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m", "t", "@ben@example.com can you look?", ada())
		const [notice] = inboxOf(made, BEN).entries
		assert.strictEqual(notice?.reason, "mention")
		assert.strictEqual(notice?.state, "unread")
		assert.strictEqual(notice?.by, ADA)
		assert.strictEqual(notice?.excerpt, "@ben@example.com can you look?")
		// a link to the notice opens at the message
		assert.strictEqual(notice?.message, "m")
		made.messages.edit("m", "archived", false, true, ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		assert.strictEqual(inboxOf(made, BEN).unread.all, 0)
		made.messages.edit("m", "archived", true, false, ada(), key())
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.reason, "mention")
	})

	it("nobody hears of their own action, nor of their bot's; bots and strangers hear nothing", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m", "t", "note to @ada@example.com and @nobody@example.com", ada())
		made.issues.edit("t", "assignee", null, ADA, adasClaude, key())
		assert.deepStrictEqual(inboxOf(made, ADA).entries, [])
		assert.deepStrictEqual(inboxOf(made, "nobody@example.com").entries, [])
	})

	it("an assignment by someone else, or by their bot, tells the new assignee", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, adasClaude, key())
		const [notice] = inboxOf(made, BEN).entries
		assert.strictEqual(notice?.reason, "assigned")
		assert.strictEqual(notice?.by, ADA)
		assert.strictEqual(notice?.via, "agent_claude")
		assert.strictEqual(inboxOf(made, BEN).unread.assigned, 1)
	})

	it("a notice names every reason it stands on, and each tab's unread count goes by them", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m", "t", `@${BEN} can you look`, ada())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		const inbox = inboxOf(made, BEN)
		assert.deepStrictEqual(inbox.entries[0]?.reasons, ["mention", "assigned"])
		assert.deepStrictEqual(inbox.unread, { all: 1, mention: 1, assigned: 1, bots: 0 })
	})

	it("naming someone in an issue's description tells them once; who was named already hears nothing", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "description", "", "@Ben can you look", ada(), key())
		const [heard] = inboxOf(made, BEN).entries
		assert.deepStrictEqual([heard?.subject, heard?.reason, heard?.by], ["t", "mention", ADA])
		made.issues.edit(
			"t",
			"description",
			"@Ben can you look",
			"@Ben can you look today",
			ada(),
			key(),
		)
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.count, 1)
		// the writer is not told of their own words
		made.issues.edit("t", "description", "@Ben can you look today", "@Ben and @Ada", ada(), key())
		assert.deepStrictEqual(inboxOf(made, ADA).entries, [])
	})

	it("posting follows the thread; a reply lists nothing, and the thread still counts", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "First", ben())
		say(made, "m2", "t", "Second", ada())
		say(made, "m3", "t", "Third", cy())
		// a reply writes its cause and follows, and lists nowhere: it is chat, not a notice
		assert.deepStrictEqual([inboxOf(made, BEN).entries, inboxOf(made, ADA).entries], [[], []])
		assert.isTrue(made.notices.following(BEN, "issue", "t"))
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "t"), 2)
		assert.strictEqual(made.notices.unreadIn(ADA, "issue", "t"), 2)
	})

	it("an unfollow stands until the person posts there again, and a mention still reaches them", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "First", ben())
		made.notices.follow("issue", "t", false, ben())
		say(made, "m2", "t", "Hello", ada())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		say(made, "m3", "t", "Ping @ben@example.com", ada())
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.reason, "mention")
		say(made, "m4", "t", "Back", ben())
		assert.isTrue(made.notices.following(BEN, "issue", "t"))
	})

	it("a table's row is unfollowed as an issue is: its comments stop telling", () => {
		const made = board()
		made.tables.create({ id: "tb", title: "Crew" }, ada(), key())
		made.tables.addRow({ id: "r", table: "tb", cells: {} }, ada(), key())
		made.messages.post({ id: "m1", homeType: "row", home: "r", body: "First" }, ben(), key())
		assert.isTrue(made.notices.following(BEN, "row", "r"))
		made.notices.follow("row", "r", false, ben())
		assert.isFalse(made.notices.following(BEN, "row", "r"))
		made.messages.post({ id: "m2", homeType: "row", home: "r", body: "Hello" }, ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
	})

	it("read, unread and done: the row is listed whatever its state, and done comes back at a new cause", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "@ben@example.com one", ada())
		const id = inboxOf(made, BEN).entries[0]?.id ?? 0
		made.notices.mark(id, "read", ben(5000))
		// read or not, the row is there: nothing counts by read state any more
		assert.strictEqual(inboxOf(made, BEN).unread.all, 1)
		made.notices.mark(id, "unread", ben(6000))
		assert.strictEqual(inboxOf(made, BEN).unread.mention, 1)
		assert.strictEqual(inboxOf(made, BEN).unread.all, 1)
		made.notices.mark(id, "done", ben(7000))
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		say(made, "m2", "t", "@ben@example.com two", ada())
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.state, "unread")
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.id, id)
	})

	it("only reads the cause that was open, even when a newer one has the same time", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "@ben@example.com one", ada(2000))
		const [first] = inboxOf(made, BEN).entries
		assert.isDefined(first)
		say(made, "m2", "t", "@ben@example.com two", ada(2000))
		made.notices.mark(first.id, "read", ben(3000), undefined, first.cause)
		const [now] = inboxOf(made, BEN).entries
		assert.isDefined(now)
		assert.strictEqual(now.state, "unread")
		assert.strictEqual(now.count, 2)
		assert.strictEqual(now.at, first.at)
		made.notices.mark(now.id, "read", ben(4000), undefined, now.cause)
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.count, 0)
		made.notices.mark(now.id, "done", ben(5000))
		made.notices.mark(now.id, "read", ben(6000), undefined, now.cause)
		assert.isEmpty(inboxOf(made, BEN).entries)
		made.notices.mark(now.id, "read", ben(7000))
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.state, "read")
	})

	it("counts what happened since its person last read it: what they read is not new", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "@ben@example.com one", ada(1000))
		say(made, "m2", "t", "@ben@example.com two", ada(2000))
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.count, 2)
		const id = inboxOf(made, BEN).entries[0]?.id ?? 0
		made.notices.mark(id, "read", ben(3000))
		made.issues.edit("t", "assignee", null, BEN, ada(4000), key())
		const [notice] = inboxOf(made, BEN).entries
		assert.strictEqual(notice?.state, "unread")
		assert.strictEqual(notice?.count, 1)
	})

	it("a notice is its person's: someone else's is not found, and a bot may not mark one", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "@ben@example.com one", ada())
		const id = inboxOf(made, BEN).entries[0]?.id ?? 0
		assert.strictEqual(
			tagOf(() => made.notices.mark(id, "done", cy())),
			"NotFound",
		)
		assert.strictEqual(
			tagOf(() => made.notices.follow("issue", "t", true, adasClaude)),
			"PeopleOnly",
		)
	})

	it("read marks only move forward, and a thread's unread count is others' live messages after it", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "One", ada(100))
		say(made, "m2", "t", "Two", ben(200))
		say(made, "m3", "t", "Three", ada(300))
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "t"), 2)
		made.notices.seen("issue", "t", ben(250))
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "t"), 1)
		made.notices.seen("issue", "t", ben(50))
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "t"), 1)
		made.messages.edit("m3", "archived", false, true, ada(), key())
		assert.strictEqual(made.notices.unreadIn(BEN, "issue", "t"), 0)
	})

	it("a project's creator and lead follow it, and only the lead is told, as added", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, ada(), key())
		made.projects.edit("p", "lead", null, BEN, ada(), key())
		made.projects.edit("p", "status", "backlog", "started", cy(), key())
		// made its lead is the one row: the status change writes a cause that lists nowhere
		assert.deepStrictEqual(
			inboxOf(made, BEN).entries.map((entry) => [
				entry.reason,
				entry.count,
				entry.message,
				entry.excerpt,
			]),
			[["added", 1, null, null]],
		)
		// its creator follows it too, and hears nothing of the status change
		assert.isTrue(made.notices.following(ADA, "project", "p"))
		assert.deepStrictEqual(inboxOf(made, ADA).entries, [])
	})

	// KIR-666: a person put in a project follows it, as its lead does, but no change to it tells them
	it("a project's member follows it, and no change to it tells them", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, ada(), key())
		made.projects.edit("p", "members", null, BEN, ada(), key())
		// put in, they follow it: and no notice is theirs at all
		assert.isTrue(made.notices.following(BEN, "project", "p"))
		made.projects.edit("p", "status", "backlog", "started", cy(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		// and one who was in it already is not made to follow again by another's coming in
		made.notices.follow("project", "p", false, ben())
		made.projects.edit("p", "members", BEN, `${BEN} ${CY}`, ada(), key())
		made.projects.edit("p", "status", "started", "paused", ada(), key())
		assert.isFalse(made.notices.following(BEN, "project", "p"))
		assert.isTrue(made.notices.following(CY, "project", "p"))
		assert.deepStrictEqual([inboxOf(made, BEN).entries, inboxOf(made, CY).entries], [[], []])
	})

	// KIR-666: only a new lead is told, said once as "added"; members hear nothing at all
	it("being made a project's lead tells the person, and taking them out takes it back", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, ada(), key())
		made.projects.edit("p", "lead", null, BEN, ada(), key())
		made.projects.edit("p", "members", null, CY, ada(), key())
		assert.deepStrictEqual(
			[inboxOf(made, BEN).entries, inboxOf(made, CY).entries].map((entries) =>
				entries.map((entry) => [entry.reason, entry.by]),
			),
			[[["added", ADA]], []],
		)
		// nobody is told of putting themselves in
		made.projects.edit("p", "members", CY, `${CY} ${ADA}`, ada(), key())
		assert.deepStrictEqual(inboxOf(made, ADA).entries, [])
		// no longer its lead: it is no news any more
		made.projects.edit("p", "lead", BEN, ADA, ada(), key())
		assert.deepStrictEqual([inboxOf(made, BEN).entries, inboxOf(made, CY).entries], [[], []])
	})

	it("an issue taken from its assignee by someone else lists nothing for them, and giving it back tells them again", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		made.notices.mark(inboxOf(made, BEN).entries[0]?.id ?? 0, "done", ben())
		// by themselves: nothing
		made.issues.edit("t", "assignee", BEN, null, ben(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		made.notices.mark(inboxOf(made, BEN).entries[0]?.id ?? 0, "done", ben())
		// taken from them by someone else: no row says so (it writes, and lists nowhere)
		made.issues.edit("t", "assignee", BEN, CY, ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		assert.deepStrictEqual(
			inboxOf(made, CY).entries.map((entry) => entry.reason),
			["assigned"],
		)
		// it is theirs again: assigned, as before
		made.issues.edit("t", "assignee", CY, BEN, ada(), key())
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.reason, "assigned")
	})

	it("the last open issue of a project done lists nothing for its lead", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch", lead: BEN }, ada(), key())
		made.issues.file({ id: "a", title: "A", project: "p", status: "todo" }, ada(), key())
		made.issues.file({ id: "b", title: "B", project: "p", status: "todo" }, ada(), key())
		made.issues.edit("a", "status", "todo", "done", ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		made.issues.edit("b", "status", "todo", "done", ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
	})

	it("an issue's status change lists nothing for who follows it, nor for its lead", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch", lead: CY }, ada(), key())
		made.issues.file(
			{ id: "t", title: "Fix", project: "p", status: "todo", assignee: BEN },
			ada(),
			key(),
		)
		made.issues.edit("t", "status", "todo", "in_progress", ben(), key())
		// the filer follows the issue, the lead the project: no row for either
		assert.deepStrictEqual([inboxOf(made, ADA).entries, inboxOf(made, CY).entries], [[], []])
		assert.isTrue(made.notices.following(ADA, "issue", "t"))
		assert.isTrue(made.notices.following(CY, "project", "p"))
		// the assignee still has the one row of their assignment
		assert.deepStrictEqual(
			inboxOf(made, BEN).entries.map((entry) => entry.reason),
			["assigned"],
		)
	})

	it("a status change tells nobody: not the one who made it, not who follows, not a bot's person", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix", status: "todo" }, ada(), key())
		made.notices.follow("issue", "t", true, ben())
		// Ada files and follows it; her own change tells her nothing, and Ben nothing either
		made.issues.edit("t", "status", "todo", "in_progress", ada(), key())
		assert.deepStrictEqual([inboxOf(made, ADA).entries, inboxOf(made, BEN).entries], [[], []])
		// a bot acting for Ada is Ada: still nothing
		made.issues.edit("t", "status", "in_progress", "in_review", adasClaude, key())
		assert.deepStrictEqual([inboxOf(made, ADA).entries, inboxOf(made, BEN).entries], [[], []])
		assert.isTrue(made.notices.following(BEN, "issue", "t"))
	})

	it("several status changes while unread leave the one row they sit on, reading the newest kept cause", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix", status: "todo" }, ada(), key())
		say(made, "m", "t", `@${ADA} what became of this`, cy())
		made.issues.edit("t", "status", "todo", "in_progress", ben(), key())
		made.issues.edit("t", "status", "in_progress", "in_review", ben(), key())
		made.issues.edit("t", "status", "in_review", "done", ben(), key())
		const { entries, unread } = inboxOf(made, ADA)
		// one row, still the mention's: the status changes list nowhere and count nowhere
		assert.strictEqual(entries.length, 1)
		assert.strictEqual(entries[0]?.state, "unread")
		assert.strictEqual(entries[0]?.count, 1)
		assert.strictEqual(entries[0]?.excerpt, `@${ADA} what became of this`)
		assert.strictEqual(unread.all, 1)
	})

	it("imports tell nobody; an archived subject's notices leave the inbox", () => {
		const made = board()
		made.issues.import(
			{ id: "i", number: 9, title: "Old", filedAt: 5 },
			person(ADA, 1, "import"),
			key(),
		)
		made.issues.edit("i", "assignee", null, BEN, person(ADA, 2, "import"), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		made.issues.edit("t", "archived", false, true, ada(), key())
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
	})

	it("a removed member's work lists nothing for who follows it, nor for the remover", () => {
		const made = board()
		// Cy filed it, so Cy follows it; Ben is assigned; Ada removes Ben
		made.issues.file({ id: "t", title: "Fix", assignee: BEN }, cy(), key())
		made.issues.file({ id: "u", title: "Other", assignee: BEN }, ada(5), key())
		made.projects.create({ id: "p", title: "Launch", lead: BEN }, cy(6), key())
		made.removePerson(BEN, ada(10), key())
		// what Ben had being taken away writes its causes, and lists nowhere
		assert.deepStrictEqual([inboxOf(made, CY).entries, inboxOf(made, ADA).entries], [[], []])
		assert.isTrue(made.notices.following(CY, "issue", "t"))
		// once someone has the issue again, it goes on as any issue does
		made.issues.edit("t", "assignee", null, ADA, ada(11), key())
		assert.deepStrictEqual(inboxOf(made, CY).entries, [])
		// an ordinary unassignment lists nothing either
		made.issues.edit("t", "assignee", ADA, null, ada(12), key())
		assert.deepStrictEqual(inboxOf(made, CY).entries, [])
	})

	it("an assignment changed away lists nothing; its undo notifies like any change", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		made.issues.edit("t", "assignee", BEN, CY, ada(), key())
		// the assignment is withdrawn from Ben, and no row says so; Cy has the assignment
		assert.deepStrictEqual(inboxOf(made, BEN).entries, [])
		assert.strictEqual(inboxOf(made, CY).entries[0]?.reason, "assigned")
		const line = made.history("issue", "t").at(-1)
		made.undo(line?.seq ?? 0, ada(), key())
		// the undo takes it from Cy as any change does: no row for her, and Ben has it again
		assert.deepStrictEqual(inboxOf(made, CY).entries, [])
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.reason, "assigned")
		assert.strictEqual(inboxOf(made, BEN).entries[0]?.count, 1)
	})

	it("an assignment kira itself or an import changes away withdraws too, and tells nobody", () => {
		for (const door of ["system", "import"] as const) {
			const made = board()
			made.issues.file({ id: "t", title: "Fix" }, ada(), key())
			made.issues.edit("t", "assignee", null, BEN, ada(), key())
			made.issues.edit("t", "assignee", BEN, CY, person(ADA, 2, door), key())
			assert.deepStrictEqual(inboxOf(made, BEN).entries, [], door)
			assert.deepStrictEqual(inboxOf(made, CY).entries, [], door)
		}
	})

	it("an issue's filer and assignee follow it: a comment there lists nothing for them", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix", assignee: CY }, ada(), key())
		assert.strictEqual(inboxOf(made, CY).entries[0]?.reason, "assigned")
		say(made, "m", "t", "Looked at it", ben())
		// the filer follows it, and the reply is chat: no row, and none added to Cy's
		assert.deepStrictEqual(inboxOf(made, ADA).entries, [])
		assert.isTrue(made.notices.following(ADA, "issue", "t"))
		assert.strictEqual(inboxOf(made, CY).entries[0]?.count, 1)
		made.issues.import(
			{ id: "i", number: 9, title: "Old", filedAt: 5 },
			person(ADA, 1, "import"),
			key(),
		)
		assert.isFalse(made.notices.following(ADA, "issue", "i"))
	})

	it("naming a person in a doc's text tells them once for a sitting, and never the writer", () => {
		const made = board()
		const inbox = (who: string) =>
			made.notices.inbox(who).entries.map((entry) => [entry.subject, entry.reason, entry.count])
		// made with a name in it: Ben hears; Ada, who wrote it, does not, though she is named
		made.docs.create(
			{ id: "d", title: "Plan", text: "Ask @ben@example.com and @ada@example.com.\n" },
			ada(1000),
			key(),
		)
		assert.deepStrictEqual(inbox(BEN), [["d", "mention", 1]])
		assert.deepStrictEqual(inbox(ADA), [])
		// saved again in the same sitting with the name still there, and with Cy added by name
		const save = (text: string, actor: Actor) =>
			made.docs.save("d", made.docs.get("d")?.body ?? "", text, actor, key())
		save("Ask @ben@example.com and @ada@example.com, soon.\n", ada(2000))
		assert.deepStrictEqual(inbox(BEN), [["d", "mention", 1]])
		save("Ask @ben@example.com, @ada@example.com and @Cy, soon.\n", ada(3000))
		assert.deepStrictEqual(inbox(CY), [["d", "mention", 1]])
		assert.deepStrictEqual(inbox(BEN), [["d", "mention", 1]])
		// the sitting goes on without a new name: Cy's notice is still there
		save("Ask @ben@example.com, @ada@example.com and @Cy, soon. More.\n", ada(3500))
		assert.deepStrictEqual(inbox(CY), [["d", "mention", 1]])
		// taken out and put back within the sitting: still told once for that line
		save("Ask @ben@example.com and @ada@example.com, soon.\n", ada(4000))
		save("Ask @ben@example.com, @ada@example.com and @Cy, soon.\n", ada(5000))
		assert.deepStrictEqual(inbox(CY), [["d", "mention", 1]])
		// Ada's bot adds a block that names Ada and Cy in a doc of its own: her own bot does not tell
		// her; Cy hears of that doc too
		made.docs.create({ id: "f", title: "Notes", text: "First.\n" }, adasClaude, key())
		const read = made.docs.editBody("f", 0, [], adasClaude, key())
		made.docs.editBlocks(
			"f",
			[
				{
					_tag: "Insert",
					markdown: "Thanks @ada@example.com and @cy@example.com.",
					after: read.items.at(-1)?.id ?? null,
				},
			],
			adasClaude,
			key(),
		)
		assert.deepStrictEqual(inbox(ADA), [])
		assert.deepStrictEqual(inbox(CY), [
			["d", "mention", 1],
			["f", "mention", 1],
		])
		// Ben names Ada himself: now she hears
		made.docs.create({ id: "g", title: "Ben's", text: "@Ada, see this.\n" }, ben(7000), key())
		assert.deepStrictEqual(inbox(ADA), [["g", "mention", 1]])
		// brought in from elsewhere, a doc tells nobody
		made.docs.create(
			{ id: "e", title: "Old", text: "By @cy@example.com.\n" },
			{ ...ada(9_100_000), door: "import" },
			key(),
		)
		assert.strictEqual(inbox(CY).length, 2)
	})

	// SEEN: a doc that named Sam told him "first mentioned you" and nothing more, where a comment
	// quotes what was said: he could not tell what it asked of him without reading the whole doc
	it("a doc's notice quotes the line that names the person, as it reads after the sitting's last save", () => {
		const made = board()
		const said = (who: string) => made.notices.inbox(who).entries.map((entry) => entry.excerpt)
		made.docs.create({ id: "d", title: "Plan", text: "Intro.\n" }, ada(1000), key())
		const save = (text: string, at: number) =>
			made.docs.save("d", made.docs.get("d")?.body ?? "", text, ada(at), key())
		// saved half way through the sentence, then finished in the same sitting
		save("Intro.\n\n- [ ] hey @ben@example.com\n", 2000)
		assert.deepStrictEqual(said(BEN), ["hey @ben@example.com"])
		save("Intro.\n\n- [ ] hey @ben@example.com, please read this\n", 3000)
		assert.deepStrictEqual(said(BEN), ["hey @ben@example.com, please read this"])
		// another named further down hears their own line
		save("Intro.\n\n- [ ] hey @ben@example.com, please read this\n\n## Ask @Cy\n", 4000)
		assert.deepStrictEqual(said(CY), ["Ask @Cy"])
		assert.deepStrictEqual(said(BEN), ["hey @ben@example.com, please read this"])
	})

	it("a backup carries notices, follows and read marks", () => {
		const from = memory()
		const made = board(from)
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "t", "@ben@example.com hi", ada())
		made.notices.seen("issue", "t", ben(9000))
		const into = memory()
		const copy = makeBoard(into)
		restore(into, backup(from))
		assert.deepStrictEqual(inboxOf(copy, BEN), inboxOf(made, BEN))
		assert.isTrue(copy.notices.following(ADA, "issue", "t"))
	})

	it("costs: filing an issue reads nothing more, and a post with 50 followers stays cheap", () => {
		const sql = memory()
		const made = makeBoard(sql)
		for (let index = 0; index < 51; index++) {
			// the first starts the workspace; they invite the rest
			if (index > 0) {
				made.people.invite(`p${index}@example.com`, person("p0@example.com", 1))
			}
			made.people.join(`p${index}@example.com`, `P${index}`, person(`p${index}@example.com`, 1))
		}
		const filing = timed(() => {
			for (let index = 0; index < 1000; index++) {
				made.issues.file(
					{ id: `t${index}`, title: `Issue ${index}` },
					person("p0@example.com", 2),
					key(),
				)
			}
		})
		for (let index = 1; index < 51; index++) {
			say(made, `f${index}`, "t0", "Following", person(`p${index}@example.com`, 3))
		}
		const posting = timed(() => {
			for (let index = 0; index < 100; index++) {
				say(made, `x${index}`, "t0", `Post ${index}`, person("p0@example.com", 4))
			}
		})
		// loose budgets for a slow machine; the PR gives the measured figures
		assert.isBelow(filing / 1000, 2)
		assert.isBelow(posting / 100, 10)
		// the followers hear the posts as chat: no inbox row of it
		assert.deepStrictEqual(made.notices.inbox("p1@example.com").entries, [])
	})
})

it("hides mentions in nested docs and table rows until their folder is restored", () => {
	const { docs, messages, tables, notices } = board()
	docs.create({ id: "root", title: "Root" }, ada(10), key())
	docs.create({ id: "page", title: "Page", home: "doc:root" }, ada(11), key())
	tables.create({ id: "tasks", title: "Tasks", doc: "page" }, ada(12), key())
	tables.addField("tasks", { id: "name", name: "Name", kind: "text" }, ada(13), key())
	tables.addRow({ id: "task", table: "tasks", cells: { name: "Test" } }, ada(14), key())
	messages.post({ id: "one", homeType: "doc", home: "page", body: "Ask @Ben" }, ada(15), key())
	messages.post({ id: "two", homeType: "row", home: "task", body: "Ask @Ben" }, ada(16), key())
	const count = () => notices.inbox(BEN).entries.length
	assert.strictEqual(count(), 2)
	docs.edit("root", "archived", false, true, ada(17), key())
	assert.strictEqual(count(), 0)
	docs.edit("root", "archived", true, false, ada(18), key())
	assert.strictEqual(count(), 2)
	tables.edit("tasks", "archived", false, true, ada(19), key())
	assert.strictEqual(count(), 1)
})
