import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { ANSWERED_SHOWN, SUGGESTIONS_OPEN } from "../src/BotSuggestions.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// What a bot suggests changes nothing until its person presses: then the task is made, or the issue
// is the bot's, as that person, and their Undo takes it back.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const REX = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const NOW = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 60 * 60_000
const TASK = {
	what: "List what is due.",
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	why: "You ask daily.",
}

const tag = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const world = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[REX, "Rex"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "Be brief." }, person(ADA, 2), null)
		board.hosted.made(id, { agent: `host_${name}`, vault: "vlt", keyDigest: name }, 3)
	}
	board.issues.file({ id: "i1", title: "Fix the crash" }, person(ADA, 4), "file")
	const door = makeDoor(board, true)
	let ids = 0
	const call: DoorCall = {
		actor: { by: MAX, kind: "agent", for: ADA, door: "mcp", at: NOW },
		link: (path) => path,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	const suggest = (key: string, more: Partial<typeof TASK> = {}, at = NOW) =>
		door.act(
			{ command: "TaskSuggest", input: { ...TASK, ...more }, key },
			{
				...call,
				actor: { ...call.actor, at },
			},
		)
	const offer = (key: string) =>
		door.act(
			{ command: "WorkOffer", input: { issue: "KIR-1", plan: "Find it, fix it." }, key },
			call,
		)
	const cards = (at = NOW + 1) => board.botSuggestions.of(MAX, person(ADA, at))
	const answer = (
		id: string | undefined,
		how: "add" | "dismiss" | "undo",
		by = ADA,
		at = NOW + 1,
	) => board.botSuggestions.answer(id ?? "", how, person(by, at))
	return { sql, board, suggest, offer, cards, answer }
}

describe("a task a bot suggests", () => {
	it("is a card and nothing else until its person adds it, and Undo takes the task back", () => {
		const { sql, board, suggest, cards, answer } = world()
		suggest("s1")
		const [card] = cards()
		assert.deepStrictEqual(
			[card?.state, card?.words, card?.of],
			["open", TASK.what, { _tag: "Task", cron: TASK.cron, timezone: "UTC" }],
		)
		assert.deepStrictEqual(board.tasks.of(MAX, ADA), [])
		assert.deepStrictEqual(board.automations.list(), [])
		assert.deepStrictEqual(sql.all("SELECT id FROM notices"), [])
		// nobody else sees or answers it
		assert.strictEqual(
			tag(() => board.botSuggestions.of(MAX, person(BEN, NOW))),
			"NotFound",
		)
		assert.strictEqual(
			tag(() => answer(card?.id, "add", BEN)),
			"NotFound",
		)

		answer(card?.id, "add")
		answer(card?.id, "add")
		// added, it is an automation, as the door's TaskAdd makes one: on at once, made by the bot,
		// its chat step carrying the words, spending no run budget of its own
		const [made] = board.automations.list()
		const version = board.automations.version(made?.id ?? "", made?.live ?? 0)
		assert.deepStrictEqual([made?.madeByBot, made?.on, made?.archived], [MAX, true, false])
		assert.deepStrictEqual(version?.definition.trigger, {
			kind: "schedule",
			cron: TASK.cron,
			timezone: "UTC",
			once: null,
			catchUp: false,
		})
		assert.deepStrictEqual(version?.definition.steps.chat, {
			kind: "chat",
			prompt: TASK.what,
			bot: MAX,
			runsIn: "chat",
			next: null,
		})
		assert.strictEqual(version?.definition.budget, 0)
		assert.strictEqual(cards()[0]?.state, "added")
		// Undo puts the automation away, as the door's TaskRemove does
		answer(card?.id, "undo", ADA, NOW + 2)
		assert.deepStrictEqual(
			board.automations.list(true).map((each) => [each.madeByBot, each.archived]),
			[[MAX, true]],
		)
		assert.strictEqual(cards()[0]?.state, "open")
		// and it can be added again
		answer(card?.id, "add", ADA, NOW + 3)
		// the same automation, back on
		assert.deepStrictEqual(
			board.automations.list().map((each) => [each.madeByBot, each.archived, each.on]),
			[[MAX, false, true]],
		)
		assert.deepStrictEqual(board.automations.list(true), [])
		// answered a while ago, its card is gone
		assert.deepStrictEqual(cards(NOW + 3 + ANSWERED_SHOWN), [])
	})

	it("is not made again once dismissed, nor twice, and one that can't be kept is refused at once", () => {
		const { suggest, cards, answer } = world()
		suggest("s1")
		suggest("s1")
		assert.strictEqual(cards().length, 1)
		assert.strictEqual(
			tag(() => suggest("s2", { what: "list  what is DUE." })),
			"Changed",
		)
		answer(cards()[0]?.id, "dismiss")
		assert.strictEqual(
			tag(() => suggest("s3")),
			"Changed",
		)
		answer(cards()[0]?.id, "undo")
		assert.strictEqual(cards()[0]?.state, "open")
		assert.strictEqual(
			tag(() => suggest("s4", { what: "Often", cron: "* * * * *" })),
			"BadInput",
		)
		assert.strictEqual(
			tag(() => suggest("s5", { what: " " })),
			"BadInput",
		)
	})

	it("waits with a few others at most: the oldest falls away", () => {
		const { suggest, cards, answer } = world()
		suggest("first", { what: "The first" })
		const first = cards()[0]?.id
		for (let index = 0; index < SUGGESTIONS_OPEN; index += 1) {
			suggest(`s${index}`, { what: `Number ${index}` })
		}
		assert.deepStrictEqual(
			cards().map((card) => card.words),
			["Number 0", "Number 1", "Number 2", "Number 3", "Number 4"],
		)
		assert.strictEqual(
			tag(() => answer(first, "add")),
			"Changed",
		)
	})
})

describe("an issue a bot offers to take", () => {
	it("starts the bot's session on it at its person's press, as their delegation does", () => {
		const { board, offer, cards, answer } = world()
		board.projects.create({ id: "p1", title: "Web" }, person(ADA, 5), "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 5), "p1r")
		board.issues.edit("i1", "project", null, "p1", person(ADA, 6), "i1p")
		offer("o1")
		const [card] = cards()
		assert.lengthOf(board.code.list(ADA, { issue: "i1" }, { take: 10 }).entries, 0)
		answer(card?.id, "add")
		const [session] = board.code.list(ADA, { issue: "i1" }, { take: 10 }).entries
		assert.strictEqual(session?.issue, "i1")
		assert.strictEqual(session?.owner, ADA)
	})

	it("is given to it at its person's press, as them, and Undo puts it back", () => {
		const { board, offer, cards, answer } = world()
		offer("o1")
		const [card] = cards()
		assert.deepStrictEqual(card?.of, {
			_tag: "Work",
			issue: "i1",
			number: 1,
			title: "Fix the crash",
		})
		assert.isNull(board.issues.get("i1")?.delegate)
		answer(card?.id, "add")
		assert.strictEqual(board.issues.get("i1")?.delegate, MAX)
		const line = board.history("issue", "i1").findLast((each) => each.field === "delegate")
		assert.deepStrictEqual([line?.by, line?.kind], [ADA, "person"])
		answer(card?.id, "undo")
		assert.isNull(board.issues.get("i1")?.delegate)
		answer(card?.id, "dismiss")
		assert.strictEqual(
			tag(() => offer("o2")),
			"Changed",
		)
	})

	it("falls away when the issue is finished before its person answers", () => {
		const { board, offer, cards, answer } = world()
		offer("o1")
		const id = cards()[0]?.id
		board.issues.edit(
			"i1",
			"status",
			board.issues.get("i1")?.status ?? "",
			"done",
			person(ADA, NOW + 1),
			"done",
		)
		assert.deepStrictEqual(cards(), [])
		assert.strictEqual(
			tag(() => answer(id, "add")),
			"Changed",
		)
		assert.strictEqual(
			tag(() => offer("o2")),
			"BadInput",
		)
	})
})

describe("a main bot's check-in", () => {
	it("is off until its person turns it on, for one bot at a time, at most once a day", () => {
		const { board } = world()
		const on = (bot: string) => board.botSuggestions.checkIn(bot, person(ADA, NOW))
		const set = (bot: string, to: boolean, by = ADA) =>
			board.botSuggestions.setCheckIn(bot, to, "Europe/London", person(by, NOW))
		assert.deepStrictEqual(on(MAX), { on: false, task: null, other: null })
		assert.deepStrictEqual(board.tasks.of(MAX, ADA), [])
		assert.strictEqual(
			tag(() => set(MAX, true, BEN)),
			"NotFound",
		)

		set(MAX, true)
		const [task] = board.tasks.of(MAX, ADA)
		assert.deepStrictEqual([task?.cron, task?.timezone], ["0 9 * * 1-5", "Europe/London"])
		assert.strictEqual(task?.nextAt, NOW + HOUR)
		const move = (cron: string) => board.tasks.edit(task?.id ?? "", { cron }, person(ADA, NOW))
		assert.strictEqual(
			tag(() => move("0 9,17 * * *")),
			"BadInput",
		)
		assert.strictEqual(
			tag(() => move("*/30 * * * *")),
			"BadInput",
		)
		assert.strictEqual(
			tag(() => move("30 7 * * *")),
			"ran",
		)

		// another is made the main one: the first checks in no more
		set(REX, true)
		assert.deepStrictEqual(board.tasks.of(MAX, ADA), [])
		assert.deepStrictEqual([on(MAX).on, on(MAX).other, on(REX).on], [false, "Rex", true])
		// turned off where it is not on, the main one stays
		set(MAX, false)
		assert.isTrue(on(REX).on)
		set(REX, false)
		assert.deepStrictEqual(board.tasks.of(REX, ADA), [])
	})

	it("is off again once its task is taken away", () => {
		const { board } = world()
		board.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, NOW))
		const { task } = board.botSuggestions.checkIn(MAX, person(ADA, NOW))
		board.tasks.remove(task ?? "", person(ADA, NOW))
		assert.isFalse(board.botSuggestions.checkIn(MAX, person(ADA, NOW)).on)
		board.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, NOW))
		assert.isTrue(board.botSuggestions.checkIn(MAX, person(ADA, NOW)).on)
	})

	const nine = NOW + HOUR
	const lines = (board: ReturnType<typeof world>["board"]) =>
		board.notices
			.inbox(ADA)
			.entries.filter((entry) => entry.subjectType === "bot")
			.map((entry) => entry.excerpt)

	for (const where of ["a chat of its own", "its conversation"] as const) {
		/** The check-in started, and what its run is told of at the end. */
		const started = () => {
			const made = world()
			const { board } = made
			if (where === "its conversation") {
				board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi", main: true }, person(ADA, NOW))
				board.hosted.attach(CHAT, "sesn_main", NOW)
				board.hosted.stood(CHAT, "idle", NOW)
			}
			board.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, NOW))
			const [own] = board.tasks.due(nine)
			const due = board.conversationRuns.due(nine)
			assert.lengthOf(due, where === "its conversation" ? 1 : 0)
			for (const { run } of due) {
				board.conversationRuns.sent(run.id, CHAT, nine)
			}
			const chat = own ?? CHAT
			if (own !== undefined) {
				board.hosted.attach(own, "sesn_own", nine)
			}
			assert.strictEqual(own === undefined, where === "its conversation")
			const before = lines(board).length
			return { ...made, chat, told: () => lines(board).slice(before) }
		}

		it(`makes no inbox line when it suggests nothing, in ${where}`, () => {
			const { board, chat, told } = started()
			board.tasks.told(chat, { _tag: "Said", text: "Nothing needs you." }, nine + 60_000)
			assert.deepStrictEqual(told(), [])
			// the answer is in the conversation all the same, and the run is over
			assert.strictEqual(board.hosted.chat(chat)?.standing, "idle")
		})

		it(`makes no row when it suggests something, in ${where}`, () => {
			const { board, chat, told, suggest, cards } = started()
			suggest("s1", {}, nine + 30_000)
			board.tasks.told(chat, { _tag: "Said", text: "One idea." }, nine + 60_000)
			// the suggestion is heard as a card, and the saying takes no row
			assert.deepStrictEqual(told(), [])
			assert.strictEqual(cards(nine + 60_001).length, 1)
		})

		it(`makes no row when it stops short, in ${where}`, () => {
			const { board, chat, told } = started()
			board.tasks.told(chat, { _tag: "Capped" }, nine + 60_000)
			assert.deepStrictEqual(told(), [])
		})
	}

	it("makes no row when its person tries it by hand, whatever it suggests", () => {
		const { board } = world()
		board.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, NOW))
		const { task } = board.botSuggestions.checkIn(MAX, person(ADA, NOW))
		const chat = board.tasks.runNow(task ?? "", person(ADA, NOW)).lastChat ?? ""
		board.hosted.attach(chat, "sesn_3", NOW)
		board.tasks.told(chat, { _tag: "Said", text: "Nothing needs you." }, NOW + 1)
		// tried by hand is told of all the same, and takes no row now
		assert.deepStrictEqual(lines(board), [])
	})

	it("makes no row for the bot's other tasks either", () => {
		const { board } = world()
		board.botSuggestions.setCheckIn(MAX, true, "UTC", person(ADA, NOW))
		const other = { bot: MAX, prompt: "What is due?", cron: "0 10 * * *", timezone: "UTC" }
		board.tasks.add({ ...other, id: `task_${"1".repeat(32)}` }, person(ADA, NOW))
		board.tasks.due(nine)
		const [chat = ""] = board.tasks.due(nine + HOUR)
		board.hosted.attach(chat, "sesn_2", nine + HOUR)
		board.tasks.told(chat, { _tag: "Said", text: "Nothing is due." }, nine + HOUR + 1)
		assert.deepStrictEqual(lines(board), [])
	})
})
