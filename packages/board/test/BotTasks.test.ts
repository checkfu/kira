import type { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { EVENT_CATALOG } from "../src/AutomationEvents.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import {
	MISSED_AFTER,
	NAMED_AN_HOUR,
	NAMED_APART,
	NAMED_BY_OTHERS_PROMPT,
	NAMED_PROMPT,
	namedChatId,
	nextOf,
	onceCronOf,
	shortOf,
	taskChatId,
	TASK_FAILS_IN_A_ROW,
	TASKS_MOST,
} from "../src/BotTasks.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OTHER = `agent_${"b".repeat(32)}`
const TASK = `task_${"1".repeat(32)}`
const DOOR = "https://kira-door-x.example.workers.dev"
/** 2026-12-14, a Monday, 08:00 UTC. */
const MONDAY_8 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000
const DAY = 24 * HOUR

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

/** Ada with her bot Max, made on the host; Bob beside her. */
const board = (sql = memory()) => {
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), DOOR)
	made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	return made
}
const MORNINGS = {
	id: TASK,
	bot: MAX,
	prompt: "What's due today?",
	cron: "0 9 * * 1-5",
	timezone: "UTC",
}

describe("a bot's tasks", () => {
	it("is set by its person, or by the bot itself for its person, and no one else", () => {
		const b = board()
		const task = b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		assert.strictEqual(task.nextAt, MONDAY_8 + HOUR)
		// the same again: the same task
		assert.strictEqual(b.tasks.add(MORNINGS, person(ADA, MONDAY_8 + 5)).createdAt, MONDAY_8)
		refused("NotYours", () =>
			b.tasks.add({ ...MORNINGS, id: `task_${"2".repeat(32)}` }, person(BOB, MONDAY_8)),
		)
		// a bot setting another bot's task is refused, as is acting for someone else
		refused("PeopleOnly", () =>
			b.tasks.add(
				{ ...MORNINGS, id: `task_${"3".repeat(32)}` },
				actorOf(ADA, OTHER, "mcp", MONDAY_8),
			),
		)
		const itself = b.tasks.add(
			{ ...MORNINGS, id: `task_${"4".repeat(32)}`, cron: "30 17 * * 5" },
			actorOf(ADA, MAX, "mcp", MONDAY_8),
		)
		assert.strictEqual(itself.person, ADA)
		assert.deepStrictEqual(
			b.tasks.of(MAX, ADA).map((each) => each.id),
			[TASK, itself.id],
		)
	})

	it("refuses a schedule that isn't one, never comes round, or comes too often", () => {
		refused("BadInput", () => nextOf("every morning", "UTC", MONDAY_8))
		refused("BadInput", () => nextOf("0 9 * * *", "Mars/Olympus", MONDAY_8))
		refused("BadInput", () => nextOf("*/4 * * * *", "UTC", MONDAY_8))
		// every five minutes is the most often there is
		assert.strictEqual(nextOf("*/5 * * * *", "UTC", MONDAY_8), MONDAY_8 + 5 * 60_000)
		assert.strictEqual(
			nextOf("0 9 * * *", "America/New_York", MONDAY_8),
			Date.UTC(2026, 11, 14, 14),
		)
	})

	it("starts a chat when its time comes, once, and moves on to its next time", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		assert.strictEqual(b.tasks.nextDue(), MONDAY_8 + HOUR)
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + HOUR - 1), [])
		const [chat] = b.tasks.due(MONDAY_8 + HOUR + 10)
		assert.strictEqual(chat, taskChatId(TASK, MONDAY_8 + HOUR))
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + HOUR + 20), [])
		const started = b.hosted.chat(chat ?? "")
		assert.deepStrictEqual([started?.title, started?.person], ["What's due today?", ADA])
		// the next weekday at nine
		assert.strictEqual(b.tasks.get(TASK)?.nextAt, MONDAY_8 + 25 * HOUR)
		assert.deepStrictEqual(b.tasks.get(TASK)?.lastChat, chat)
		// the chat waits for its run like any other
		assert.deepStrictEqual(
			b.hosted.unstarted(5).map((each) => each.first),
			["What's due today?"],
		)
		assert.deepStrictEqual(b.hosted.unstarted(5)[0]?.sentWith, {
			kira: { kind: "task", line: "Task: What's due today?" },
		})
	})

	it("skips a time while its bot is paused, and runs nothing while it is paused itself", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		b.bots.set(MAX, "paused", true, person(ADA, MONDAY_8))
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + HOUR), [])
		assert.strictEqual(b.tasks.get(TASK)?.runs, 0)
		assert.strictEqual(b.tasks.get(TASK)?.nextAt, MONDAY_8 + 25 * HOUR)
		// the time that passed is on the task, not gone without a word
		assert.deepStrictEqual(
			b.tasks.history(TASK, person(ADA, MONDAY_8 + HOUR)).map((each) => [each.state, each.why]),
			[["skipped", "its bot was paused"]],
		)
		const paused = b.tasks.edit(TASK, { paused: true }, person(ADA, MONDAY_8 + 2 * HOUR))
		assert.strictEqual(paused.nextAt, null)
		assert.strictEqual(b.tasks.nextDue(), null)
	})

	it("accepts a one-time task up to 366 days ahead and explains either limit", () => {
		const b = board()
		const add = (once: number) => b.tasks.add({ ...MORNINGS, once }, person(ADA, MONDAY_8))
		const last = MONDAY_8 + 366 * DAY
		assert.throws(() => add(MONDAY_8), "still to come")
		assert.throws(() => add(last + 1), "366 days")
		assert.strictEqual(add(last).nextAt, last)
	})

	it("skips a time while its bot is not made yet, and says so, and tells its person when it was set for one time", () => {
		const b = board()
		b.hosted.make(
			{ id: `agent_${"9".repeat(32)}`, name: "Kit", emoji: "🦊", instructions: "" },
			person(ADA, MONDAY_8),
			null,
		)
		const kit = `agent_${"9".repeat(32)}`
		b.tasks.add({ ...MORNINGS, id: `task_${"7".repeat(32)}`, bot: kit }, person(ADA, MONDAY_8))
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + HOUR), [])
		assert.deepStrictEqual(
			b.tasks
				.history(`task_${"7".repeat(32)}`, person(ADA, MONDAY_8 + HOUR))
				.map((each) => [each.state, each.why]),
			[["skipped", "its bot was not ready"]],
		)
	})

	it("runs now when its person asks, a chat like any of its times, and its schedule is as it was", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const at = MONDAY_8 + 10 * 60_000
		const ran = b.tasks.runNow(TASK, person(ADA, at))
		assert.deepStrictEqual(
			[ran.runs, ran.lastChat, ran.nextAt],
			[0, taskChatId(TASK, at), MONDAY_8 + HOUR],
		)
		// a try is no scheduled run: it counts for none, and the list says it was tried
		assert.deepStrictEqual(
			b.tasks.history(TASK, person(ADA, at)).map((each) => [each.state, each.tried]),
			[["waiting", true]],
		)
		// asked again in the same minute it is the same chat
		assert.strictEqual(b.tasks.runNow(TASK, person(ADA, at + 5000)).runs, 0)
		assert.deepStrictEqual(
			b.hosted.unstarted(5).map((each) => each.first),
			["What's due today?"],
		)
		// its person hears the answer, as at its own time
		b.hosted.attach(ran.lastChat ?? "", "sesn_now", at + 5)
		assert.deepStrictEqual(
			b.tasks.unheard().map((each) => each.run),
			["sesn_now"],
		)
		// its own time still comes
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + HOUR), [taskChatId(TASK, MONDAY_8 + HOUR)])
		// its person's only, on a screen: not someone else, not the bot itself, not while paused
		refused("NotYours", () => b.tasks.runNow(TASK, person(BOB, at)))
		refused("PeopleOnly", () => b.tasks.runNow(TASK, actorOf(ADA, MAX, "mcp", at)))
		b.bots.set(MAX, "paused", true, person(ADA, at))
		refused("BadInput", () => b.tasks.runNow(TASK, person(ADA, at + 2 * HOUR)))
	})

	it("keeps an outstanding wake across restart and a later slot until its actual answer", () => {
		const sql = memory()
		const b = board(sql)
		const event = EVENT_CATALOG.find((each) => each.id === "bot.task_finished")
		if (event === undefined) {
			return assert.fail("missing task event")
		}
		b.hosted.make({ id: OTHER, name: "Zoe", emoji: "🦊", instructions: "" }, person(ADA, 3), DOOR)
		b.hosted.made(OTHER, { agent: "host_zoe", vault: "vlt_zoe", keyDigest: "d2" }, 4)
		b.automations.create({ id: "listen", title: "Listen" }, person(ADA, 5), "start")
		const saved = b.automations.saveDraft(
			"listen",
			0,
			{
				trigger: { kind: "event", on: event.on, when: event.when, conditions: event.implied },
				start: "look",
				steps: { look: { kind: "agent", prompt: "Look", next: null } },
				bot: OTHER,
				budget: 25,
			},
			person(ADA, 6),
			"draft",
		)
		b.automations.turnOn("listen", 1, saved.digest, {}, person(ADA, 7), "on")
		b.automations.sent("listen", "aut_listen", b.automations.work().send[0]?.digest ?? "")
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const first = MONDAY_8 + HOUR
		const [chat = ""] = b.tasks.due(first)
		b.hosted.attach(chat, "sesn_1", first + 1)
		const wake = b.tasks.unheard()
		const again = makeBoard(sql)
		assert.deepStrictEqual(again.tasks.unheard(), wake)
		const later = first + DAY
		assert.deepStrictEqual(again.tasks.due(later), [taskChatId(TASK, later)])
		assert.deepStrictEqual(again.tasks.unheard(), wake)
		assert.lengthOf(again.automations.runs("listen"), 0)
		again.tasks.told(chat, { _tag: "Said", text: "Done" }, later + 1)
		again.tasks.told(chat, { _tag: "Said", text: "Duplicate" }, later + 2)
		assert.lengthOf(again.automations.runs("listen"), 1)
		assert.deepStrictEqual(
			again.tasks.history(TASK, person(ADA, later + 3)).map((each) => each.state),
			["waiting", "answered"],
		)
	})
	it("keeps the times it ran, newest first, each saying how it went", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		assert.deepStrictEqual(b.tasks.history(TASK, person(ADA, MONDAY_8)), [])
		const [first = ""] = b.tasks.due(MONDAY_8 + HOUR)
		b.hosted.attach(first, "sesn_1", MONDAY_8 + HOUR + 5)
		b.tasks.told(first, { _tag: "Said", text: "Nothing is due." }, MONDAY_8 + HOUR + 60)
		// the time it was due was HOUR; the chat began at the moment it was started
		const second = b.tasks.runNow(TASK, person(ADA, MONDAY_8 + 2 * HOUR)).lastChat ?? ""
		assert.deepStrictEqual(b.tasks.history(TASK, person(ADA, MONDAY_8 + 3 * HOUR)), [
			{ chat: second, at: MONDAY_8 + 2 * HOUR, state: "waiting", tried: true },
			// how long it took: from its time to the answer
			{ chat: first, at: MONDAY_8 + HOUR + 0, state: "answered", took: 60 },
		])
		refused("NotYours", () => b.tasks.history(TASK, person(BOB, MONDAY_8)))
	})

	it("tells its person what the bot said, once, and no row lists it", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const [chat = ""] = b.tasks.due(MONDAY_8 + HOUR)
		assert.deepStrictEqual(b.tasks.unheard(), [])
		b.hosted.attach(chat, "sesn_1", MONDAY_8 + HOUR + 5)
		assert.deepStrictEqual(
			b.tasks.unheard().map((each) => each.run),
			["sesn_1"],
		)
		const before = b.pulse()
		b.tasks.told(
			chat,
			{ _tag: "Said", text: "Two things are due: KIR-4 and KIR-9." },
			MONDAY_8 + HOUR + 60,
		)
		b.tasks.told(chat, { _tag: "Said", text: "again" }, MONDAY_8 + HOUR + 70)
		assert.isAbove(b.pulse(), before)
		assert.deepStrictEqual(b.tasks.unheard(), [])
		const bots = (who: string) =>
			b.notices.inbox(who).entries.filter((entry) => entry.subjectType === "bot")
		// the answer takes no row now: it is heard in the chat, not the inbox
		assert.deepStrictEqual(bots(ADA), [])
		assert.deepStrictEqual(bots(BOB), [])
		// the next time it answers, still no row
		const [next = ""] = b.tasks.due(MONDAY_8 + HOUR + DAY)
		b.hosted.attach(next, "sesn_2", MONDAY_8 + HOUR + DAY + 5)
		b.tasks.told(next, { _tag: "Silent" }, MONDAY_8 + HOUR + DAY + 60)
		assert.deepStrictEqual(bots(ADA), [])
		// a removed bot leaves none either
		b.bots.disconnect(MAX, person(ADA, 2))
		assert.deepStrictEqual(bots(ADA), [])
	})

	it("stops to ask for a yes, and no row lists it, never that it finished", () => {
		const b = board()
		const excerpts = () =>
			b.notices
				.inbox(ADA)
				.entries.filter((entry) => entry.subjectType === "bot")
				.map((entry) => entry.excerpt)
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const [chat = ""] = b.tasks.due(MONDAY_8 + HOUR)
		b.hosted.attach(chat, "sesn_1", MONDAY_8 + HOUR + 5)
		b.tasks.told(chat, { _tag: "Asked", what: "send_channel_message" }, MONDAY_8 + HOUR + 60)
		// the stopping to ask takes no row now
		assert.deepStrictEqual(excerpts(), [])
		// at rest, no longer waited on, and its run says it was not answered
		assert.strictEqual(b.hosted.chat(chat)?.standing, "idle")
		assert.isFalse(b.tasks.listening())
		assert.deepStrictEqual(
			b.tasks.history(TASK, person(ADA, MONDAY_8 + HOUR + 70)).map((run) => run.state),
			["stopped"],
		)
		// with nothing said about what it wanted: still no row
		const [next = ""] = b.tasks.due(MONDAY_8 + HOUR + DAY)
		b.hosted.attach(next, "sesn_2", MONDAY_8 + HOUR + DAY + 5)
		b.tasks.told(next, { _tag: "Asked", what: null }, MONDAY_8 + HOUR + DAY + 60)
		assert.deepStrictEqual(excerpts(), [])
	})
})

describe("what a bot told its person of how it stands", () => {
	const started = () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const at = MONDAY_8 + HOUR
		const [chat = ""] = b.tasks.due(at)
		b.hosted.attach(chat, "sesn_1", at + 5)
		const said = () =>
			b.notices
				.inbox(ADA)
				.entries.filter((entry) => entry.subjectType === "bot")
				.map((entry) => entry.excerpt?.split(/[ :]/u)[0])
		return { b, at, chat, said }
	}

	// SEEN on a bot's limit: the inbox went on saying what had long been put right
	it("that it waits for a yes takes no row, however often it asks or goes on", () => {
		const { b, at, chat, said } = started()
		b.tasks.waitingOnYes(chat, "send_message", 1, at + 10)
		b.tasks.waitingOnYes(chat, "send_message", 1, at + 20)
		assert.deepStrictEqual(said(), [])
		// answered in its chat
		b.tasks.goesOn(chat, at + 30)
		assert.deepStrictEqual(said(), [])
		b.tasks.waitingOnYes(chat, "write_file", 1, at + 40)
		assert.deepStrictEqual(said(), [])
		// answered somewhere else: the host says it is at work
		b.tasks.waitsNoMore(chat)
		assert.deepStrictEqual(said(), [])
		b.tasks.waitingOnYes(chat, "write_file", 1, at + 50)
		b.tasks.told(chat, { _tag: "Said", text: "Done." }, at + 60)
		assert.deepStrictEqual(said(), [])
	})

	it("that it stopped short takes no row, whatever becomes of its chat", () => {
		const { b, at, chat, said } = started()
		b.tasks.told(chat, { _tag: "Asked", what: "send_message" }, at + 60)
		assert.deepStrictEqual(said(), [])
		// its page reading what came before it stopped is not it going on
		b.hosted.stood(chat, "working", at + 61)
		b.hosted.stood(chat, "idle", at + 62)
		assert.deepStrictEqual(said(), [])
		b.tasks.goesOn(chat, at + 70)
		assert.deepStrictEqual(said(), [])
		const [next = ""] = b.tasks.due(at + DAY)
		b.hosted.attach(next, "sesn_2", at + DAY + 5)
		b.tasks.told(next, { _tag: "Capped" }, at + DAY + 60)
		assert.deepStrictEqual(said(), [])
		b.editChat(next, "archived", false, true, person(ADA, at + DAY + 70), "put-away")
		assert.deepStrictEqual(said(), [])
		const [last = ""] = b.tasks.due(at + 2 * DAY)
		b.hosted.attach(last, "sesn_3", at + 2 * DAY + 5)
		b.tasks.told(last, { _tag: "Said", text: "Nothing is due." }, at + 2 * DAY + 60)
		b.tasks.goesOn(last, at + 2 * DAY + 70)
		assert.deepStrictEqual(said(), [])
	})

	it("that a task is paused goes once it is resumed or removed, not when only its words change", () => {
		for (const put of ["resumed", "removed"] as const) {
			const { b, at, said } = started()
			for (let run = 1; run <= TASK_FAILS_IN_A_ROW; run += 1) {
				b.tasks.ranBadly(TASK, at + run)
			}
			assert.deepStrictEqual(said(), ["Paused"])
			b.tasks.edit(TASK, { prompt: "What's late?" }, person(ADA, at + 10))
			assert.deepStrictEqual(said(), ["Paused"])
			if (put === "resumed") {
				b.tasks.edit(TASK, { paused: false }, person(ADA, at + 11))
			} else {
				b.tasks.remove(TASK, person(ADA, at + 11))
			}
			assert.deepStrictEqual(said(), [], put)
		}
	})
})

/** A board with Max made and a channel to name him in. */
const withChannel = () => {
	const b = board()
	b.channels.create({ id: "c1", title: "general" }, person(ADA, 3), "c1")
	const say = (id: string, by: string, at: number, body = `@${MAX} what is due?`) =>
		b.messages.post({ id, homeType: "channel", home: "c1", body }, person(by, at), id)
	return { b, say }
}

describe("a task's schedules, limits and failures", () => {
	it("runs as often as every five minutes, and keeps 50 a bot", () => {
		const b = board()
		b.tasks.add({ ...MORNINGS, cron: "*/5 * * * *" }, person(ADA, MONDAY_8))
		assert.strictEqual(b.tasks.nextDue(), MONDAY_8 + 5 * 60_000)
		refused("BadInput", () =>
			b.tasks.add(
				{ ...MORNINGS, id: `task_${"2".repeat(32)}`, cron: "*/4 * * * *" },
				person(ADA, MONDAY_8),
			),
		)
		for (let index = 1; index < TASKS_MOST; index += 1) {
			b.tasks.add(
				{ ...MORNINGS, id: `task_${String(index).padStart(8, "0")}` },
				person(ADA, MONDAY_8),
			)
		}
		refused("BadInput", () =>
			b.tasks.add({ ...MORNINGS, id: `task_${"9".repeat(12)}` }, person(ADA, MONDAY_8)),
		)
		assert.strictEqual(TASKS_MOST, 50)
	})

	it("runs once at a date and time, and is done: it is paused after, and cannot be moved or resumed", () => {
		const b = board()
		const at = Date.UTC(2026, 11, 20, 14, 30)
		const made = b.tasks.add({ ...MORNINGS, once: at }, person(ADA, MONDAY_8))
		// its line says when, as a schedule reads it
		assert.deepStrictEqual([made.once, made.cron, made.nextAt], [true, "30 14 20 12 *", at])
		assert.strictEqual(onceCronOf(at, "UTC"), "30 14 20 12 *")
		assert.deepStrictEqual(b.tasks.due(at - 1), [])
		assert.strictEqual(b.tasks.due(at).length, 1)
		const after = b.tasks.get(TASK)
		assert.deepStrictEqual([after?.paused, after?.nextAt, after?.runs], [true, null, 1])
		assert.deepStrictEqual(b.tasks.due(at + DAY * 365), [])
		refused("BadInput", () => b.tasks.edit(TASK, { paused: false }, person(ADA, at + 1)))
		refused("BadInput", () => b.tasks.edit(TASK, { cron: "0 9 * * *" }, person(ADA, at + 1)))
		// a time that has passed, or is too far, is not one
		refused("BadInput", () =>
			b.tasks.add(
				{ ...MORNINGS, id: `task_${"2".repeat(32)}`, once: MONDAY_8 - 1 },
				person(ADA, MONDAY_8),
			),
		)
		refused("BadInput", () =>
			b.tasks.add(
				{ ...MORNINGS, id: `task_${"3".repeat(32)}`, once: MONDAY_8 + 400 * DAY },
				person(ADA, MONDAY_8),
			),
		)
	})

	it("skips a time that came while kira was away, and says so; one set to catch up runs it once", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		b.tasks.add({ ...MORNINGS, id: `task_${"2".repeat(32)}`, catchUp: true }, person(ADA, MONDAY_8))
		// back two hours after nine
		const back = MONDAY_8 + HOUR + 2 * HOUR
		assert.strictEqual(MISSED_AFTER, 10 * 60_000)
		assert.strictEqual(b.tasks.due(back).length, 1)
		const skipped = b.tasks.history(TASK, person(ADA, back))
		assert.deepStrictEqual(
			skipped.map((each) => [each.state, each.why]),
			[["skipped", "missed while kira was away"]],
		)
		assert.deepStrictEqual(
			b.tasks.history(`task_${"2".repeat(32)}`, person(ADA, back)).map((each) => each.state),
			["waiting"],
		)
		// both go on to their next time
		assert.strictEqual(b.tasks.get(TASK)?.nextAt, MONDAY_8 + 25 * HOUR)
		// on time, a task is not skipped
		assert.strictEqual(b.tasks.due(MONDAY_8 + 25 * HOUR + 60_000).length, 2)
	})

	it("is paused when its last three runs stopped short, and its person is told; an answer begins the count again", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const stop = { _tag: "Capped" } as const
		const run = (at: number, heard: Parameters<typeof b.tasks.told>[1]) => {
			const [chat = ""] = b.tasks.due(at)
			b.hosted.attach(chat, `sesn_${at}`, at + 1)
			b.tasks.told(chat, heard, at + 60_000)
		}
		const nine = MONDAY_8 + HOUR
		run(nine, stop)
		run(nine + DAY, stop)
		// an answer in between begins the count again
		run(nine + 2 * DAY, { _tag: "Said", text: "All good." })
		run(nine + 3 * DAY, stop)
		run(nine + 4 * DAY, stop)
		assert.isFalse(b.tasks.get(TASK)?.paused)
		run(nine + 7 * DAY, stop)
		assert.strictEqual(TASK_FAILS_IN_A_ROW, 3)
		const paused = b.tasks.get(TASK)
		assert.deepStrictEqual([paused?.paused, paused?.nextAt], [true, null])
		const told = b.notices
			.inbox(ADA)
			.entries.filter((entry) => entry.subjectType === "bot")
			.map((entry) => entry.excerpt)
		assert.isTrue(told.some((words) => words?.includes("Paused its task") === true))
		// resumed, it counts from none
		b.tasks.edit(TASK, { paused: false }, person(ADA, nine + 8 * DAY))
		assert.isNotNull(b.tasks.get(TASK)?.nextAt)
	})

	it("never counts a try by hand toward its failures, however it ends", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		for (let tried = 1; tried <= 4; tried += 1) {
			const at = MONDAY_8 + tried * HOUR
			const chat = b.tasks.runNow(TASK, person(ADA, at)).lastChat ?? ""
			b.hosted.attach(chat, `sesn_${tried}`, at + 1)
			b.tasks.told(chat, { _tag: "Capped" }, at + 60_000)
		}
		assert.isFalse(b.tasks.get(TASK)?.paused)
		// and a try is of its own kind, whatever it is called
		assert.deepStrictEqual(
			b.conversationRuns.of("task", TASK, 10).map((run) => [run.kind, run.state]),
			[
				["tried", "stopped"],
				["tried", "stopped"],
				["tried", "stopped"],
				["tried", "stopped"],
			],
		)
	})

	it("tells its person a task set for one time did not run when its time was missed", () => {
		const b = board()
		const at = Date.UTC(2026, 11, 20, 14, 30)
		b.tasks.add({ ...MORNINGS, once: at }, person(ADA, MONDAY_8))
		b.tasks.due(at + HOUR)
		assert.deepStrictEqual(
			b.conversationRuns.of("task", TASK, 5).map((run) => [run.kind, run.state, run.why]),
			[["missed", "skipped", "missed while kira was away"]],
		)
		const told = b.notices
			.inbox(ADA)
			.entries.filter((entry) => entry.subjectType === "bot")
			.map((entry) => entry.excerpt)
		assert.isTrue(
			told.some((words) => words?.includes("its time came while kira was away") === true),
		)
		// done: it never runs, and nothing is due
		assert.isNull(b.tasks.nextDue())
		// one set to catch up runs it, whenever kira is back
		const other = board()
		other.tasks.add({ ...MORNINGS, once: at, catchUp: true }, person(ADA, MONDAY_8))
		assert.strictEqual(other.tasks.due(at + HOUR).length, 1)
	})

	it("never counts a deploy of a few minutes as a missed time", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		// nine o'clock, rung nine minutes late
		assert.strictEqual(b.tasks.due(MONDAY_8 + HOUR + 9 * 60_000).length, 1)
		assert.deepStrictEqual(
			b.conversationRuns.of("task", TASK, 5).map((run) => run.kind),
			[],
		)
	})

	it("is paused too when the host would not take its runs three times in a row", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		b.tasks.ranBadly(TASK, MONDAY_8 + 1)
		b.tasks.ranBadly(TASK, MONDAY_8 + 2)
		assert.isFalse(b.tasks.get(TASK)?.paused)
		b.tasks.ranBadly(TASK, MONDAY_8 + 3)
		assert.isTrue(b.tasks.get(TASK)?.paused)
	})

	it("is set for one time, or to catch up, by the bot at the door", () => {
		const b = board()
		const door = makeDoor(b)
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_${"5".repeat(12)}`,
		}
		const made = door.act(
			{
				command: "TaskAdd",
				input: {
					prompt: "Remind me.",
					cron: "0 9 * * *",
					timezone: "UTC",
					once: "2026-12-20T14:30:00+00:00",
					catchUp: true,
				},
			},
			call,
		)
		const id = `automation_${"5".repeat(12)}`
		assert.include(
			made.done,
			`Made the automation Remind me. (${id}), on, at 2026-12-20T14:30:00+00:00`,
		)
		// an automation, not a task: made by the bot, on at once for its person, its schedule the
		// one moment with catch-up
		assert.deepStrictEqual(b.tasks.of(MAX, ADA), [])
		const record = b.automations.get(id)
		assert.deepStrictEqual(
			[
				record?.madeByBot,
				record?.on,
				record?.turnedOnBy,
				b.automations.version(id, record?.live ?? 0)?.definition.trigger,
			],
			[
				MAX,
				true,
				ADA,
				{
					kind: "schedule",
					// its moment as a line, not the cron the bot sent beside it: it runs once
					cron: "30 14 20 12 *",
					timezone: "UTC",
					once: Date.UTC(2026, 11, 20, 14, 30),
					catchUp: true,
				},
			],
		)
		refused("BadInput", () =>
			door.act(
				{
					command: "TaskAdd",
					input: { prompt: "Remind me.", cron: "0 9 * * *", timezone: "UTC", once: "tomorrow" },
				},
				{ ...call, newId: (type) => `${type}_${"6".repeat(12)}` },
			),
		)
	})
})

describe("a bot named in kira's chat", () => {
	it("is woken in a chat of its own, once for what names it, and again only for something newer", () => {
		const { b, say } = withChannel()
		assert.isNull(b.tasks.namedDue(MONDAY_8))
		say("m1", ADA, MONDAY_8)
		assert.isAtMost(b.tasks.namedDue(MONDAY_8) ?? Infinity, MONDAY_8)
		const [chat] = b.tasks.wakeNamed(MONDAY_8)
		assert.strictEqual(chat, namedChatId(MAX, MONDAY_8, true))
		// started as any chat is, for its person, with kira's words
		const [waiting] = b.hosted.unstarted(5)
		assert.deepStrictEqual(
			[waiting?.chat.id, waiting?.chat.person, waiting?.first],
			[chat, ADA, NAMED_PROMPT],
		)
		assert.deepStrictEqual(waiting?.sentWith, {
			kira: { kind: "named", line: "Messages in chat named it" },
		})
		// kira listens for it to finish, so the chat comes to rest: it answered where it was named,
		// so nothing goes to its person's inbox
		assert.isTrue(b.tasks.listening())
		b.hosted.attach(chat ?? "", "sesn_named", MONDAY_8 + 5)
		b.tasks.told(chat ?? "", { _tag: "Said", text: "Answered in the thread." }, MONDAY_8 + 50)
		assert.strictEqual(b.hosted.chat(chat ?? "")?.standing, "idle")
		assert.isFalse(b.tasks.listening())
		assert.deepStrictEqual(
			b.notices.inbox(ADA).entries.filter((entry) => entry.subjectType === "bot"),
			[],
		)
		// still unread, but it was woken for it: not again
		assert.isNull(b.tasks.namedDue(MONDAY_8 + NAMED_APART))
		assert.deepStrictEqual(b.tasks.wakeNamed(MONDAY_8 + NAMED_APART), [])
		// a newer one wakes it, no sooner than a minute after the last time
		say("m2", ADA, MONDAY_8 + 5000)
		assert.strictEqual(b.tasks.namedDue(MONDAY_8 + 5000), MONDAY_8 + NAMED_APART)
		assert.deepStrictEqual(b.tasks.wakeNamed(MONDAY_8 + 5000), [])
		assert.lengthOf(b.tasks.wakeNamed(MONDAY_8 + NAMED_APART), 1)
	})

	/** Ada's bot with a note of hers, and what it can say of it in a chat it was just woken in. */
	const withNote = () => {
		const made = withChannel()
		const { b } = made
		b.botNotes.remember(
			"people/ada.md",
			"Ada's dentist is Tuesday",
			b.bots.admit(ADA, MAX, "mcp", MONDAY_8 - 10),
		)
		const door = makeDoor(b)
		/** The key the next chat starts on, and who it lets in at the door. */
		const woken = (at: number) => {
			const [chat = ""] = b.tasks.wakeNamed(at)
			for (const each of b.hosted.keysWanted(5)) {
				b.hosted.keyMade(each.bot, each.person, { vault: "vlt_bare", keyDigest: "d_bare" })
			}
			const waiting = b.hosted.unstarted(5).find((each) => each.chat.id === chat)
			const keyed = b.hosted.byKey(waiting?.vault === "vlt_1" ? "d1" : "d_bare")
			const call: DoorCall = {
				actor: {
					...b.bots.admit(keyed?.person ?? "", keyed?.bot ?? "", "mcp", at),
					...(keyed?.bare === true ? { bare: true } : {}),
				},
				link: (path) => path,
				newId: (type) => `${type}_01door`,
			}
			return { chat, waiting, call }
		}
		const recall = (call: DoorCall) =>
			door.act({ command: "Recall", input: { path: "people/ada.md" } }, call)
		return { ...made, door, woken, recall }
	}

	it("named by its person alone, it has their notes", () => {
		const { b, say, door, woken, recall } = withNote()
		say("m1", ADA, MONDAY_8)
		const { chat, waiting, call } = woken(MONDAY_8)
		assert.deepStrictEqual([waiting?.vault, waiting?.bare], ["vlt_1", false])
		assert.include(JSON.stringify(recall(call)), "dentist is Tuesday")
		assert.include(
			JSON.stringify(b.botRecall.toTell(chat, "When is the dentist?", MONDAY_8)),
			"dentist is Tuesday",
		)
		assert.strictEqual(door.get({ mentions: true }, call).mentions?.messages.length, 1)
	})

	it.each([
		["named", false],
		["heard in a channel it listens to", true],
	])("%s by somebody else, it starts with nothing that is its person's alone", (_way, listens) => {
		const { b, say, door, woken, recall } = withNote()
		if (listens) {
			b.channels.edit("c1", "listener", null, MAX, person(ADA, 4), "listen")
		}
		say("m1", BOB, MONDAY_8, listens ? "When is Ada's dentist?" : `@${MAX} when is her dentist?`)
		const { chat, waiting, call } = woken(MONDAY_8)
		assert.deepStrictEqual(
			[waiting?.vault, waiting?.bare, waiting?.teammate, waiting?.first],
			["vlt_bare", true, false, NAMED_BY_OTHERS_PROMPT],
		)
		assert.notInclude(
			JSON.stringify(b.botRecall.toTell(chat, "When is the dentist?", MONDAY_8)),
			"dentist",
		)
		assert.isNull(b.botRecall.changedFor(chat, MONDAY_8))
		assert.notInclude(JSON.stringify(door.whoami(call)), "dentist")
		refused("NotYours", () => recall(call))
		// nor does it hand the work to a chat that has them
		refused("NotYours", () =>
			door.act({ command: "Handoff", input: { bot: "Max", what: "Say when it is" } }, call),
		)
		assert.notInclude(
			JSON.stringify(
				door.search({ text: "dentist", conversations: true }, call).conversations ?? [],
			),
			"dentist",
		)
		// what was said to it is still there to read and answer
		assert.deepStrictEqual(
			door.get({ mentions: true }, call).mentions?.messages.map(({ id }) => id),
			["m1"],
		)
		// its key stays as the bot is no longer shared: it is no teammate's
		b.hosted.edit(MAX, { shared: true }, person(ADA, MONDAY_8 + 1))
		b.hosted.edit(MAX, { shared: false }, person(ADA, MONDAY_8 + 2))
		assert.deepStrictEqual(b.hosted.byKey("d_bare"), { bot: MAX, person: ADA, bare: true })
	})

	it("named by both at once, it answers each in a chat of its own: neither message twice, nor by the wrong one", () => {
		const { b, say, door } = withNote()
		say("m1", ADA, MONDAY_8)
		say("m2", BOB, MONDAY_8 + 1)
		assert.sameMembers(
			[...b.tasks.wakeNamed(MONDAY_8 + 1)],
			[namedChatId(MAX, MONDAY_8, true), namedChatId(MAX, MONDAY_8 + 1, false)],
		)
		const read = (bare: boolean) =>
			door
				.get(
					{ mentions: true },
					{
						actor: {
							...b.bots.admit(ADA, MAX, "mcp", MONDAY_8 + 2),
							...(bare ? { bare } : {}),
						},
						link: (path) => path,
						newId: (type) => `${type}_01door`,
					},
				)
				.mentions?.messages.map(({ id }) => id)
		// whichever reads first
		assert.deepStrictEqual(
			[read(true), read(false), read(true), read(false)],
			[["m2"], ["m1"], [], []],
		)
	})

	it("refused what is its person's, names them, who hears of it and says yes in the thread", () => {
		const { b, say, door, woken } = withNote()
		say("m1", BOB, MONDAY_8, `@${MAX} book the dentist in Ada's calendar`)
		const first = woken(MONDAY_8)
		door.act(
			{
				command: "MessagePost",
				input: {
					channel: "general",
					replyTo: "m1",
					body: "I can't from here. @Ada can have me do it.",
				},
			},
			first.call,
		)
		assert.deepStrictEqual(
			b.channels.list(ADA).map(({ id, mentions }) => [id, mentions]),
			[["c1", 1]],
		)
		b.messages.post(
			{ id: "m3", homeType: "channel", home: "c1", parent: "m1", body: `@${MAX} yes, do it` },
			person(ADA, MONDAY_8 + 5),
			"m3",
		)
		// at once: it does not wait behind the chat Bob's words woke
		const second = woken(MONDAY_8 + 5)
		assert.isFalse(second.waiting?.bare)
		const [asked] = door.get({ mentions: true }, second.call).mentions?.messages ?? []
		assert.deepStrictEqual(
			[asked?.by, asked?.said, asked?.thread?.map(({ by, said }) => [by, said])],
			[
				"Ada",
				`@${MAX} yes, do it`,
				[
					["Bob", `@${MAX} book the dentist in Ada's calendar`],
					["Ada via Max", "I can't from here. @ada@example.com can have me do it."],
				],
			],
		)
	})

	it("somebody else's words never go to a chat that has its person's things: they wake another", () => {
		const { b, say, door, woken } = withNote()
		say("m1", ADA, MONDAY_8)
		const first = woken(MONDAY_8)
		b.hosted.attach(first.chat, "sesn_named", MONDAY_8 + 1)
		say("m2", BOB, MONDAY_8 + 2)
		assert.deepStrictEqual(
			door.get({ mentions: true }, first.call).mentions?.messages.map(({ id }) => id),
			["m1"],
		)
		assert.strictEqual(b.botMentions.count(first.call.actor), 0)
		const second = woken(MONDAY_8 + NAMED_APART)
		assert.isTrue(second.waiting?.bare)
		assert.deepStrictEqual(
			door.get({ mentions: true }, second.call).mentions?.messages.map(({ id }) => id),
			["m2"],
		)
		assert.deepStrictEqual(b.tasks.wakeNamed(MONDAY_8 + 2 * NAMED_APART), [])
	})

	it("is not woken once it has read what names it, nor while it is paused", () => {
		const { b, say } = withChannel()
		say("m1", ADA, MONDAY_8)
		b.botMentions.read(actorOf(ADA, MAX, "mcp", MONDAY_8 + 1))
		assert.isNull(b.tasks.namedDue(MONDAY_8 + 2))
		b.bots.set(MAX, "paused", true, person(ADA, MONDAY_8 + 3))
		say("m2", ADA, MONDAY_8 + 4)
		assert.isNull(b.tasks.namedDue(MONDAY_8 + 5))
		assert.deepStrictEqual(b.tasks.wakeNamed(MONDAY_8 + 5), [])
	})

	it("is woken at most twenty times an hour", () => {
		const { b, say } = withChannel()
		for (let n = 0; n < NAMED_AN_HOUR; n += 1) {
			const at = MONDAY_8 + n * NAMED_APART
			say(`m${n}`, ADA, at)
			assert.lengthOf(b.tasks.wakeNamed(at), 1)
		}
		const at = MONDAY_8 + NAMED_AN_HOUR * NAMED_APART
		say("late", ADA, at)
		assert.deepStrictEqual(b.tasks.wakeNamed(at), [])
		// an hour after the first of them
		assert.strictEqual(b.tasks.namedDue(at), MONDAY_8 + 3_600_000)
		assert.lengthOf(b.tasks.wakeNamed(MONDAY_8 + 3_600_000), 1)
	})
})

describe("a bot asked what it costs", () => {
	it("answers from what was read of its chats and the limit its person set, to them alone", () => {
		const b = board()
		const door = makeDoor(b)
		const asked = (person: string) =>
			door.whoami({
				actor: actorOf(person, MAX, "mcp", MONDAY_8),
				link: (path) => path,
				newId: (type) => `${type}_01door`,
			})
		assert.deepStrictEqual(asked(ADA).spend, {
			month: "Nothing read yet this month.",
			limit: null,
			standing: "none",
		})
		b.hosted.startChat({ id: "chat_00000011", bot: MAX, text: "Hi" }, person(ADA, 5))
		b.costs.keep("chat_00000011", [{ turn: 1, micros: 1_250_000, unpriced: 0, at: MONDAY_8 }])
		b.hosted.edit(MAX, { limit: 5_000_000 }, person(ADA, 6))
		assert.deepStrictEqual(asked(ADA).spend, {
			month: "$1.25",
			limit: "$5.00 a month, being set",
			standing: "setting",
		})
	})
})

describe("a bot setting its own tasks at the door", () => {
	it("is told where its person's clock is, once they started a chat from their browser", () => {
		const b = board()
		const door = makeDoor(b)
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01door`,
		}
		assert.isNull(door.whoami(call).timezone)
		b.hosted.startChat(
			{ id: "chat_00000011", bot: MAX, text: "Hi", zone: "America/Los_Angeles" },
			person(ADA, 5),
		)
		assert.strictEqual(door.whoami(call).timezone, "America/Los_Angeles")
		// a zone the clock doesn't know is not kept, and the chat starts all the same
		const chat = b.hosted.startChat(
			{ id: "chat_00000012", bot: MAX, text: "Hi again", zone: "Mars/Olympus" },
			person(ADA, 6),
		)
		assert.strictEqual(chat.id, "chat_00000012")
		assert.strictEqual(door.whoami(call).timezone, "America/Los_Angeles")
	})

	it("sets, changes and stops a task for its person, and whoami lists them", () => {
		const b = board()
		const door = makeDoor(b)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01door${(ids += 1)}`,
		}
		const added = door.act(
			{
				command: "TaskAdd",
				input: { prompt: "Check KIR-1", cron: "0 9 * * 1-5", timezone: "UTC" },
			},
			call,
		)
		const id = door.whoami(call).automations?.[0]?.id ?? ""
		assert.include(added.done, `Made the automation Check KIR-1 (${id}), on, on 0 9 * * 1-5 in UTC`)
		assert.deepStrictEqual(b.tasks.of(MAX, ADA), [])
		// whoami lists each with its title, its words, its schedule whole and whether it is on
		assert.deepStrictEqual(door.whoami(call).automations, [
			{
				id,
				title: "Check KIR-1",
				prompt: "Check KIR-1",
				on: true,
				runsAs: "",
				trigger: {
					kind: "schedule",
					cron: "0 9 * * 1-5",
					timezone: "UTC",
					once: null,
					catchUp: false,
				},
				// the next weekday morning is an hour after it was made, a Monday at eight
				next: new Date(MONDAY_8 + HOUR).toISOString(),
			},
		])
		// pausing it turns the automation off; stopping it puts it away for good
		door.act({ command: "TaskChange", input: { task: id, paused: true } }, call)
		assert.isFalse(b.automations.get(id)?.on)
		door.act({ command: "TaskRemove", input: { task: id } }, call)
		assert.isTrue(b.automations.get(id)?.archived)
		assert.deepStrictEqual(door.whoami(call).automations, [])
	})

	it("is a bot that lives in kira's alone, and only for the person it acts for", () => {
		const b = board()
		const door = makeDoor(b)
		const ask = {
			command: "TaskAdd" as const,
			input: { prompt: "Remind me.", cron: "0 9 * * *", timezone: "UTC" },
		}
		// a bot of the workspace that doesn't live in kira, and any caller acting for nobody's own
		refused("NotAllowedHere", () =>
			door.act(ask, {
				actor: actorOf(ADA, OTHER, "mcp", MONDAY_8),
				link: (path) => path,
				newId: (type) => `${type}_01door1`,
			}),
		)
		// Max, but for Bob, who is not its person
		refused("NotYours", () =>
			door.act(ask, {
				actor: actorOf(BOB, MAX, "mcp", MONDAY_8),
				link: (path) => path,
				newId: (type) => `${type}_01door2`,
			}),
		)
		// nothing was made by either
		assert.strictEqual(b.automations.countOfBot(MAX), 0)
	})

	it("says how far ahead a reminder can be set before scheduling or asking permission", () => {
		const b = board()
		const door = makeDoor(b, true)
		let ids = 0
		const add = (at: number, outside = false) =>
			door.act(
				{
					command: "TaskAdd",
					input: {
						prompt: "Remind me.",
						cron: "0 9 * * *",
						timezone: "UTC",
						once: new Date(at).toISOString(),
					},
				},
				{
					actor: { ...actorOf(ADA, MAX, "mcp", MONDAY_8), outside },
					link: (path) => path,
					newId: (type) => `${type}_01window${(ids += 1)}`,
				},
			)
		const last = MONDAY_8 + 366 * DAY
		assert.throws(() => add(MONDAY_8 - 1), "still to come")
		assert.throws(() => add(last + 1), "366 days")
		assert.throws(() => add(last + 1, true), "366 days")
		assert.deepStrictEqual(b.approvals.open(MONDAY_8), [])
		assert.isNull(b.automations.nextScheduled())
		add(last)
		assert.strictEqual(b.automations.nextScheduled(), last)
	})

	it("refuses what its page refuses: too often, a once that has gone by, and a zone that isn't one", () => {
		const b = board()
		const door = makeDoor(b)
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01door`,
		}
		const at = (input: Schema.Json) => door.act({ command: "TaskAdd", input }, call)
		refused("BadInput", () => at({ prompt: "Poke me.", cron: "* * * * *", timezone: "UTC" }))
		refused("BadInput", () =>
			at({
				prompt: "Remind me.",
				cron: "0 9 * * *",
				timezone: "UTC",
				once: "2026-12-14T07:00:00+00:00",
			}),
		)
		refused("BadInput", () =>
			at({
				prompt: "Remind me.",
				cron: "0 9 * * *",
				timezone: "UTC",
				once: "2028-01-01T09:00:00+00:00",
			}),
		)
		refused("BadInput", () =>
			at({ prompt: "Remind me.", cron: "0 9 * * *", timezone: "Mars/Olympus" }),
		)
		assert.strictEqual(b.automations.countOfBot(MAX), 0)
	})

	for (const [once, outside] of [
		["2027-02-29T00:30:00+14:00", false],
		["2027-04-31T23:00:00-05:00", true],
	] as const) {
		it(`refuses ${once} before making a reminder or asking permission`, () => {
			const b = board()
			const door = makeDoor(b, true)
			const call: DoorCall = {
				actor: { ...actorOf(ADA, MAX, "mcp", MONDAY_8), outside },
				link: (path) => path,
				newId: (type) => `${type}_01day`,
			}
			const input = { prompt: "Remind me.", cron: "0 9 * * *", timezone: "UTC", once }
			refused("BadInput", () => door.act({ command: "TaskAdd", input }, call))
			assert.deepStrictEqual(b.automations.list(), [])
			assert.deepStrictEqual(b.approvals.open(MONDAY_8), [])
		})
	}

	for (const [once, timezone, late] of [
		["2026-12-14T08:00:30.123Z", "UTC", 0],
		["2027-03-01T00:30:20.456+1400", "Pacific/Kiritimati", 0],
		["2027-12-14T08:05:00Z", "UTC", 0],
		["2027-11-07T01:30:00-08:00", "America/Los_Angeles", 72 * HOUR],
	] as const) {
		it(`delivers the exact instant ${once} only once`, () => {
			const sql = memory()
			const b = board(sql)
			const door = makeDoor(b)
			const call: DoorCall = {
				actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
				link: (path) => path,
				newId: (type) => `${type}_01door`,
			}
			door.act(
				{ command: "TaskAdd", input: { prompt: "Remind me.", cron: "* * * * *", timezone, once } },
				call,
			)
			const moment = Date.parse(once)
			const task = door.whoami(call).automations?.[0]
			const id = task?.id ?? ""
			assert.strictEqual(task?.next, new Date(moment).toISOString())
			assert.strictEqual(b.automations.glances(MONDAY_8)[0]?.nextRunAt, moment)
			assert.strictEqual(b.automations.nextScheduled(), moment)
			assert.deepStrictEqual(b.automations.tendSchedules(moment - 1), [])
			assert.isTrue(b.automations.get(id)?.on)
			assert.deepStrictEqual(
				b.automations.tendSchedules(moment + late).map((each) => each.outcome),
				["admitted"],
			)
			assert.deepStrictEqual(b.automations.runs(id)[0]?.cause, { kind: "schedule", slot: moment })
			assert.isTrue(b.automations.get(id)?.on)
			assert.isNull(b.automations.nextScheduled())
			assert.deepStrictEqual(b.automations.tendSchedules(moment + late), [])
			const reopened = makeBoard(sql)
			assert.deepStrictEqual(reopened.automations.tendSchedules(moment + late + 1), [])
			assert.lengthOf(reopened.automations.runs(id), 1)
			reopened.automations.ended(`${id}.1`, "done", 0, moment + late + 2)
			assert.isFalse(reopened.automations.get(id)?.on)
		})
	}

	it("checks every gap in a recurring schedule at creation and when editing", () => {
		const b = board()
		const door = makeDoor(b)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01doorrate${(ids += 1)}`,
		}
		const add = (cron: string) =>
			door.act(
				{ command: "TaskAdd", input: { prompt: "Review issues", cron, timezone: "UTC" } },
				call,
			)
		refused("BadInput", () => add("1,15,16 * * * *"))
		assert.lengthOf(b.automations.list(), 0)
		add("0 9 * * *")
		const task = b.automations.list()[0]?.id ?? ""
		const change = (cron: string) =>
			door.act({ command: "TaskChange", input: { task, cron } }, call)
		refused("BadInput", () => change("* * * * *"))
		assert.strictEqual(b.automations.nextScheduled(), MONDAY_8 + HOUR)
		door.act({ command: "TaskChange", input: { task, paused: true } }, call)
		refused("BadInput", () => change("1,59 8,9 * * *"))
		assert.strictEqual(b.automations.get(task)?.latest, 1)
		assert.isNull(b.automations.nextScheduled())
		const initial = b.automations.version(task, 1)
		assert.isDefined(initial)
		b.automations.saveDraft(
			task,
			1,
			{
				...initial.definition,
				trigger: { kind: "schedule", cron: "1,15,16 * * * *", timezone: "UTC" },
			},
			call.actor,
			"older-schedule",
		)
		refused("BadInput", () =>
			door.act({ command: "TaskChange", input: { task, paused: false } }, call),
		)
		assert.strictEqual(b.automations.get(task)?.latest, 2)
		assert.isFalse(b.automations.get(task)?.on)
	})

	it("checks the hour and date boundaries that the schedule can actually cross", () => {
		for (const after of [MONDAY_8, MONDAY_8 + 17 * 60_000]) {
			refused("BadInput", () => nextOf("1,59 8,9 * * *", "UTC", after))
			refused("BadInput", () => nextOf("1,59 0,23 * * 1-2", "UTC", after))
			refused("BadInput", () => nextOf("1,59 1,3 * * *", "America/New_York", after))
			assert.isNumber(nextOf("1,59 8,10 * * *", "UTC", after))
			assert.isNumber(nextOf("1,59 0,23 * * 1", "UTC", after))
		}
	})

	for (const [timezone, through, instant, following] of [
		["Asia/Tokyo", "2026-12-15", "2026-12-14T15:05Z", "2026-12-15T15:00Z"],
		["America/Los_Angeles", "2027-03-14", "2027-03-14T08:05Z", "2027-03-15T07:00Z"],
		["America/Los_Angeles", "2027-11-07", "2027-11-07T07:05Z", "2027-11-08T08:00Z"],
	] as const) {
		it(`runs through the final local day ${through} in ${timezone}`, () => {
			const sql = memory()
			const b = board(sql)
			const door = makeDoor(b)
			let ids = 0
			const slot = Date.parse(instant)
			const end = Date.parse(following)
			const call: DoorCall = {
				actor: actorOf(ADA, MAX, "mcp", slot - HOUR),
				link: (path) => path,
				newId: (type) => `${type}_01through${(ids += 1)}`,
			}
			const input = { prompt: "Check launch", cron: "5 0 * * *", timezone, through, catchUp: true }
			door.act({ command: "TaskAdd", input }, call)
			assert.strictEqual(b.automations.nextScheduled(), slot)
			assert.strictEqual(b.automations.glances(slot - HOUR)[0]?.nextRunAt, slot)
			assert.lengthOf(b.automations.tendSchedules(slot), 1)
			assert.isNull(b.automations.nextScheduled())
			assert.isNull(door.whoami(call).automations?.[0]?.next)
			door.act({ command: "TaskAdd", input }, call)
			const reopened = makeBoard(sql)
			assert.isNull(reopened.automations.nextScheduled(end))
			assert.deepStrictEqual(reopened.automations.tendSchedules(end), [])
			assert.isNull(reopened.automations.nextScheduled(end + HOUR))
		})
	}

	it("keeps the final day across edits and pauses until explicitly cleared", () => {
		const b = board()
		const door = makeDoor(b)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01through${(ids += 1)}`,
		}
		const input = {
			prompt: "Check launch",
			cron: "0 9 * * 2",
			timezone: "UTC",
			through: "2026-12-14",
		}
		refused("BadInput", () =>
			door.act({ command: "TaskAdd", input: { ...input, through: "2027-02-29" } }, call),
		)
		refused("BadInput", () =>
			door.act({ command: "TaskAdd", input: { ...input, once: "2026-12-14T12:00Z" } }, call),
		)
		door.act({ command: "TaskAdd", input }, call)
		const task = b.automations.list()[0]?.id ?? ""
		assert.isNull(b.automations.nextScheduled())
		door.act({ command: "TaskChange", input: { task, prompt: "Update", paused: true } }, call)
		const later = { ...call, actor: actorOf(ADA, MAX, "mcp", MONDAY_8 + DAY) }
		door.act({ command: "TaskChange", input: { task, paused: false } }, later)
		assert.isNull(b.automations.nextScheduled())
		const expired = door.whoami(later).automations?.[0]
		assert.isTrue(expired?.ended)
		assert.deepStrictEqual(expired?.trigger, {
			kind: "schedule",
			cron: input.cron,
			timezone: input.timezone,
			through: input.through,
			once: null,
			catchUp: false,
		})
		door.act({ command: "TaskChange", input: { task, through: null } }, later)
		assert.strictEqual(b.automations.nextScheduled(), MONDAY_8 + DAY + HOUR)
	})

	it("keeps a once's own moment, not the cron sent beside it", () => {
		const b = board()
		const door = makeDoor(b)
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01door`,
		}
		door.act(
			{
				command: "TaskAdd",
				// a once with */5 would remind every five minutes for ever, were the cron kept
				input: {
					prompt: "Remind me.",
					cron: "*/5 * * * *",
					timezone: "UTC",
					once: "2026-12-20T14:30:00+00:00",
				},
			},
			call,
		)
		const made = b.automations.list()[0]
		assert.deepStrictEqual(
			b.automations.version(made?.id ?? "", made?.latest ?? 0)?.definition.trigger,
			{
				kind: "schedule",
				cron: onceCronOf(Date.UTC(2026, 11, 20, 14, 30), "UTC"),
				timezone: "UTC",
				once: Date.UTC(2026, 11, 20, 14, 30),
				catchUp: false,
			},
		)
	})

	it("keeps at most fifty automations for its person", () => {
		const b = board()
		for (let n = 0; n < TASKS_MOST; n += 1) {
			b.automations.create(
				{ id: `auto_kept${n}`, title: `Kept ${n}`, madeByBot: MAX },
				person(ADA, MONDAY_8),
				`kept${n}`,
			)
		}
		const door = makeDoor(b)
		refused("BadInput", () =>
			door.act(
				{
					command: "TaskAdd",
					input: { prompt: "Remind me.", cron: "0 9 * * *", timezone: "UTC" },
				},
				{
					actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
					link: (path) => path,
					newId: (type) => `${type}_01doormost`,
				},
			),
		)
	})

	it("leaves nothing behind when its turn-on is refused", () => {
		const b = board()
		const door = makeDoor(b)
		// a paused bot can't run its chat step, so the turn-on is refused as a problem
		b.bots.set(MAX, "paused", true, person(ADA, MONDAY_8))
		refused("NotAllowedHere", () =>
			door.act(
				{
					command: "TaskAdd",
					input: { prompt: "Remind me.", cron: "0 9 * * *", timezone: "UTC" },
				},
				{
					actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
					link: (path) => path,
					newId: (type) => `${type}_01doorstop`,
				},
			),
		)
		// the act was one write: no automation, and no draft of one either
		assert.deepStrictEqual(b.automations.list(), [])
		assert.strictEqual(b.automations.countOfBot(MAX), 0)
	})

	it("keeps a due run and the failure count when asked to resume an active task", () => {
		const b = board()
		const door = makeDoor(b)
		let ids = 0
		const call = (at: number): DoorCall => ({
			actor: actorOf(ADA, MAX, "mcp", at),
			link: (path) => path,
			newId: (type) => `${type}_01resume${(ids += 1)}`,
		})
		door.act(
			{
				command: "TaskAdd",
				input: { prompt: "Remind me", cron: "0 9 * * *", timezone: "UTC", catchUp: true },
			},
			call(MONDAY_8),
		)
		const task = b.automations.list()[0]?.id ?? ""
		const change = (key: string, paused: boolean, at: number) =>
			door.act({ command: "TaskChange", key, input: { task, paused } }, call(at))
		const first = MONDAY_8 + HOUR
		b.automations.tendSchedules(first)
		b.automations.ended(`${task}.1`, "failed", 0, first + 1)
		const due = first + DAY
		assert.strictEqual(b.automations.get(task)?.errorsInRow, 1)
		assert.strictEqual(b.automations.nextScheduled(), due)
		change("resume", false, due + 1000)
		assert.strictEqual(b.automations.nextScheduled(), due)
		assert.strictEqual(b.automations.get(task)?.errorsInRow, 1)
		assert.deepStrictEqual(b.automations.tendSchedules(due + 2000), [
			{ outcome: "admitted", run: `${task}.2` },
		])
		assert.deepStrictEqual(b.automations.tendSchedules(due + 3000), [])

		change("pause", true, due + 4000)
		change("resume", false, due + 5000)
		assert.isNull(b.automations.nextScheduled())
		change("resume-again", false, due + DAY + 1000)
		assert.strictEqual(b.automations.nextScheduled(), due + 2 * DAY)
		assert.strictEqual(b.automations.get(task)?.errorsInRow, 0)
	})

	it("saves prompt and schedule edits together with pause and resume", () => {
		const b = board()
		const door = makeDoor(b)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01dooredit${(ids += 1)}`,
		}
		door.act(
			{ command: "TaskAdd", input: { prompt: "Original", cron: "0 9 * * *", timezone: "UTC" } },
			call,
		)
		const task = b.automations.list()[0]?.id ?? ""
		const change = (key: string, fields: Record<string, string | boolean>) =>
			door.act({ command: "TaskChange", key, input: { task, ...fields } }, call)
		const expectTask = (version: number, prompt: string, next: number | null) => {
			assert.strictEqual(b.automations.get(task)?.latest, version)
			assert.strictEqual(b.automations.get(task)?.on, next !== null)
			assert.strictEqual(b.automations.nextScheduled(), next)
			assert.strictEqual(door.whoami(call).automations?.[0]?.prompt, prompt)
		}
		change("pause", { prompt: "First", paused: true })
		expectTask(2, "First", null)
		change("later", { cron: "0 11 * * *" })
		expectTask(3, "First", null)
		refused("BadInput", () => change("invalid", { cron: "invalid" }))
		b.bots.set(MAX, "paused", true, person(ADA, MONDAY_8))
		refused("NotAllowedHere", () => change("resume", { prompt: "Second", paused: false }))
		expectTask(3, "First", null)
		b.bots.set(MAX, "paused", false, person(ADA, MONDAY_8))
		assert.include(change("resume", { prompt: "Second", paused: false }).done, "version 4")
		expectTask(4, "Second", MONDAY_8 + 3 * HOUR)
		change("pause", { prompt: "First", paused: true })
		expectTask(4, "Second", MONDAY_8 + 3 * HOUR)
		const live = b.automations.get(task)?.live
		assert.strictEqual(live, 4)
		const chat = b.automations.version(task, 4)?.definition.steps["chat"]
		assert.strictEqual(chat?.kind === "chat" ? chat.prompt : null, "Second")
	})

	it("turns on only a version it wrote itself: one a person wrote waits for them", () => {
		const b = board()
		const door = makeDoor(b)
		let acts = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			// each act under its own key, as a chat's tool calls are
			newId: (type) => `${type}_01doorresume${(acts += 1)}`,
		}
		door.act(
			{
				command: "TaskAdd",
				input: { prompt: "Check KIR-1", cron: "0 9 * * 1-5", timezone: "UTC" },
			},
			call,
		)
		const id = door.whoami(call).automations?.[0]?.id ?? ""
		// Ada writes her own draft of it, then pauses it and asks Max to resume
		const live = b.automations.version(id, 1)
		assert.isDefined(live)
		b.automations.saveDraft(id, 1, live.definition, person(ADA, MONDAY_8 + HOUR), "ada-draft")
		door.act({ command: "TaskChange", input: { task: id, paused: true } }, call)
		assert.isFalse(b.automations.get(id)?.on)
		refused("NotAllowedHere", () =>
			door.act({ command: "TaskChange", input: { task: id, paused: false } }, call),
		)
		refused("NotAllowedHere", () =>
			door.act(
				{ command: "TaskChange", input: { task: id, prompt: "Override", paused: false } },
				call,
			),
		)
		assert.strictEqual(b.automations.get(id)?.latest, 2)
		// it stays off: a person turns their own words on
		assert.isFalse(b.automations.get(id)?.on)
	})
})

describe("a bot following a coding session it started", () => {
	it("is told in its latest chat when the session stops; its answer takes no row", () => {
		const b = board()
		b.bots.set(MAX, "trusted", true, person(ADA, 3))
		b.bots.set(MAX, "mayStartCode", true, person(ADA, 3))
		// Ada asked Max, in a chat, to fix something
		b.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Fix the login bug" }, person(ADA, 4))
		b.hosted.attach("chat_00000001", "sesn_chat", 5)
		const door = makeDoor(b, true)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", MONDAY_8),
			link: (path) => path,
			newId: (type) => `${type}_01door${(ids += 1)}`,
		}
		door.act({ command: "CodeStart", input: { prompt: "Fix the login bug", harness: "pi" } }, call)
		const [waiting] = b.tasks.codeWaiting()
		assert.deepStrictEqual(
			[waiting?.chat, waiting?.run, waiting?.failure, waiting?.person],
			["chat_00000001", null, null, "Ada"],
		)
		assert.isTrue(b.tasks.following())
		b.code.attach(waiting?.code ?? "", "sesn_code", person(ADA, MONDAY_8 + 1), "attached")
		assert.strictEqual(b.tasks.codeWaiting()[0]?.run, "sesn_code")
		// told: the chat waits for Max's answer, for Ada's inbox
		b.tasks.codeHeard(waiting?.code ?? "", true, MONDAY_8 + HOUR)
		b.tasks.codeHeard(waiting?.code ?? "", true, MONDAY_8 + 2 * HOUR)
		assert.isFalse(b.tasks.following())
		assert.deepStrictEqual(b.tasks.unheard(), [
			{
				chat: "chat_00000001",
				run: "sesn_chat",
				startedAt: MONDAY_8 + HOUR,
				paused: false,
				over: false,
				putAway: false,
			},
		])
		b.tasks.told(
			"chat_00000001",
			{ _tag: "Said", text: "Fixed: the session opened a pull request." },
			MONDAY_8 + HOUR + 60,
		)
		assert.deepStrictEqual(b.tasks.unheard(), [])
		// the answer takes no row now
		assert.deepStrictEqual(
			b.notices.inbox(ADA).entries.filter((entry) => entry.subjectType === "bot"),
			[],
		)
	})

	it("isn't followed for a bot that doesn't live in kira, or with no chat to be told in", () => {
		const b = board()
		b.tasks.followCode("code_1", MAX, ADA, 1)
		assert.isFalse(b.tasks.following())
	})

	it("stops by itself when its schedule no longer comes round, and tells its person once", () => {
		const sql = memory()
		const b = board(sql)
		b.tasks.add(
			{ ...MORNINGS, prompt: `Summarise   what changed, ${"and more ".repeat(12)}` },
			person(ADA, MONDAY_8),
		)
		// a schedule that can never come round again (the 31st of February), as a zone gone from
		// the clock would leave it: no move writes one, so the row is set as it would be found
		sql.run("UPDATE bot_tasks SET cron = '0 9 31 2 *' WHERE id = ?", TASK)
		// this time is its last: it runs, and stops
		assert.strictEqual(b.tasks.due(MONDAY_8 + HOUR).length, 1)
		const stopped = b.tasks.get(TASK)
		assert.deepStrictEqual([stopped?.paused, stopped?.nextAt, stopped?.runs], [true, null, 1])
		const told = () => b.notices.inbox(ADA).entries.filter((entry) => entry.subjectType === "bot")
		const [notice] = told()
		assert.strictEqual(told().length, 1)
		assert.deepStrictEqual(
			[notice?.subject, notice?.by, notice?.via, notice?.state, notice?.reason, notice?.count],
			[MAX, MAX, null, "unread", "bot_said", 1],
		)
		// the task first, in its person's own words cut short; then why, and what to do
		assert.strictEqual(
			notice?.excerpt,
			'Stopped its task "Summarise what changed, and more and mor…": its schedule no longer comes round. Give it a new time to start it again.',
		)
		// all of it shows: an inbox cuts what it quotes at 140 characters
		assert.isAtMost(notice?.excerpt?.length ?? 0, 140)
		// it opens the bot, where its tasks are: there is no chat to open
		assert.strictEqual(notice?.path, `/bots/yours/${MAX}`)
		// paused, it is never due again: nothing more is said, however often the clock rings
		assert.deepStrictEqual(b.tasks.due(MONDAY_8 + 2 * DAY), [])
		assert.strictEqual(told()[0]?.count, 1)
		// and nobody else hears of it
		assert.deepStrictEqual(
			b.notices.inbox(BOB).entries.filter((entry) => entry.subjectType === "bot"),
			[],
		)
		// given a new time it runs again; what a bot says in a chat still opens the chat
		const again = b.tasks.edit(
			TASK,
			{ cron: "0 9 * * 1-5", paused: false },
			person(ADA, MONDAY_8 + 2 * HOUR),
		)
		assert.deepStrictEqual([again.paused, again.nextAt], [false, MONDAY_8 + DAY + HOUR])
	})
})

// KIR-771: a task from before schedules were automations becomes its bot's automation, once
const byWords = (a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>) =>
	String(a[0]).localeCompare(String(b[0]))

describe("an old task", () => {
	const second = `task_${"2".repeat(32)}`
	const restored = () => {
		const b = board()
		b.tasks.add({ ...MORNINGS, catchUp: true }, person(ADA, MONDAY_8))
		b.tasks.add(
			{ ...MORNINGS, id: second, cron: "0 17 * * *", timezone: "Europe/Paris" },
			person(ADA, MONDAY_8),
		)
		b.tasks.edit(second, { paused: true }, person(ADA, MONDAY_8 + 1))
		const sql = memory()
		const copy = makeBoard(sql)
		copy.restore(b.backup())
		return { copy, sql }
	}
	it("keeps independent times and pause states for the same prompt after restore", () => {
		const { copy, sql } = restored()
		const at = MONDAY_8 + 2
		copy.tasks.add({ ...MORNINGS, id: `task_${"3".repeat(32)}`, once: at + HOUR }, person(ADA, at))
		assert.strictEqual(copy.movedTasks(at), 3)
		const all = copy.automations.ofBot(MAX, at)
		assert.lengthOf(all, 3)
		for (const [source, cron, timezone, on, catchUp] of [
			[TASK, MORNINGS.cron, "UTC", true, true],
			[second, "0 17 * * *", "Europe/Paris", false, false],
		] as const) {
			const made = all.find((each) => each.id === `auto_${shortOf(`move:${source}`)}`)
			assert.strictEqual(made?.on, on)
			assert.deepStrictEqual(made?.trigger, {
				kind: "schedule",
				cron,
				timezone,
				catchUp,
				once: null,
			})
		}
		assert.isTrue(
			all.some((each) => each.trigger?.kind === "schedule" && each.trigger.once === at + HOUR),
		)
		const again = makeBoard(sql)
		assert.strictEqual(again.movedTasks(at), 0)
		assert.deepStrictEqual(again.tasks.of(MAX, ADA), [])
		assert.deepStrictEqual(again.automations.ofBot(MAX, at), all)
		for (const each of all) {
			assert.strictEqual(again.automations.get(each.id)?.latest, 1)
		}
	})
	it("rolls back both transfers when the second destination is already taken", () => {
		const { copy } = restored()
		const id = `auto_${shortOf(`move:${second}`)}`
		copy.automations.create(
			{ id, title: "Other", description: "" },
			person(ADA, MONDAY_8),
			"existing",
		)
		const before = copy.automations.get(id)
		refused("IdTaken", () => copy.movedTasks(MONDAY_8 + 2))
		assert.deepStrictEqual(copy.automations.get(id), before)
		assert.deepStrictEqual(copy.automations.ofBot(MAX, MONDAY_8 + 2), [])
		assert.lengthOf(copy.tasks.of(MAX, ADA), 2)
	})

	it("comes off, with the others moved as they stood, where its bot is paused", () => {
		const { copy } = restored()
		copy.bots.set(MAX, "paused", true, person(ADA, MONDAY_8 + 1))
		assert.strictEqual(copy.movedTasks(MONDAY_8 + 2), 2)
		assert.deepStrictEqual(
			copy.automations.ofBot(MAX, MONDAY_8 + 2).map(({ prompt, on }) => [prompt, on]),
			[
				[MORNINGS.prompt, false],
				[MORNINGS.prompt, false],
			],
		)
		assert.deepStrictEqual(copy.tasks.of(MAX, ADA), [])
	})

	it("is moved into its bot's automations as it stood, all but a check-in and a passed one-time one", () => {
		const b = board()
		b.tasks.add(MORNINGS, person(ADA, MONDAY_8))
		const paused = b.tasks.add(
			{ ...MORNINGS, id: `task_${"2".repeat(32)}`, prompt: "Tidy the board" },
			person(ADA, MONDAY_8),
		)
		b.tasks.edit(paused.id, { paused: true }, person(ADA, MONDAY_8 + 1))
		b.tasks.add(
			{ ...MORNINGS, id: `task_${"3".repeat(32)}`, prompt: "Ring the vet", once: MONDAY_8 + HOUR },
			person(ADA, MONDAY_8),
		)
		b.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, MONDAY_8))
		// the one-time task's moment passes before it is moved
		assert.strictEqual(b.movedTasks(MONDAY_8 + 2 * HOUR), 3)
		assert.deepStrictEqual(
			b.automations
				.ofBot(MAX, MONDAY_8 + 2 * HOUR)
				.map(({ prompt, on }) => [prompt, on])
				.toSorted(byWords),
			[
				[MORNINGS.prompt, true],
				["Tidy the board", false],
			].toSorted(byWords),
		)
		// the check-in stays a task, and a second move finds nothing
		assert.strictEqual(b.tasks.of(MAX, ADA).length, 1)
		assert.strictEqual(b.movedTasks(MONDAY_8 + 3 * HOUR), 0)
	})
})
