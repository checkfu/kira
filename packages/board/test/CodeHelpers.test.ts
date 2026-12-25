import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import { SAME_START } from "../src/CodeHelpers.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { AgentOptions } from "../src/MachineWords.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A session that starts others: only where its person let it, never past what it may do itself.

const ADA = "ada@example.com"
const MINI = `machine_${"a".repeat(32)}`
const BOT = `agent_${"b".repeat(32)}`
const AT = 1_800_000_000_000
const ada = (at: number) => person(ADA, at)
const WORKS: AgentOptions = {
	modes: {
		current: "plan",
		offered: [
			{ id: "default", name: "Default" },
			{ id: "plan", name: "Plan" },
		],
	},
	options: [
		{
			id: "model",
			name: "Model",
			kind: "model",
			current: "big",
			choices: [
				{ id: "big", name: "Big" },
				{ id: "small", name: "Small" },
			],
		},
	],
	commands: [],
}

/** A session at work on Ada's machine with kira's tools, let start others or not. */
const led = (mayStart = true) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada(1))
	board.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	board.machines.saidAcp(MINI, true)
	board.machines.saidConnector(MINI, "0.2.1")
	board.projects.create({ id: "p", title: "Ship" }, ada(3), "p")
	board.code.start(
		{
			id: "lead",
			title: "Lead",
			project: "p",
			machine: MINI,
			harness: "acp",
			agent: "claude",
			agentName: "Claude",
			tools: true,
			...(mayStart ? { mayStart: true } : {}),
		},
		ada(4),
		"lead",
	)
	board.code.placed("lead", "agent", ada(5), "placed")
	board.code.told("lead", "working", ada(6), 6)
	board.code.offers("lead", WORKS, ada(7))
	board.codeKeys.keyed("lead", MINI, { digest: "d", bot: BOT }, 8)
	const door = makeDoor(board)
	let ids = 0
	const callOf = (code: string | undefined, at = AT): DoorCall => ({
		actor: board.bots.admit(ADA, BOT, "mcp", at),
		code,
		link: (path) => path,
		newId: (type) => `${type}_${String((ids += 1)).padStart(3, "0")}`,
	})
	const start = (
		key: string,
		input: Readonly<Record<string, string>> = {},
		code: string | undefined = "lead",
	) => {
		const result = answering(() =>
			door.act(
				{ command: "CodeStart", input: { prompt: `Do ${key}`, ...input }, key },
				callOf(code),
			),
		)
		return Result.isFailure(result)
			? `${result.failure.refused}: ${result.failure.reason}`
			: result.success.done
	}
	const say = (to: string, key: string, code = "lead") => {
		const result = answering(() =>
			door.act({ command: "CodeSay", input: { code: to, text: `Say ${key}` }, key }, callOf(code)),
		)
		return Result.isFailure(result)
			? `${result.failure.refused}: ${result.failure.reason}`
			: result.success.done
	}
	const helpers = () => board.code.helpers.of("lead")
	/** One it started, its agent running and at rest. */
	const rested = (key: string) => {
		start(key)
		const id = helpers().at(-1)?.id ?? ""
		board.code.placed(id, "agent", ada(10), `placed:${id}`)
		// its machine says how its agent works, as it began
		board.code.offers(id, WORKS, ada(11))
		board.code.told(id, "working", ada(11), 11)
		board.code.told(id, "idle", ada(12), 12)
		return id
	}
	const waiting = (id: string) => board.codeWaiting.list(id, ada(AT))
	return { board, sql, door, callOf, start, say, helpers, rested, waiting }
}

describe("a session that starts another", () => {
	it("starts one more of its person's, where and as it works itself, with no tools of kira's", () => {
		const { board, start, helpers } = led()
		assert.include(start("one"), "Started")
		// the same call again is the same session
		assert.include(start("one"), "ran before")
		const [helper, ...rest] = helpers()
		assert.strictEqual(rest.length, 0)
		assert.deepStrictEqual(
			[helper?.owner, helper?.startedBy, helper?.machine, helper?.project, helper?.agentName],
			[ADA, "lead", MINI, "p", "Claude"],
		)
		const id = helper?.id ?? ""
		assert.isFalse(board.codeKeys.given(id))
		assert.strictEqual(board.code.agentOf(id), "claude")
		assert.deepStrictEqual(board.code.beginsAs(id), { mode: "plan", set: { model: "big" } })
	})

	it("starts no second when it asks again without a key, having heard no answer", () => {
		const { board, door, callOf, helpers } = led()
		const ask = (more: Readonly<Record<string, string>> = {}, key?: string, at = AT) =>
			door.act(
				{
					command: "CodeStart",
					input: { prompt: "Do it", ...more },
					...(key === undefined ? {} : { key }),
				},
				callOf("lead", at),
			)
		const first = ask()
		const again = ask()
		assert.strictEqual(again.code, first.code)
		assert.include(again.done, "nothing new was started")
		assert.strictEqual(helpers().length, 1)
		// another like it is asked for by a key, and other words or another start are another's
		ask({}, "second")
		ask({ title: "Else" })
		assert.strictEqual(helpers().length, 3)
		// long after, it is meant
		ask({}, undefined, AT + SAME_START)
		assert.strictEqual(helpers().length, 4)
		// one that never started is started again
		for (const { id } of helpers()) {
			board.code.told(id, "ended", ada(AT + SAME_START), AT + SAME_START, "other")
		}
		assert.notInclude(ask({}, undefined, AT + SAME_START + 1).done, "nothing new")
	})

	it("is told the new one's id, which CodeSay and get take", () => {
		const { door, callOf, helpers } = led()
		const started = door.act({ command: "CodeStart", input: { prompt: "Do it" } }, callOf("lead"))
		assert.isDefined(started.code)
		assert.strictEqual(started.code, helpers()[0]?.id)
	})

	it("is refused where its person did not let it, and one that was started starts none", () => {
		const off = led(false)
		assert.include(off.start("one"), "may not start others")
		const { board, start, helpers } = led()
		start("one")
		assert.include(start("two", {}, helpers()[0]?.id), "starts none itself")
		assert.strictEqual(helpers().length, 1)
		// a session's key says nothing to another
		const { door, callOf } = off
		assert.isTrue(
			Result.isFailure(
				answering(() =>
					door.act({ command: "CodeSay", input: { code: "lead", text: "Hi" } }, callOf("lead")),
				),
			),
		)
		// nor does the key of one that may start others run a project's script
		const own = led()
		const ran = answering(() =>
			own.door.act(
				{ command: "CodeRun", input: { code: "lead", do: "start" } },
				own.callOf("lead"),
			),
		)
		assert.strictEqual(
			Result.isFailure(ran) ? ran.failure.refused : ran.success.done,
			"ReadOnlyAgent",
		)
		// nor stops one, though it started it
		const helper = own.rested("one")
		const stop = { command: "CodeStop" as const, input: { code: helper } }
		assert.isUndefined(own.door.stops(stop, own.callOf("lead")))
		const stopped = answering(() => own.door.act(stop, own.callOf("lead")))
		assert.strictEqual(
			Result.isFailure(stopped) ? stopped.failure.refused : stopped.success.done,
			"ReadOnlyAgent",
		)
		// and only its person lets one start others, with kira's tools
		const more = { title: "M", machine: MINI, harness: "acp", mayStart: true } as const
		assert.isTrue(
			Result.isFailure(answering(() => board.code.start({ ...more, id: "m" }, ada(9), "m"))),
		)
	})

	it("chooses nothing of where or how it runs, and starts none from an old connector", () => {
		const { board, start, helpers } = led()
		assert.include(start("one", { harness: "acp", agent: "other" }), "runs as yours does")
		assert.include(start("two", { project: "Ship" }), "runs as yours does")
		board.machines.saidConnector(MINI, "0.2.0")
		assert.include(start("three"), "too old")
		assert.strictEqual(helpers().length, 0)
	})

	it("has at most four at work at once", () => {
		const { board, start, helpers } = led()
		for (const key of ["one", "two", "three", "four"]) {
			assert.include(start(key), "Started")
		}
		assert.include(start("five"), "TooMany")
		// one whose agent rests makes room
		const id = helpers()[0]?.id ?? ""
		board.code.placed(id, "agent", ada(20), "p1")
		board.code.told(id, "idle", ada(21), 21)
		assert.include(start("five"), "Started")
		assert.include(start("six"), "TooMany")
	})

	it("keeps how one is to begin in a backup, where it had not begun", () => {
		const { sql, start, helpers } = led()
		start("one")
		const id = helpers()[0]?.id
		assert.strictEqual(
			backup(sql).tables["code_sessions"]?.find((row) => row["id"] === id)?.["begins"],
			'{"mode":"plan","set":{"model":"big"}}',
		)
	})

	it("waits for its person once ten were started that day, and runs as its own on their yes", () => {
		const { board, door, callOf, start, helpers } = led()
		for (let one = 0; one < 10; one += 1) {
			assert.include(start(`k${one}`), "Started")
			board.code.edit(helpers()[one]?.id ?? "", "archived", false, true, ada(30 + one), `a${one}`)
		}
		assert.include(start("more"), "NeedsApproval")
		const [asked, ...rest] = door.inbox(ada(AT))
		assert.strictEqual(rest.length, 0)
		assert.include(asked?.shown ?? "", "Started by: Lead")
		assert.include(asked?.shown ?? "", "Works as: Plan")
		// its own agent can't say yes
		assert.isTrue(
			Result.isFailure(answering(() => door.answer(asked?.id ?? "", true, callOf("lead").actor))),
		)
		assert.strictEqual(door.answer(asked?.id ?? "", true, ada(AT + 1)).state, "used")
		assert.strictEqual(helpers().length, 11)
		assert.strictEqual(helpers().at(-1)?.startedBy, "lead")
	})

	it("waits when it read words from outside, and a yes after it ended starts nothing", () => {
		const { board, door, start, helpers } = led()
		board.bots.mark(BOT, AT, "a page")
		assert.include(start("one"), "NeedsApproval")
		board.code.told("lead", "ended", ada(AT), AT)
		const [asked] = door.inbox(ada(AT))
		assert.strictEqual(door.answer(asked?.id ?? "", true, ada(AT + 1)).state, "failed")
		assert.strictEqual(helpers().length, 0)
	})

	it("starts none on a yes once it works another way than the card said", () => {
		const { board, door, start, helpers } = led()
		board.bots.mark(BOT, AT, "a page")
		assert.include(start("one"), "NeedsApproval")
		const [asked] = door.inbox(ada(AT))
		assert.include(asked?.shown ?? "", "Works as: Plan")
		const offered = WORKS.modes?.offered ?? []
		board.code.offers("lead", { ...WORKS, modes: { current: "default", offered } }, ada(AT))
		assert.strictEqual(door.answer(asked?.id ?? "", true, ada(AT + 1)).state, "failed")
		assert.strictEqual(helpers().length, 0)
	})

	it("says more to one it started, and to no other", () => {
		const { board, say, rested, waiting } = led()
		const id = rested("one")
		assert.include(say(id, "a"), "Kept for")
		assert.deepStrictEqual(
			waiting(id).map(({ text, by }) => [text, by]),
			[["Say a", BOT]],
		)
		// one its person started, itself, and the one that started it
		board.code.start(
			{ id: "own", title: "Own", machine: MINI, harness: "acp", agent: "claude" },
			ada(20),
			"own",
		)
		board.code.placed("own", "agent", ada(21), "own placed")
		assert.include(say("own", "b"), "only to the ones it started")
		assert.include(say("lead", "c"), "only to the ones it started")
		assert.include(say("lead", "d", id), "says nothing to others")
		assert.deepStrictEqual([...waiting("own"), ...waiting("lead").filter((m) => m.by !== BOT)], [])
	})

	it("wakes one at rest only where fewer than four others are at work", () => {
		const { board, start, say, helpers, rested, waiting } = led()
		const id = rested("one")
		for (const key of ["two", "three", "four", "five"]) {
			assert.include(start(key), "Started")
		}
		assert.include(say(id, "a"), "TooMany")
		assert.deepStrictEqual(waiting(id), [])
		// one that could not start is not at work
		board.code.told(helpers().at(-1)?.id ?? "", "ended", ada(20), 20, "other")
		assert.include(say(id, "b"), "Kept for")
		assert.deepStrictEqual(
			waiting(id).map(({ text }) => text),
			["Say b"],
		)
	})

	it("asks its person first once the two no longer work the same way", () => {
		const { board, door, say, rested, waiting } = led()
		const id = rested("one")
		const freer = {
			...WORKS,
			modes: { current: "default", offered: WORKS.modes?.offered ?? [] },
		}
		board.code.offers(id, freer, ada(20))
		assert.include(say(id, "a"), "NeedsApproval")
		assert.strictEqual(waiting(id).length, 0)
		const [asked] = door.inbox(ada(AT))
		assert.include(asked?.shown ?? "", "Said by: Lead")
		assert.strictEqual(door.answer(asked?.id ?? "", true, ada(AT + 1)).state, "used")
		assert.strictEqual(waiting(id).length, 1)
		// another model is no more freedom
		board.code.offers(
			id,
			{ ...WORKS, options: WORKS.options.map((each) => ({ ...each, current: "small" })) },
			ada(21),
		)
		assert.include(say(id, "b"), "Kept for")
	})

	it("is told once how each it started stands now, and nothing of what its person did by hand", () => {
		const { board, rested, waiting } = led()
		const id = rested("one")
		assert.strictEqual(waiting("lead").length, 1)
		assert.include(waiting("lead")[0]?.text ?? "", "finished its turn")
		assert.strictEqual(waiting("lead")[0]?.by, BOT)
		// a newer word takes the place of one not sent
		board.code.told(id, "working", ada(13), 13)
		board.code.told(id, "waiting", ada(14), 14)
		assert.strictEqual(waiting("lead").length, 1)
		assert.include(waiting("lead")[0]?.text ?? "", "waits on its person")
		// and one on its way is left, with the newer behind it
		board.codeWaiting.claim(waiting("lead")[0]?.id ?? "", 15, "byItself")
		board.code.told(id, "ended", ada(16), 16)
		assert.strictEqual(waiting("lead").length, 2)
		const other = rested("two")
		const before = waiting("lead").length
		board.code.told(other, "working", ada(17), 17)
		board.code.told(other, "idle", ada(18), 18, undefined, "owner")
		assert.strictEqual(waiting("lead").length, before)
		// one that has ended is told nothing
		board.code.told("lead", "ended", ada(19), 19)
		board.code.told(other, "working", ada(20), 20)
		board.code.told(other, "idle", ada(21), 21)
		assert.strictEqual(waiting("lead").length, before)
	})

	it("leaves what it started standing when it is deleted", () => {
		const { board, start, helpers } = led()
		start("one")
		const id = helpers()[0]?.id ?? ""
		board.code.told("lead", "ended", ada(AT), AT)
		board.code.edit("lead", "archived", false, true, ada(AT + 1), "a")
		board.code.purge("lead", ada(AT + 2), "x")
		assert.isNull(board.code.get(id)?.startedBy)
		// one that had not begun is still told how to
		assert.deepStrictEqual(board.code.beginsAs(id), { mode: "plan", set: { model: "big" } })
	})
})
