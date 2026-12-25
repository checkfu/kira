import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { STANDS_NOW, TOLD_WORDS } from "../src/CodeTold.ts"
import { makeBoard } from "../src/Board.ts"
import { inboxAsks, inboxAsksSql, inboxKeeps, inboxKeepsSql } from "../src/InboxRules.ts"
import type { CauseFacts } from "../src/InboxRules.ts"
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import type { Actor } from "../src/Values.ts"
const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CY = "cy@example.com"
const BOT = `agent_${"b".repeat(32)}`
const ada = (at = 1000): Actor => person(ADA, at)
const ben = (at = 1000): Actor => person(BEN, at)
const cy = (at = 1000): Actor => person(CY, at)
const adasClaude: Actor = { by: "agent_claude", kind: "agent", for: ADA, door: "mcp", at: 2000 }
const key = (() => {
	let keys = 0
	return () => `k${++keys}`
})()

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BEN, person(ADA, 1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.people.invite(CY, person(ADA, 1))
	made.people.join(CY, "Cy", person(CY, 1))
	return made
}

const say = (
	made: ReturnType<typeof board>,
	id: string,
	homeType: "issue" | "doc" | "channel",
	home: string,
	body: string,
	actor: Actor,
) => made.messages.post({ id, homeType, home, body }, actor, key())

/** Ada's hosted session, with its run, able to stand some way. */
const hosted = () => {
	const made = board()
	made.code.host({ id: "h1", title: "Fix login", prompt: "Fix it", model: "sonnet" }, ada(1), "k-h")
	made.code.attach("h1", "run_1", ada(2), "k-a")
	return made
}

/** Ada's bot Claude, on the host, able to tell Ben of its own doings. */
const botsOf = () => {
	const made = board()
	made.hosted.make({ id: BOT, name: "Claude", emoji: "🤖", instructions: "" }, ada(2), null)
	return made
}

describe("what the inbox holds", () => {
	it("decides the same in words and in SQL, for every kind of cause", () => {
		const kept: ReadonlyArray<CauseFacts> = [
			{ subjectType: "issue", reason: "mention", sourceType: "message", why: null, key: null },
			{ subjectType: "doc", reason: "mention", sourceType: "doc", why: null, key: null },
			{ subjectType: "issue", reason: "assigned", sourceType: "issue", why: null, key: null },
			{ subjectType: "project", reason: "added", sourceType: "project", why: null, key: null },
			{ subjectType: "error", reason: "regressed", sourceType: "error", why: null, key: null },
			{ subjectType: "doc", reason: "suggested", sourceType: "suggestion", why: null, key: null },
			{
				subjectType: "automation",
				reason: "automation_offered",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "automation_off",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "triggers_dropped",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{ subjectType: "bot", reason: "bot_said", sourceType: "bot_task", why: null, key: "bt:1" },
			{
				subjectType: "bot",
				reason: "bot_said",
				sourceType: "bot_limit",
				why: null,
				key: "bot_budget:b:2026-12:100:Reached",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.needs_you,
				key: "code:h1:needs_you:1",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.at_limit,
				key: "code:h1:at_limit:1",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.no_price,
				key: "code:h1:no_price:1",
			},
		]
		const leftOut: ReadonlyArray<CauseFacts> = [
			{ subjectType: "channel", reason: "mention", sourceType: "message", why: null, key: null },
			{ subjectType: "channel", reason: "direct", sourceType: "message", why: null, key: null },
			{ subjectType: "channel", reason: "reply", sourceType: "message", why: null, key: null },
			{ subjectType: "issue", reason: "reply", sourceType: "message", why: null, key: null },
			{ subjectType: "issue", reason: "status", sourceType: "issue", why: "done", key: null },
			{
				subjectType: "project",
				reason: "status",
				sourceType: "project",
				why: "started",
				key: null,
			},
			{ subjectType: "project", reason: "lead", sourceType: "issue", why: null, key: null },
			{ subjectType: "issue", reason: "unassigned", sourceType: "issue", why: null, key: null },
			{ subjectType: "issue", reason: "taken_off", sourceType: "issue", why: null, key: null },
			{
				subjectType: "automation",
				reason: "run_done",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "run_failed",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "run_over_budget",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "run_waiting_long",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{
				subjectType: "automation",
				reason: "automation_taken",
				sourceType: "automation",
				why: null,
				key: null,
			},
			{ subjectType: "bot", reason: "bot_said", sourceType: "bot_chat", why: null, key: "bc:1" },
			{ subjectType: "bot", reason: "bot_said", sourceType: "bot_left", why: null, key: "bl:1" },
			{
				subjectType: "bot",
				reason: "bot_said",
				sourceType: "bot_limit",
				why: null,
				key: "bot_budget:b:2026-12:100:Near",
			},
			{
				subjectType: "bot",
				reason: "bot_said",
				sourceType: "bot_limit",
				why: null,
				key: "limit_unsent:agent_x:9000",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.ready,
				key: "code:h1:ready:1",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.finished,
				key: "code:h1:finished:1",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.timed_out,
				key: "code:h1:timed_out:1",
			},
			{
				subjectType: "code_session",
				reason: "session",
				sourceType: "code_stands",
				why: TOLD_WORDS.closed_waiting,
				key: "code:h1:closed_waiting:1",
			},
			{ subjectType: "issue", reason: "something_new", sourceType: "issue", why: null, key: null },
		]
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		const askRow = Schema.Struct({ keeps: Schema.Int, asks: Schema.Int })
		for (const [index, facts] of [...kept, ...leftOut].entries()) {
			sql.run(
				"INSERT INTO notices (id, person, subject_type, subject, state) VALUES (?, ?, ?, ?, 'unread')",
				index + 1,
				ADA,
				facts.subjectType,
				`s${index}`,
			)
			sql.run(
				"INSERT INTO notice_causes (notice, seq, reason, source_type, source, live, why, at, key) VALUES (?, ?, ?, ?, 's', 1, ?, 1, ?)",
				index + 1,
				index + 1,
				facts.reason,
				facts.sourceType,
				facts.why,
				facts.key,
			)
			const [found] = rows(
				sql,
				askRow,
				`SELECT ${inboxKeepsSql("n", "c")} AS keeps, ${inboxAsksSql("n", "c")} AS asks
				FROM notices AS n JOIN notice_causes AS c ON c.notice = n.id WHERE n.id = ?`,
				index + 1,
			)
			assert.strictEqual(
				found?.keeps === 1,
				inboxKeeps(facts),
				`keep disagrees for ${facts.subjectType}/${facts.reason}/${facts.sourceType}/${facts.key}`,
			)
			assert.strictEqual(
				found?.asks === 1,
				inboxKeeps(facts) && inboxAsks(facts),
				`asks disagree for ${facts.subjectType}/${facts.reason}/${facts.sourceType}/${facts.key}`,
			)
		}
	})

	it("lists a mention of someone in an issue's thread", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m", "issue", "t", `@${BEN} can you look?`, ada())
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.reason, "mention")
	})

	it("lists a mention of someone on a doc", () => {
		const made = board()
		made.docs.create({ id: "f", title: "Plan" }, ada(), key())
		say(made, "m", "doc", "f", `@${BEN} can you read this?`, ada())
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map((entry) => [entry.subjectType, entry.reason]),
			[["doc", "mention"]],
		)
	})

	it("lists being assigned an issue", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.reason, "assigned")
	})

	it("lists that an automation turned itself off", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Nightly" }, ada(), key())
		made.notices.fromAutomation(
			{
				person: BEN,
				automation: "a1",
				reason: "automation_off",
				why: "It was archived.",
				key: "ka1",
			},
			4000,
		)
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.reason, "automation_off")
	})

	it("lists that an automation let its triggers go", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Nightly" }, ada(), key())
		made.notices.fromAutomation(
			{
				person: BEN,
				automation: "a1",
				reason: "triggers_dropped",
				why: "Its triggers went past keeping.",
				key: "ka2",
			},
			4000,
		)
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.reason, "triggers_dropped")
	})

	it("lists a bot task that stopped by itself, and its limit reached, and not what nears", () => {
		const made = botsOf()
		const OTHER = `agent_${"c".repeat(32)}`
		made.hosted.make({ id: OTHER, name: "Other", emoji: "🐙", instructions: "" }, ada(2), null)
		made.notices.fromBotTask(
			{ person: BEN, bot: BOT, task: "task1", said: "Its task stopped.", key: "kb1" },
			4000,
		)
		made.notices.fromBotLimit(
			{
				person: BEN,
				bot: OTHER,
				said: "Reached its monthly limit.",
				key: `bot_budget:${OTHER}:2026-12:100:Reached`,
			},
			5000,
		)
		made.notices.fromBotLimit(
			{
				person: BEN,
				bot: OTHER,
				said: "Nears its monthly limit.",
				key: `bot_budget:${OTHER}:2026-12:100:Near`,
			},
			6000,
		)
		made.notices.fromBotLimit(
			{ person: BEN, bot: OTHER, said: "The service failed.", key: "limit_unsent:agent_x:7000" },
			7000,
		)
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map((entry) => [entry.by, entry.excerpt]),
			[
				[BOT, "Its task stopped."],
				[OTHER, "Reached its monthly limit."],
			],
		)
	})

	it("lists a session that waits on its person, and not one at rest or over", () => {
		const made = hosted()
		made.code.stood("h1", "working", 100)
		made.code.stood("h1", "waiting", 200)
		made.code.stood("h1", "idle", 300)
		made.code.finished("h1", 400, "finished")
		assert.deepStrictEqual(
			made.notices.inbox(ADA).entries.map((entry) => [entry.excerpt, entry.asks]),
			[[STANDS_NOW.ended, true]],
		)
	})

	it("lists a suggestion to the person who decides it, and not to a doc follower", () => {
		const made = board()
		made.docs.create({ id: "d", title: "Plan", text: "Ship it." }, ada(), key())
		made.notices.follow("doc", "d", true, ben())
		const block = made.docs.blocks("d")[0]?.id ?? ""
		made.suggestions.suggest(
			{
				id: "s",
				doc: "d",
				summary: "Sooner",
				edits: [{ _tag: "Replace", block, markdown: "Ship it now." }],
			},
			adasClaude,
		)
		assert.deepStrictEqual(
			made.notices.inbox(ADA).entries.map((entry) => [entry.reason, entry.asks]),
			[["suggested", true]],
		)
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list a direct message, though chat keeps its counts", () => {
		const made = board()
		made.channels.start({ id: "dm1", with: [BEN] }, ada(5), key())
		say(made, "m", "channel", "dm1", "Only between us", ada())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list a channel mention, and the channel still counts it", () => {
		const made = board()
		made.channels.create({ id: "c1", title: "general" }, ada(), key())
		say(made, "m", "channel", "c1", `@${BEN} over here`, ada())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		assert.strictEqual(made.channels.list(BEN)[0]?.mentions, 1)
	})

	it("does not list a thread reply in a channel", () => {
		const made = board()
		made.channels.create({ id: "c1", title: "general" }, ada(), key())
		say(made, "m1", "channel", "c1", "Starting a thread", ben())
		say(made, "m2", "channel", "c1", "A reply", ada())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list an issue reply from a follow", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "issue", "t", "First", ben())
		say(made, "m2", "issue", "t", "Second", ada())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		assert.isTrue(made.notices.following(BEN, "issue", "t"))
	})

	it("does not list an issue's status change", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix", status: "todo" }, ada(), key())
		say(made, "m1", "issue", "t", "First", ben(3000))
		made.issues.edit("t", "status", "todo", "done", ada(4000), key())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list a project's status change", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, ada(), key())
		made.notices.follow("project", "p", true, ben())
		made.projects.edit("p", "status", "backlog", "started", ada(), key())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("lists being made a project's lead, and not a member being added", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch" }, ada(), key())
		made.projects.edit("p", "lead", null, BEN, ada(), key())
		made.projects.edit("p", "members", null, CY, ada(2000), key())
		const bens = made.notices.inbox(BEN).entries[0]
		assert.deepStrictEqual([bens?.reason, bens?.subjectType], ["added", "project"])
		assert.deepStrictEqual(made.notices.inbox(CY).entries, [])
		// a member still sees the project under "followed by me"
		assert.isTrue(made.notices.following(CY, "project", "p"))
	})

	it("does not list that a project has nobody leading it", () => {
		const made = board()
		made.projects.create({ id: "p", title: "Launch", lead: BEN }, ada(), key())
		made.notices.follow("project", "p", true, cy())
		made.people.remove(BEN, ada())
		made.projects.edit("p", "lead", BEN, null, ada(), key())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list being taken off an issue", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.edit("t", "assignee", null, BEN, ada(), key())
		made.notices.mark(made.notices.inbox(BEN).entries[0]?.id ?? 0, "done", ben())
		made.issues.edit("t", "assignee", BEN, CY, ada(), key())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		assert.strictEqual(made.notices.inbox(CY).entries[0]?.reason, "assigned")
	})

	it("does not list what an automation's run did, nor that it was taken over", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Nightly" }, ada(), key())
		for (const [index, reason] of [
			"run_done" as const,
			"run_failed" as const,
			"run_over_budget" as const,
			"run_waiting_long" as const,
			"automation_taken" as const,
		].entries()) {
			made.notices.fromAutomation(
				{ person: BEN, automation: "a1", reason, why: "It says why in words.", key: `kr${index}` },
				4000 + index,
			)
		}
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list what a bot answered on its own, nor what a limit left waiting", () => {
		const made = botsOf()
		made.notices.fromBot(
			{ person: BEN, bot: BOT, chat: "chat1", said: "Here is what I found.", key: "kc1" },
			4000,
		)
		made.notices.fromBotLeft(
			{ person: BEN, bot: BOT, said: "What was written still waits.", key: "kl1" },
			5000,
		)
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("lists that a bot no longer reads a person's chat app, until it does again", () => {
		const made = botsOf()
		made.notices.fromBotLink(
			{ person: BEN, bot: BOT, link: "inc_1", said: "It reached its limit.", key: "kr1" },
			5000,
		)
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map(({ excerpt, path }) => [excerpt, path]),
			[["It reached its limit.", `/bots/yours/${BOT}/settings#chat-app`]],
		)
		made.notices.botLinkPast("inc_1")
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
	})

	it("does not list a session at rest, finished, or over another way", () => {
		const made = hosted()
		made.code.stood("h1", "idle", 100)
		made.code.finished("h1", 200, "finished")
		assert.deepStrictEqual(made.notices.inbox(ADA).entries, [])
	})

	it("lists each new kind a row may be, oldest first", () => {
		const made = botsOf()
		made.automations.create({ id: "a1", title: "Nightly" }, ada(), key())
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m", "issue", "t", `@${BEN} first`, ada(1000))
		made.issues.edit("t", "assignee", null, BEN, ada(2000), key())
		made.notices.fromAutomation(
			{
				person: BEN,
				automation: "a1",
				reason: "automation_off",
				why: "It was archived.",
				key: "ka9",
			},
			3000,
		)
		made.notices.fromBotTask(
			{ person: BEN, bot: BOT, task: "task1", said: "Its task stopped.", key: "kb9" },
			4000,
		)
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map((entry) => [entry.reason, entry.reasons]),
			[
				["mention", ["mention", "assigned"]],
				["automation_off", ["automation_off"]],
				["bot_said", ["bot_said"]],
			],
		)
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.asks, false)
	})

	it("says which rows are questions: they stand until answered", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "Nightly" }, ada(), key())
		made.docs.create({ id: "d", title: "Plan", text: "Ship it." }, ada(), key())
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.notices.fromAutomation(
			{
				person: BEN,
				automation: "a1",
				reason: "automation_offered",
				why: "Ada asks you to take it over.",
				key: "kq1",
			},
			1000,
		)
		const block = made.docs.blocks("d")[0]?.id ?? ""
		made.suggestions.suggest(
			{
				id: "s",
				doc: "d",
				summary: "Sooner",
				edits: [{ _tag: "Replace", block, markdown: "Ship it now." }],
			},
			adasClaude,
		)
		say(made, "m", "issue", "t", `@${BEN} a word?`, ada(2000))
		assert.deepStrictEqual(
			made.notices.inbox(BEN).entries.map((entry) => [entry.reason, entry.asks]),
			[
				["automation_offered", true],
				["mention", false],
			],
		)
		// the person the bot suggested for decides it: the question is theirs
		assert.deepStrictEqual(
			made.notices.inbox(ADA).entries.map((entry) => [entry.reason, entry.asks]),
			[["suggested", true]],
		)
	})

	it("brings a Done notice back only for what the inbox holds", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix", status: "todo" }, ada(), key())
		say(made, "m1", "issue", "t", `@${BEN} one`, ada())
		const id = made.notices.inbox(BEN).entries[0]?.id ?? 0
		made.notices.mark(id, "done", ben(5000))
		// a status change on the same issue: the notice stays Done
		made.notices.follow("issue", "t", true, ben())
		made.issues.edit("t", "status", "todo", "done", ada(6000), key())
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		// a new mention brings it back
		say(made, "m2", "issue", "t", `@${BEN} two`, ada(7000))
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.state, "unread")
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.id, id)
	})

	it("wakes a bot's Done notice for a task that stopped, not for what it said", () => {
		const made = botsOf()
		made.notices.fromBotTask(
			{ person: BEN, bot: BOT, task: "task1", said: "Its task stopped.", key: "kd1" },
			4000,
		)
		const id = made.notices.inbox(BEN).entries[0]?.id ?? 0
		made.notices.mark(id, "done", ben(5000))
		made.notices.fromBot(
			{ person: BEN, bot: BOT, chat: "chat1", said: "Here is what I found.", key: "kd2" },
			6000,
		)
		assert.deepStrictEqual(made.notices.inbox(BEN).entries, [])
		made.notices.fromBotTask(
			{ person: BEN, bot: BOT, task: "task2", said: "Its task stopped again.", key: "kd3" },
			7000,
		)
		assert.strictEqual(made.notices.inbox(BEN).entries[0]?.state, "unread")
	})

	it("lists a notice asleep as it is: the inbox has no sleep", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		say(made, "m1", "issue", "t", `@${BEN} one`, ada())
		const id = made.notices.inbox(BEN).entries[0]?.id ?? 0
		made.notices.mark(id, "unread", ben(500), 5000)
		const listed = made.notices.inbox(BEN).entries[0]
		assert.strictEqual(listed?.snoozedUntil, 5000)
		assert.strictEqual(listed?.reason, "mention")
	})

	it("keeps what a person read aside, unless it is a question: the old lists' migration", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.people.invite(BEN, person(ADA, 1))
		made.people.join(BEN, "Ben", person(BEN, 1))
		made.issues.file({ id: "t", title: "Fix", status: "todo" }, ada(), key())
		made.issues.file({ id: "u", title: "Other", status: "todo" }, ada(), key())
		made.hosted.make({ id: BOT, name: "Max", emoji: "🦊", instructions: "" }, ada(2), null)
		made.code.host(
			{ id: "h1", title: "Fix login", prompt: "Fix it", model: "sonnet" },
			ada(3),
			"k-h",
		)
		made.code.attach("h1", "run_1", ada(4), "k-a")
		say(made, "m1", "issue", "t", `@${BEN} one`, ada())
		say(made, "m2", "issue", "u", `@${BEN} two`, ada(2000))
		made.code.stood("h1", "working", 300)
		made.code.stood("h1", "waiting", 400)
		const listed = made.notices.inbox(BEN)
		const readMention = listed.entries.find((entry) => entry.subject === "t")
		const session = made.notices.inbox(ADA).entries[0]
		made.notices.mark(readMention?.id ?? 0, "read", ben(3000))
		made.notices.mark(session?.id ?? 0, "read", ada(4000))
		// the migration the deployed way: this data could have existed before it ran. It is the
		// one that read aside what a person had read, no longer the last on the list.
		sql.run(MIGRATIONS.find((entry) => entry.includes("UPDATE notices SET state = 'done'")) ?? "")
		const after = made.notices.inbox(BEN)
		assert.deepStrictEqual(
			after.entries.map((entry) => [entry.subject, entry.state]),
			[["u", "unread"]],
		)
		// a question stands until it is answered, read or not
		assert.deepStrictEqual(
			made.notices.inbox(ADA).entries.map((entry) => [entry.excerpt, entry.state]),
			[[TOLD_WORDS.needs_you, "read"]],
		)
		assert.strictEqual(after.entries[0]?.asks, false)
	})

	it("takes the newest two hundred, and says how many there are", () => {
		const made = board()
		for (let n = 1; n <= 201; n++) {
			made.issues.file({ id: `t${n}`, title: `Fix ${n}`, status: "todo" }, ada(), key())
			say(made, `m${n}`, "issue", `t${n}`, `@${BEN} number ${n}`, ada(n + 1000))
		}
		const inbox = made.notices.inbox(BEN)
		assert.strictEqual(inbox.unread.all, 201)
		assert.strictEqual(inbox.entries.length, 200)
		// oldest first, of the newest two hundred: the very first notice is not in it
		assert.strictEqual(inbox.entries[0]?.excerpt, "@ben@example.com number 2")
		assert.strictEqual(inbox.entries.at(-1)?.excerpt, "@ben@example.com number 201")
	})

	it("counts the rows there are, however they were read", () => {
		const made = board()
		made.issues.file({ id: "t", title: "Fix" }, ada(), key())
		made.issues.file({ id: "u", title: "Other" }, ada(), key())
		say(made, "m1", "issue", "t", `@${BEN} one`, ada())
		made.issues.edit("u", "assignee", null, BEN, ada(), key())
		const read = made.notices.inbox(BEN).entries.find((entry) => entry.reason === "mention")
		made.notices.mark(read?.id ?? 0, "read", ben(3000))
		const inbox = made.notices.inbox(BEN)
		assert.deepStrictEqual(inbox.unread, { all: 2, mention: 1, assigned: 1, bots: 0 })
	})
})
