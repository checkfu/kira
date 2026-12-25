import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { WAITED_MOST } from "../src/ApprovalsWaiting.ts"
import { STEP_HELD } from "../src/Approvals.ts"
import type { Definition, EventWhen } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot's ask for a yes that nobody answers, as what starts an automation: once for each ask, when
// it has waited as long as the trigger says, and never for one that is over by then.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const ZOE = `agent_${"b".repeat(32)}`
const BEN = `agent_${"d".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.bots.connect(MAX, "Max", person(ADA, 2))
	made.bots.connect(ZOE, "Zoe", person(ADA, 2))
	made.bots.connect(BEN, "Ben", person(BOB, 2))
	return made
}
type Made = ReturnType<typeof board>

const definition = (runsAs: string, when: EventWhen): Definition => ({
	trigger: { kind: "event", on: "bot", when },
	start: "look",
	steps: { look: { kind: "agent", prompt: "Remind them.", next: null } },
	bot: runsAs,
	budget: 25,
})

/** An automation that is on from T0, runs as this bot for its person, and waits this long. */
const listen = (made: Made, id: string, runsAs = ZOE, after?: number, owner = ADA) => {
	const when: EventWhen = {
		kind: "happens",
		event: "approval_waiting",
		...(after === undefined ? {} : { after }),
	}
	made.automations.create({ id, title: id }, person(owner, 4), id)
	const saved = made.automations.saveDraft(
		id,
		0,
		definition(runsAs, when),
		person(owner, 5),
		`${id}:d`,
	)
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn(id, 1, saved.digest, {}, person(owner, T0), `${id}:on`)
	const sending = made.automations.work().send.find((each) => each.id === id)
	made.automations.sent(id, `aut_${id}`, sending?.digest ?? "")
}

const ask = (
	made: Made,
	id: string,
	at: number,
	command = "TableRemoveColumn",
	shown = "Table: Leads\nTakes: the column Size",
) =>
	made.approvals.ask(
		{
			id,
			bot: MAX,
			for: ADA,
			day: "2026-12-14",
			why: "It is a big change.",
			held: { command, input: JSON.stringify({ id }), key: id },
			shown,
		},
		at,
	)

const runs = (made: Made, id = "a1") => made.automations.runs(id).length
const inputs = (made: Made) =>
	made.automations
		.work()
		.start.map(({ input }) => Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))(input))

describe("an ask for a yes that nobody answers", () => {
	it("starts one run an hour after it was asked, told what was asked and who may answer", () => {
		const made = board()
		listen(made, "a1")
		assert.isNull(made.automations.nextWaiting(T0))
		ask(made, "y1", T0 + 1)
		assert.strictEqual(made.automations.nextWaiting(T0 + 1), T0 + 1 + HOUR)
		made.automations.tendWaiting(T0 + HOUR)
		assert.strictEqual(runs(made), 0)
		made.automations.tendWaiting(T0 + 1 + HOUR)
		made.automations.tendWaiting(T0 + 2 * HOUR)
		assert.strictEqual(runs(made), 1)
		assert.isNull(made.automations.nextWaiting(T0 + 2 * HOUR))
		assert.deepInclude(inputs(made)[0], {
			type: "bot",
			change: "approval_waiting",
			name: "Max",
			approval: "y1",
			asked: "Take the column Size in Leads",
			may_answer: "Any member",
		})
	})

	it("waits as long as its trigger says, up to the day an ask lasts", () => {
		const made = board()
		listen(made, "a1", ZOE, 10)
		listen(made, "a2", ZOE, WAITED_MOST)
		ask(made, "y1", T0 + 1)
		made.automations.tendWaiting(T0 + 11 * MINUTE)
		assert.deepStrictEqual([runs(made), runs(made, "a2")], [1, 0])
		made.automations.tendWaiting(T0 + DAY - MINUTE + 1)
		assert.deepStrictEqual([runs(made), runs(made, "a2")], [1, 1])
	})

	it("never for one answered, taken back or expired by then, or an automation's own step", () => {
		const made = board()
		listen(made, "a1")
		ask(made, "y1", T0 + 1)
		ask(made, "y2", T0 + 2)
		ask(made, "y3", T0 + 3, STEP_HELD)
		made.approvals.settle("y1", "denied", ADA, T0 + 10, null)
		made.approvals.settle("y2", "withdrawn", null, T0 + 11, null)
		made.automations.tendWaiting(T0 + 2 * HOUR)
		// nothing was awake for two days: what expired meanwhile is not caught up
		ask(made, "y4", T0 + 3 * HOUR)
		made.automations.tendWaiting(T0 + 3 * DAY)
		assert.strictEqual(runs(made), 0)
	})

	it("says a coding session's words only to a run for the person it waits on", () => {
		const made = board()
		listen(made, "a1", ZOE)
		listen(made, "a2", BEN, undefined, BOB)
		ask(made, "y1", T0 + 1, "CodeStart", "Machine: Ada's\n\nSECRET words")
		made.automations.tendWaiting(T0 + 2 * HOUR)
		const given = inputs(made)
		assert.lengthOf(given, 2)
		const said = given.map((each) => JSON.stringify(each))
		assert.lengthOf(
			said.filter((each) => each.includes("SECRET")),
			1,
		)
		for (const [id, asked] of [
			["a1", "Start a coding session: “SECRET words”"],
			["a2", "Start a coding session"],
		] as const) {
			const sent = made.automations.work().start.find(({ run }) => run.automation === id)
			assert.include(sent?.input, JSON.stringify(asked))
			assert.include(sent?.input, "Only Ada")
		}
	})

	it("marks a run as from outside when the bot that asks isn't trusted", () => {
		const made = board()
		listen(made, "a1")
		ask(made, "y1", T0 + 1)
		made.bots.set(MAX, "trusted", false, person(ADA, T0 + 2))
		made.automations.tendWaiting(T0 + 2 * HOUR)
		assert.isTrue(made.automations.runs("a1")[0]?.outside)
	})

	it("never goes round: what its own run asked for does not start it again", () => {
		const made = board()
		listen(made, "a1", MAX)
		listen(made, "a2", ZOE)
		ask(made, "y1", T0 + 1)
		made.automations.tendWaiting(T0 + 2 * HOUR)
		assert.deepStrictEqual([runs(made), runs(made, "a2")], [1, 1])
		made.automations.started("a1.1", "run_1", T0 + 2 * HOUR)
		ask(made, "y2", T0 + 2 * HOUR + 1)
		made.automations.ended("a1.1", "done", 5, T0 + 2 * HOUR + 2)
		made.automations.tendWaiting(T0 + 4 * HOUR)
		assert.deepStrictEqual([runs(made), runs(made, "a2")], [1, 2])
	})

	it("refuses to wait for anything else", () => {
		const made = board()
		made.automations.create({ id: "a1", title: "a1" }, person(ADA, 4), "a1")
		const { problems } = made.automations.saveDraft(
			"a1",
			0,
			definition(ZOE, { kind: "happens", event: "mentioned", after: 5 }),
			person(ADA, 5),
			"d",
		)
		assert.include(problems[0]?.why, "only approval_waiting waits")
	})
})
