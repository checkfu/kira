import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Definition, limitsOf } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// How many of an automation's runs go at once, how many triggers wait, and what a trigger does when
// as many go as it takes. A flow of steps Kira runs itself is used, so its runs are listed in
// `work().local` with no agent service; the same rule decides a run on the host (`work().start`).

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

const flow = (limits: Partial<typeof Definition.Type> = {}): typeof Definition.Type => ({
	trigger: { kind: "webhook" },
	start: "pause",
	steps: { pause: { kind: "wait", seconds: 3600, next: null } },
	bot: BOT,
	budget: 0,
	...limits,
})

const setUp = (limits: Partial<typeof Definition.Type> = {}) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.automations.create({ id: "a1", title: "Waits" }, person(ADA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, flow(limits), person(ADA, 4), "d1")
	assert.deepStrictEqual(saved.problems, [])
	board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
	let sent = 0
	const deliver = () => {
		sent += 1
		return board.automations.delivered(
			"a1",
			{ _tag: "Carried", digest: `d${sent}` },
			`{"n":${sent}}`,
			10 + sent,
		)
	}
	/** the runs Kira would start now, by number */
	const starting = () =>
		board.automations
			.work()
			.local.filter((each) => each.fresh)
			.map((each) => each.run.number)
	/** starts every run that may, as the runner does */
	const startAll = () => {
		const now = starting()
		for (const each of board.automations.work().local.filter((one) => one.fresh)) {
			board.automations.startedHere(each.run.id, 100)
		}
		return now
	}
	return { board, deliver, starting, startAll }
}

describe("what an automation lets run at once", () => {
	it("is one run, and the rest wait their turn, as it always was", () => {
		const { board, deliver, startAll, starting } = setUp()
		deliver()
		deliver()
		deliver()
		assert.deepStrictEqual(startAll(), [1])
		assert.deepStrictEqual(starting(), [])
		board.automations.ended("a1.1", "done", 0, 200)
		assert.deepStrictEqual(startAll(), [2])
	})

	it("is as many as its concurrency, and a fourth waits for one to end", () => {
		const { board, deliver, startAll, starting } = setUp({ concurrency: 3 })
		for (let sent = 0; sent < 4; sent += 1) {
			deliver()
		}
		assert.deepStrictEqual(startAll(), [1, 2, 3])
		assert.deepStrictEqual(starting(), [])
		assert.deepStrictEqual(
			board.automations.work().local.map((each) => [each.run.number, each.fresh]),
			[
				[1, false],
				[2, false],
				[3, false],
			],
		)
		// one ends, and the fourth takes its place, but only that one
		board.automations.ended("a1.2", "done", 0, 200)
		assert.deepStrictEqual(startAll(), [4])
	})

	it("holds a test to one at a time, and a real run waits while a test goes", () => {
		const { board, deliver, startAll } = setUp({ concurrency: 3, trigger: { kind: "manual" } })
		board.automations.runNow("a1", person(ADA, 20), "k1", { dry: true })
		board.automations.runNow("a1", person(ADA, 21), "k2", { dry: true })
		deliver
		assert.deepStrictEqual(startAll(), [1])
		// a real run is queued behind the second test; neither goes while the first test does
		board.automations.runNow("a1", person(ADA, 22), "k3")
		assert.deepStrictEqual(startAll(), [])
		board.automations.ended("a1.1", "done", 0, 200)
		assert.deepStrictEqual(startAll(), [2])
		board.automations.ended("a1.2", "done", 0, 201)
		assert.deepStrictEqual(startAll(), [3])
	})
})

describe("what a trigger does when as many go as it takes", () => {
	it("is dropped, saying how many go, with whenBusy drop", () => {
		const { deliver, startAll } = setUp({ whenBusy: "drop" })
		deliver()
		startAll()
		const second = deliver()
		assert.strictEqual(second.outcome, "dropped")
		assert.include(second.outcome === "dropped" ? second.why : "", "1 run goes already")
	})

	it("is skipped, with whenBusy skip, and waits with queue", () => {
		const skipping = setUp({ whenBusy: "skip" })
		skipping.deliver()
		skipping.startAll()
		assert.strictEqual(skipping.deliver().outcome, "skipped")
		const queueing = setUp({ whenBusy: "queue" })
		queueing.deliver()
		queueing.startAll()
		assert.strictEqual(queueing.deliver().outcome, "admitted")
	})

	it("is dropped past queueMost, and only past it", () => {
		const { deliver } = setUp({ queueMost: 25 })
		const outcomes = Array.from({ length: 26 }, () => deliver().outcome)
		assert.strictEqual(
			outcomes.slice(0, 25).every((outcome) => outcome === "admitted"),
			true,
		)
		assert.strictEqual(outcomes[25], "dropped")
	})
})

describe("the limits of a definition", () => {
	it("are today's when left out, and kept within their bounds when set", () => {
		assert.deepStrictEqual(limitsOf(flow()), { concurrency: 1, queueMost: 20, whenBusy: "queue" })
		assert.strictEqual(
			limitsOf(flow({ trigger: { kind: "schedule", cron: "0 9 * * *", timezone: "UTC" } }))
				.whenBusy,
			"skip",
		)
		assert.isTrue(Schema.is(Definition)(flow({ concurrency: 5, queueMost: 500, whenBusy: "drop" })))
		assert.isFalse(Schema.is(Definition)(flow({ concurrency: 6 })))
		assert.isFalse(Schema.is(Definition)(flow({ concurrency: 0 })))
		assert.isFalse(Schema.is(Definition)(flow({ queueMost: 19 })))
		assert.isFalse(Schema.is(Definition)(flow({ queueMost: 501 })))
	})
})
