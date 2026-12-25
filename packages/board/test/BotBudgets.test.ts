import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { budgetStandingOf, monthOf, nearAt } from "../src/BotBudgets.ts"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { toldTo } from "./Told.ts"

// What a bot costs, and its monthly limit: its person's to set, everyone's to see, and held by the
// agent service, whose last word on it is kept here.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
const AGENT = "agent_host_1"
const FIVE = 5_000_000
/** 2026-12-14, a Monday, 08:00 UTC. */
const MONDAY_8 = Date.UTC(2026, 11, 14, 8, 0)
const NINE = MONDAY_8 + 3_600_000
const DAY = 86_400_000
const ada = (at: number) => person(ADA, at)

const setUp = () => {
	const sql = memory()
	const b = makeBoard(sql)
	b.people.join(ADA, "Ada", ada(1))
	b.people.invite(BOB, ada(1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.hosted.make({ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" }, ada(2), null)
	b.hosted.made(MAX, { agent: AGENT, vault: "vlt_1", keyDigest: "d1" }, 3)
	/** the limit set by Ada, and the service told it, with this much spent */
	const limited = (limit: number, spent: number, at: number) => {
		b.hosted.edit(MAX, { limit }, ada(at))
		b.botBudgets.kept({ bot: MAX, agent: AGENT }, { budget: "bdg_1", limit, spent }, at)
	}
	/** what Ada's inbox says of it: how many times she was told, and the latest in words */
	const told = () =>
		b.notices.inbox(ADA).entries.map(({ count, excerpt, path }) => ({ count, excerpt, path }))
	return { b, limited, sql, told }
}

const tagOf = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "none"
}

describe("how a bot stands to its monthly limit", () => {
	it("is none, being set, within it, near it or at it", () => {
		const told = (spent: number, limit = FIVE) => ({
			limit,
			spent,
			unpriced: false,
			readAt: NINE,
		})
		assert.deepStrictEqual(budgetStandingOf(null, undefined, NINE), { _tag: "None" })
		assert.deepStrictEqual(budgetStandingOf(FIVE, undefined, NINE), {
			_tag: "Setting",
			limit: FIVE,
		})
		// changed, or taken away: the service's last one holds until it is told
		assert.deepStrictEqual(budgetStandingOf(2 * FIVE, told(FIVE), NINE), {
			_tag: "Setting",
			limit: 2 * FIVE,
		})
		assert.deepStrictEqual(budgetStandingOf(null, told(1), NINE), { _tag: "Setting", limit: null })
		const tags = [0, nearAt(FIVE) - 1, nearAt(FIVE), FIVE - 1, FIVE, FIVE + 1].map(
			(spent) => budgetStandingOf(FIVE, told(spent), NINE)._tag,
		)
		assert.deepStrictEqual(tags, ["Within", "Within", "Near", "Near", "Reached", "Reached"])
	})

	it("begins again with the month, in UTC", () => {
		const { from, to } = monthOf(NINE)
		assert.deepStrictEqual([from, to], [Date.UTC(2026, 11, 1), Date.UTC(2027, 0, 1)])
		const told = { limit: FIVE, spent: FIVE, unpriced: false, readAt: NINE }
		assert.strictEqual(budgetStandingOf(FIVE, told, to - 1)._tag, "Reached")
		assert.deepStrictEqual(budgetStandingOf(FIVE, told, to), {
			_tag: "Within",
			limit: FIVE,
			spent: 0,
		})
	})

	it("is stopped too while a request with no price can't be counted, until the month ends", () => {
		const told = { limit: FIVE, spent: 1, unpriced: true, readAt: NINE }
		assert.deepStrictEqual(budgetStandingOf(FIVE, told, NINE), {
			_tag: "Reached",
			limit: FIVE,
			spent: 1,
			why: "unpriced",
		})
		// all of it spent says more
		assert.deepInclude(budgetStandingOf(FIVE, { ...told, spent: FIVE }, NINE), { why: "reached" })
		assert.strictEqual(budgetStandingOf(FIVE, told, monthOf(NINE).to)._tag, "Within")
	})
})

describe("a bot's monthly limit", () => {
	it("is its person's alone to set, with history and Undo, and the service hears of each", () => {
		const { b, limited } = setUp()
		assert.deepStrictEqual(b.botBudgets.untold(NINE, 9), [])
		b.hosted.edit(MAX, { limit: FIVE }, ada(NINE))
		const line = b.line(b.lastLine())
		assert.deepInclude(line, { type: "hosted_bot", field: "spend_limit", was: null, now: FIVE })
		// what the agent is told has not changed
		assert.isFalse(b.hosted.get(MAX)?.behind)
		assert.deepStrictEqual(b.botBudgets.untold(NINE, 9), [
			{ bot: MAX, name: "Max", agent: AGENT, limit: FIVE, less: 0, budget: null },
		])
		limited(FIVE, 0, NINE + 1)
		assert.deepStrictEqual([b.botBudgets.untold(NINE, 9), b.botBudgets.unwanted(9)], [[], []])
		b.undo(line?.seq ?? 0, ada(NINE + 2), "u1")
		assert.deepStrictEqual(b.botBudgets.unwanted(9), [{ bot: MAX, agent: AGENT, budget: "bdg_1" }])
		// not a teammate's, and not the bot's own to raise
		assert.strictEqual(
			tagOf(() => b.hosted.edit(MAX, { limit: FIVE }, person(BOB, NINE))),
			"NotYours",
		)
		assert.strictEqual(
			tagOf(() => b.undo(line?.seq ?? 0, actorOf(ADA, MAX, "mcp", NINE), "u2")),
			"PeopleOnly",
		)
	})

	it("is said once at it, and again for a limit raised since; nearing it takes no row", () => {
		const { b, limited, told } = setUp()
		limited(FIVE, 1, NINE)
		assert.deepStrictEqual(told(), [])
		limited(FIVE, 4_100_000, NINE + 1)
		limited(FIVE, 4_200_000, NINE + 2)
		// near it is said no more: no row while it only nears
		assert.deepStrictEqual(told(), [])
		limited(FIVE, FIVE, NINE + 3)
		limited(FIVE, FIVE, NINE + 4)
		assert.deepStrictEqual(told(), [
			{
				count: 1,
				excerpt:
					"It stopped: it reached its monthly limit of $5.00. Nothing it did is lost. Raise the limit on its page, or it goes on next month.",
				path: `/bots/yours/${MAX}/settings#costs`,
			},
		])
		assert.isTrue(b.botBudgets.stopped(MAX, NINE + 4))
		assert.isFalse(b.botBudgets.stopped(MAX, NINE + 31 * DAY))
	})

	it("says no more that it stopped once the limit is raised, taken away, or a month begins", () => {
		const { b, limited, told } = setUp()
		limited(FIVE, FIVE, NINE)
		assert.strictEqual(told().length, 1)
		limited(4 * FIVE, FIVE, NINE + 1)
		assert.deepStrictEqual(told(), [])
		// near the new one: that takes no row now
		limited(4 * FIVE, nearAt(4 * FIVE), NINE + 2)
		limited(4 * FIVE, nearAt(4 * FIVE) + 1, NINE + 3)
		assert.deepStrictEqual(told(), [])
		limited(4 * FIVE, 0, monthOf(NINE).to + 1)
		assert.deepStrictEqual(told(), [])
		limited(4 * FIVE, 4 * FIVE, monthOf(NINE).to + 2)
		assert.strictEqual(told().length, 1)
		b.botBudgets.dropped({ bot: MAX, agent: AGENT }, monthOf(NINE).to + 3)
		assert.deepStrictEqual(told(), [])
	})

	it("stops its bot after a request with no price, says so once, and a raise lets it go on", () => {
		const { b, told } = setUp()
		const kept = (limit: number, unpriced: boolean, at: number) => {
			b.hosted.edit(MAX, { limit }, ada(at))
			b.botBudgets.kept(
				{ bot: MAX, agent: AGENT },
				{ budget: "bdg_1", limit, spent: 10, unpriced },
				at,
			)
		}
		kept(FIVE, false, NINE)
		assert.isFalse(b.botBudgets.stopped(MAX, NINE))
		kept(FIVE, true, NINE + 1)
		kept(FIVE, true, NINE + 2)
		assert.isTrue(b.botBudgets.stopped(MAX, NINE + 2))
		assert.isTrue(b.botBudgets.anyStopped(NINE + 2))
		assert.deepInclude(b.botBudgets.atLimit(MAX, ADA, NINE + 2), { limit: FIVE, why: "unpriced" })
		assert.deepStrictEqual(told(), [
			{
				count: 1,
				excerpt:
					"It stopped: a request had no price, so its monthly limit of $5.00 can't be checked. Raise or remove the limit on its page to let it go on.",
				path: `/bots/yours/${MAX}/settings#costs`,
			},
		])
		kept(FIVE + 1_000_000, false, NINE + 3)
		assert.isFalse(b.botBudgets.stopped(MAX, NINE + 3))
		assert.deepStrictEqual(told(), [])
	})

	for (const known of [false, true]) {
		it(`a run stopped for a request with no price is told of ${known ? "by its bot alone, which is stopped too" : "though its bot is not stopped"}`, () => {
			const { b, limited, sql } = setUp()
			b.tasks.add(
				{ id: TASK, bot: MAX, prompt: "What's due?", cron: "0 9 * * 1-5", timezone: "UTC" },
				ada(MONDAY_8),
			)
			limited(FIVE, 10, MONDAY_8)
			const [chat] = b.tasks.due(NINE)
			b.hosted.attach(chat ?? "", "sesn_1", NINE)
			if (known) {
				b.botBudgets.kept(
					{ bot: MAX, agent: AGENT },
					{ budget: "bdg_1", limit: FIVE, spent: 10, unpriced: true },
					NINE + 1,
				)
			}
			b.tasks.told(chat ?? "", { _tag: "Limited", stop: "unpriced" }, NINE + 2)
			// what a run says is heard in its conversation, and is no row of the inbox
			const said = toldTo(sql, ADA, "bot")
			assert.strictEqual(said.length, 1)
			assert.match(said[0] ?? "", known ? /^It stopped: a request/ : /^Stopped: a request/)
		})
	}

	it("is forgotten with the agent it was on: one made again there is told it anew", () => {
		const { b, limited } = setUp()
		limited(FIVE, FIVE, NINE)
		b.hosted.hostLost(MAX, AGENT, NINE + 1)
		b.hosted.made(MAX, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, NINE + 2)
		assert.deepStrictEqual(
			[
				b.botBudgets.unwanted(9).map((each) => each.agent),
				b.botBudgets.untold(NINE, 9).map((e) => e.agent),
			],
			[[AGENT], ["agent_host_2"]],
		)
		assert.isFalse(b.botBudgets.stopped(MAX, NINE + 3))
	})

	it("at its limit, its tasks are skipped and say why, and it runs again next month", () => {
		const { b, limited } = setUp()
		b.tasks.add(
			{ id: TASK, bot: MAX, prompt: "What's due?", cron: "0 9 * * 1-5", timezone: "UTC" },
			ada(MONDAY_8),
		)
		limited(FIVE, FIVE, MONDAY_8)
		assert.deepStrictEqual(b.tasks.due(NINE), [])
		const [run] = b.tasks.history(TASK, ada(NINE))
		assert.deepInclude(run, { state: "skipped", why: "it is stopped at its monthly limit" })
		assert.strictEqual(
			tagOf(() => b.tasks.runNow(TASK, ada(NINE + 1))),
			"BadInput",
		)
		// the limit raised, and the service told: the next one runs
		limited(2 * FIVE, FIVE, NINE + 2)
		assert.strictEqual(b.tasks.due(NINE + DAY).length, 1)
	})
})

describe("who writes to a bot at its monthly limit", () => {
	const CHANNEL = "channel_1"
	const NEXT_MONTH = monthOf(NINE).to + 60_000
	const withChannel = () => {
		const made = setUp()
		made.b.channels.create({ id: CHANNEL, title: "general" }, ada(5), "c1")
		const say = (id: string, body: string, at: number, parent?: string) =>
			made.b.messages.post(
				{
					id,
					homeType: "channel",
					home: CHANNEL,
					body,
					...(parent === undefined ? {} : { parent }),
				},
				person(BOB, at),
				id,
			)
		const bodies = () =>
			made.b.messages
				.thread("channel", CHANNEL)
				.filter((each) => each.by === MAX)
				.map((each) => [each.parent, each.body])
		return { ...made, say, bodies }
	}
	const REPLY =
		"I'm stopped at my monthly limit. I'll read this once it's raised. If a new month begins first, name me again."

	it("is answered once in each thread, and the bot reads it all in one go when the limit is raised", () => {
		const { b, limited, say, bodies } = withChannel()
		limited(FIVE, FIVE, NINE)
		say("m1", `@${MAX} what's due?`, NINE + 1)
		say("m2", `@${MAX} please`, NINE + 2, "m1")
		say("m3", `@${MAX} and this?`, NINE + 3)
		b.botBudgets.answerHeld(NINE + 4, 9)

		b.botBudgets.answerHeld(NINE + 5, 9)
		assert.deepStrictEqual(bodies(), [
			["m1", REPLY],
			["m3", REPLY],
		])
		assert.deepStrictEqual(b.tasks.wakeNamed(NINE + DAY), [])
		limited(2 * FIVE, FIVE, NINE + DAY)
		assert.strictEqual(b.tasks.wakeNamed(NINE + DAY).length, 1)
		assert.deepStrictEqual(b.tasks.wakeNamed(NINE + 2 * DAY), [])
		assert.deepStrictEqual(
			// Bob's words, so it is woken without what is Ada's alone
			b.botMentions
				.read({ ...actorOf(ADA, MAX, "mcp", NINE + DAY), bare: true })
				.mentions.map((each) => each.message),
			["m1", "m2", "m3"],
		)
	})

	it("is refused in a group's conversation, which keeps nothing and is written to again after the raise", () => {
		const { b, limited } = setUp()
		const group = "group_abcdefgh"
		const sam = `agent_${"b".repeat(32)}`
		b.hosted.make({ id: sam, name: "Sam", emoji: "orange-blob", instructions: "" }, ada(3), null)
		b.hosted.made(sam, { agent: "agent_host_2", vault: "vlt_2", keyDigest: "d2" }, 4)
		b.botGroups.create({ id: group, title: "Planning", bots: [MAX, sam] }, ada(5), "g1")
		limited(FIVE, FIVE, NINE)
		assert.throws(
			() => b.botGroups.say(group, "Plan the week", ada(NINE + 1)),
			/reached its monthly limit of \$5\.00/,
		)
		assert.deepStrictEqual(b.botGroups.turns(group), [])
		limited(2 * FIVE, FIVE, NINE + 2)
		const sent = b.botGroups.say(group, "Plan the week", ada(NINE + 3))
		assert.deepStrictEqual([sent._tag, sent._tag === "Waits" ? "" : sent.bot], ["Start", MAX])
	})

	it("withdrawn, stays withdrawn when the limit is raised", () => {
		const { b, limited, say } = withChannel()
		const chat = "chat_00000001"
		b.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, ada(4))
		b.hosted.attach(chat, "sesn_1", 5)
		b.hosted.stood(chat, "idle", 6)
		limited(FIVE, FIVE, NINE)
		// named, then the message retracted, or edited to name it no more
		say("m1", `@${MAX} what's due?`, NINE + 1)
		say("m2", `@${MAX} and this?`, NINE + 2)
		b.messages.edit("m1", "archived", false, true, person(BOB, NINE + 3), "e1")
		b.messages.edit("m2", "body", `@${MAX} and this?`, "never mind", person(BOB, NINE + 3), "e2")
		// written in its conversation, one of them taken back
		for (const id of ["w1", "w2"]) {
			b.codeWaiting.add({ id, session: chat, text: id, held: "limit" }, ada(NINE + 4))
		}
		b.codeWaiting.remove("w1", ada(NINE + 5))
		limited(2 * FIVE, FIVE, NINE + 6)
		assert.deepStrictEqual(b.tasks.wakeNamed(NINE + DAY), [])
		assert.strictEqual(b.codeWaiting.next(chat)?.id, "w2")
		assert.strictEqual(b.codeWaiting.chatsToSend(9).length, 1)
		// the conversation put away: what waits in it is not sent
		b.editChat(chat, "archived", false, true, ada(NINE + 7), "e3")
		assert.deepStrictEqual(b.codeWaiting.chatsToSend(9), [])
	})

	it("is told once in a channel it listens to, not in every thread there", () => {
		const { b, limited, say, bodies } = withChannel()
		b.channels.edit(CHANNEL, "listener", null, MAX, ada(6), "listen")
		limited(FIVE, FIVE, NINE)
		say("m1", "The build is red", NINE + 1)
		say("m2", "And the docs are down", NINE + 2)
		b.botBudgets.answerHeld(NINE + 3, 9)
		assert.deepStrictEqual(bodies(), [["m1", REPLY]])
	})

	it("named before the limit was reached and not yet read, is held with the rest, and withdrawn with it", () => {
		const { b, limited, say } = withChannel()
		// not at its limit: the bot is named, and has not woken yet
		say("m1", `@${MAX} what's due?`, NINE)
		say("m2", `@${MAX} and this?`, NINE + 1)
		limited(FIVE, FIVE, NINE + 2)
		// the limit reached: both are held, and their thread is to be told
		assert.deepStrictEqual(
			b.botMentions.heldUntold(9).map((each) => each.message),
			["m1", "m2"],
		)
		// one of them is edited to name it no more, and the limit is raised
		b.messages.edit("m2", "body", `@${MAX} and this?`, "never mind", person(BOB, NINE + 3), "e2")
		limited(2 * FIVE, FIVE, NINE + 4)
		assert.strictEqual(b.tasks.wakeNamed(NINE + 5).length, 1)
		// and the month turns with the other still held: it wakes nobody
		limited(FIVE, FIVE, NINE + 6)
		assert.deepStrictEqual(b.tasks.wakeNamed(NEXT_MONTH), [])
	})

	// SEEN: the messages were sent, and the inbox went on saying they waited; it holds no such row
	it("never says that messages wait from last month, however they are sent, taken back or read", () => {
		const { b, limited, say, told } = withChannel()
		const chat = "chat_00000001"
		const left = () => told().filter((each) => each.excerpt?.startsWith("A new month") === true)
		limited(FIVE, FIVE, NINE)
		b.people.join(BOB, "Bob", person(BOB, 6))
		b.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, ada(4))
		for (const id of ["w1", "w2"]) {
			b.codeWaiting.add({ id, session: chat, text: "Go", held: "limit" }, ada(NINE))
		}
		b.botBudgets.tellLeftOver(NEXT_MONTH)
		b.codeWaiting.remove("w1", ada(NEXT_MONTH + 1))
		// the telling that messages wait takes no row now
		assert.deepStrictEqual(left(), [])
		b.codeWaiting.release("w2", ada(NEXT_MONTH + 2))
		assert.deepStrictEqual(left(), [])
		b.codeWaiting.delivered("w2")
		// the ones that named it, told with what waits in its conversation: still no row
		limited(FIVE, FIVE, NEXT_MONTH + 3)
		say("m1", `@${MAX} what's due?`, NEXT_MONTH + 4)
		b.codeWaiting.add({ id: "w3", session: chat, text: "Go", held: "limit" }, ada(NEXT_MONTH + 5))
		const after = monthOf(NEXT_MONTH).to + 1
		b.botBudgets.tellLeftOver(after)
		b.codeWaiting.remove("w3", ada(after))
		assert.deepStrictEqual(left(), [])
		b.botMentions.read({ ...actorOf(ADA, MAX, "mcp", after + 1), bare: true })
		assert.deepStrictEqual(left(), [])
	})

	it("starts nothing as the month turns; what still waits takes no row", () => {
		const { b, limited, say, told } = withChannel()
		limited(FIVE, FIVE, NINE)
		say("m1", `@${MAX} what's due?`, NINE + 1)
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, ada(4))
		b.codeWaiting.add({ id: "w1", session: "chat_00000001", text: "Go", held: "limit" }, ada(NINE))
		assert.isFalse(b.botBudgets.leftOver(NINE + 2))
		assert.isTrue(b.botBudgets.leftOver(NEXT_MONTH))
		b.botBudgets.tellLeftOver(NEXT_MONTH)
		b.botBudgets.tellLeftOver(NEXT_MONTH + 1)
		// what still waits is said no more: only that it reached its limit stands, once
		assert.deepStrictEqual(
			told().map((each) => [each.count, each.excerpt, each.path]),
			[
				[
					1,
					"It stopped: it reached its monthly limit of $5.00. Nothing it did is lost. Raise the limit on its page, or it goes on next month.",
					`/bots/yours/${MAX}/settings#costs`,
				],
			],
		)
		assert.deepStrictEqual(b.tasks.wakeNamed(NEXT_MONTH), [])
		// a reading in the new month lets nothing of the old one go
		limited(FIVE, 0, NEXT_MONTH)
		assert.isUndefined(b.codeWaiting.next("chat_00000001"))
		// named now, it wakes
		say("m2", `@${MAX} again`, NEXT_MONTH + 2)
		assert.strictEqual(b.tasks.wakeNamed(NEXT_MONTH + 3).length, 1)
	})

	it("what a teammate wrote at the limit is not sent once their access to the bot was withdrawn", () => {
		const { b, limited } = setUp()
		b.hosted.edit(MAX, { shared: true }, ada(4))
		const chat = "chat_00000001"
		b.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, person(BOB, 5))
		b.hosted.keyMade(MAX, BOB, { vault: "vlt_bob", keyDigest: "dbob" })
		b.hosted.attach(chat, "sesn_bob", 6)
		b.hosted.stood(chat, "idle", 7)
		limited(FIVE, FIVE, NINE)
		b.codeWaiting.add(
			{ id: "w1", session: chat, text: "Then this", held: "limit" },
			person(BOB, NINE + 1),
		)
		assert.strictEqual(b.codeWaiting.next(chat), undefined)
		// its person stops sharing it, and raises its limit
		b.hosted.edit(MAX, { shared: false }, ada(NINE + 2))
		limited(2 * FIVE, FIVE, NINE + 3)
		assert.deepStrictEqual(b.codeWaiting.chatsToSend(9), [])
	})

	it("what waited for its turn is held when the limit is reached, and goes when it is raised", () => {
		const { b, limited } = setUp()
		const chat = "chat_00000001"
		b.hosted.startChat({ id: chat, bot: MAX, text: "Hi" }, ada(4))
		b.hosted.attach(chat, "sesn_1", 5)
		b.hosted.stood(chat, "idle", 6)
		b.codeWaiting.add({ id: "w1", session: chat, text: "Then this" }, ada(NINE))
		limited(FIVE, FIVE, NINE + 1)
		assert.deepStrictEqual(
			[b.codeWaiting.next(chat), b.codeWaiting.chatsToSend(9)],
			[undefined, []],
		)
		limited(2 * FIVE, FIVE, NINE + 2)
		assert.strictEqual(b.codeWaiting.next(chat)?.id, "w1")
		assert.deepStrictEqual(b.codeWaiting.chatsToSend(9), [{ chat, run: "sesn_1" }])
		// taken away counts too
		b.codeWaiting.holdAtLimit(MAX)
		b.botBudgets.dropped({ bot: MAX, agent: AGENT }, NINE + 3)
		assert.strictEqual(b.codeWaiting.next(chat)?.id, "w1")
	})
})

describe("what a bot cost", () => {
	it("is its conversations' with everyone this month, and a run of each task's on average", () => {
		const { b } = setUp()
		b.hosted.edit(MAX, { shared: true }, ada(4))
		assert.strictEqual(b.costs.ofBot(MAX, monthOf(NINE).from), null)
		b.tasks.add(
			{ id: TASK, bot: MAX, prompt: "Due?", cron: "0 9 * * *", timezone: "UTC", runsIn: "chat" },
			ada(MONDAY_8),
		)
		for (const [day, micros] of [100_000, 140_000].entries()) {
			const [chat = ""] = b.tasks.due(NINE + day * DAY)
			b.hosted.attach(chat, `s${day}`, NINE + day * DAY)
			b.costs.keep(chat, [{ turn: 1, micros, unpriced: 0, at: NINE + day * DAY }])
		}
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(BOB, NINE))
		b.costs.keep("chat_00000001", [
			{ turn: 1, micros: 5, unpriced: 0, at: monthOf(NINE).from - 1 },
			{ turn: 2, micros: 60_000, unpriced: 1, at: NINE },
		])
		assert.deepStrictEqual(b.costs.ofBot(MAX, monthOf(NINE).from), {
			_tag: "AtLeast",
			micros: 300_000,
		})
		assert.deepStrictEqual(b.costs.ofTasks(MAX), [
			{ task: TASK, runs: 2, each: { _tag: "Known", micros: 120_000 } },
		])
	})
})
