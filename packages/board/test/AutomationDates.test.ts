import { assert, describe, it } from "vitest"
import { WAITING_MOST } from "../src/AutomationPace.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An automation that starts by a record's date: its moment is the date and an offset, it starts
// one run, and only a date that moved starts another.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const DAY = 86_400_000
const at = (text: string) => Date.parse(text)
const START = at("2026-12-01T12:00:00Z")
const ada = (when = START) => person(ADA, when)

type DateTrigger = Extract<Definition["trigger"], { readonly kind: "date" }>

const withTrigger = (trigger: DateTrigger): Definition => ({
	trigger,
	start: "say",
	steps: { say: { kind: "agent", prompt: "Say {{trigger.body.key}} is due.", next: null } },
	bot: BOT,
	budget: 200,
})

/** Three days before an issue is due, at nine in London, unless it is done. */
const DUE_SOON: DateTrigger = {
	kind: "date",
	on: "issue",
	field: "due",
	offset: -3 * 24 * 60 + 9 * 60,
	timezone: "Europe/London",
	conditions: [{ field: "status", is: "todo" }],
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", person(ADA, 2))
	made.automations.create({ id: "a1", title: "Due soon" }, person(ADA, 3), "a1")
	return made
}

const turnedOn = (trigger: DateTrigger, when = START) => {
	const made = board()
	const saved = made.automations.saveDraft("a1", 0, withTrigger(trigger), ada(when), "d1")
	assert.deepStrictEqual(saved.problems, [])
	made.automations.turnOn("a1", 1, saved.digest, {}, ada(when), "on")
	return made
}

describe("an automation by a record's date", () => {
	it("starts one run three days before an issue is due, none when it is done, and one more when the day moves", () => {
		const made = turnedOn(DUE_SOON)
		const { automations, issues } = made
		issues.file({ id: "t1", title: "Ship", status: "todo", due: 20_261_210 }, ada(), "t1")
		issues.file({ id: "t2", title: "Shipped", status: "done", due: 20_261_210 }, ada(), "t2")
		const moment = at("2026-12-07T09:00:00Z")
		assert.strictEqual(automations.nextDate(START), moment)
		assert.deepStrictEqual(automations.tendDates(moment - 1), [])
		assert.deepStrictEqual(
			automations.tendDates(moment).map((each) => each.outcome),
			["admitted"],
		)
		const [run] = automations.runs("a1")
		assert.strictEqual(run?.triggerKey, `date:t1:due:20261210:${DUE_SOON.offset}`)
		assert.deepStrictEqual(run?.cause, { kind: "date", type: "issue", record: "t1", field: "due" })
		assert.deepStrictEqual(automations.tendDates(moment + 60_000), [])
		// nothing about it changes but its day: that is a new moment
		issues.edit("t1", "due", 20_261_210, 20_261_215, ada(moment + 70_000), "moved")
		assert.strictEqual(automations.nextDate(moment + 70_000), at("2026-12-12T09:00:00Z"))
		automations.tendDates(at("2026-12-12T09:00:30Z"))
		assert.deepStrictEqual(
			automations.runs("a1").map((each) => each.triggerKey),
			[`date:t1:due:20261215:${DUE_SOON.offset}`, `date:t1:due:20261210:${DUE_SOON.offset}`],
		)
	})

	for (const [when, due, offset, expected] of [
		["three days before at nine", 20_270_315, DUE_SOON.offset, "2027-03-12T09:00-05:00"],
		["on the day at nine", 20_270_314, 9 * 60, "2027-03-14T09:00-04:00"],
		["three days after at 00:30", 20_271_107, 3 * 1440 + 30, "2027-11-10T00:30-05:00"],
		["a day before at the skipped 02:30", 20_270_315, -1440 + 150, "2027-03-14T03:30-04:00"],
		["a day before at the first 01:30", 20_271_108, -1440 + 90, "2027-11-07T01:30-04:00"],
	] as const) {
		it(`runs once by New York's clock ${when}`, () => {
			const { automations, issues } = turnedOn({
				...DUE_SOON,
				timezone: "America/New_York",
				offset,
			})
			issues.file({ id: "t1", title: "Ship", status: "todo", due }, ada(), "t1")
			const moment = at(expected)
			assert.strictEqual(automations.nextDate(START), moment)
			assert.deepStrictEqual(automations.tendDates(moment - 1), [])
			assert.strictEqual(automations.tendDates(moment)[0]?.outcome, "admitted")
			assert.deepStrictEqual(automations.tendDates(moment + 3_600_000), [])
			assert.lengthOf(automations.runs("a1"), 1)
		})
	}

	it("counts elapsed minutes from creation across a clock change", () => {
		const { automations, issues } = turnedOn({
			kind: "date",
			on: "issue",
			field: "created_at",
			offset: 24 * 60,
			timezone: "America/New_York",
		})
		const created = at("2027-03-13T09:00-05:00")
		issues.file({ id: "t1", title: "Ship" }, ada(created), "t1")
		assert.strictEqual(automations.nextDate(created), created + DAY)
		assert.strictEqual(automations.tendDates(created + DAY)[0]?.outcome, "admitted")
	})

	it("counts from the last change of an issue not touched for fourteen days", () => {
		const made = turnedOn({ kind: "date", on: "issue", field: "updated_at", offset: 14 * 24 * 60 })
		made.issues.file({ id: "t1", title: "Old" }, ada(START + 1000), "t1")
		made.issues.edit("t1", "title", "Old", "Older", ada(START + DAY), "e1")
		assert.deepStrictEqual(made.automations.tendDates(START + 14 * DAY + 2000), [])
		assert.strictEqual(made.automations.nextDate(START + 14 * DAY + 2000), START + 15 * DAY)
		assert.strictEqual(made.automations.tendDates(START + 15 * DAY).length, 1)
	})

	it("stops at the waiting cap without dropping one, and goes on from there", () => {
		const made = turnedOn(DUE_SOON)
		for (let each = 0; each < WAITING_MOST + 5; each += 1) {
			made.issues.file(
				{ id: `t${each}`, title: `Due ${each}`, status: "todo", due: 20_261_210 },
				ada(),
				`t${each}`,
			)
		}
		const moment = at("2026-12-07T09:00:00Z")
		assert.strictEqual(made.automations.tendDates(moment).length, WAITING_MOST)
		// asked again in a minute, not at once: nothing is lost and nothing spins
		assert.strictEqual(made.automations.nextDate(moment), moment + 60_000)
		for (const run of made.automations.runs("a1", 3)) {
			made.automations.stop(run.id, ada(moment + 1), `stop:${run.id}`)
		}
		assert.strictEqual(made.automations.tendDates(moment + 60_000).length, 3)
		assert.strictEqual(
			made.automations.triggers("a1").filter((each) => each.outcome === "dropped").length,
			0,
		)
	})

	it("leaves a moment missed by more than two days, and one before it was turned on", () => {
		const made = turnedOn(DUE_SOON)
		made.issues.file({ id: "t1", title: "Ship", status: "todo", due: 20_261_210 }, ada(), "t1")
		made.issues.file({ id: "t2", title: "Soon", status: "todo", due: 20_261_202 }, ada(), "t2")
		assert.deepStrictEqual(made.automations.tendDates(at("2026-12-09T09:00:01Z")), [])
		assert.strictEqual(made.automations.nextDate(at("2026-12-09T09:00:01Z")), null)
	})

	it("neither looks nor asks to while automations are paused", () => {
		const made = turnedOn(DUE_SOON)
		made.issues.file({ id: "t1", title: "Ship", status: "todo", due: 20_261_210 }, ada(), "t1")
		made.automations.pause(true, ada(START + 1), "pause")
		assert.strictEqual(made.automations.nextDate(START + 2), null)
		assert.deepStrictEqual(made.automations.tendDates(at("2026-12-07T09:00:00Z")), [])
	})

	it("says a date its records don't have, and a moment before one is made", () => {
		const made = board()
		const problems = (trigger: DateTrigger, was: number) =>
			made.automations
				.saveDraft("a1", was, withTrigger(trigger), ada(), `d${was}`)
				.problems.map((problem) => problem.why)
		assert.deepStrictEqual(problems({ kind: "date", on: "project", field: "due", offset: 0 }, 0), [
			"It starts by due, which isn't a date its records have.",
		])
		assert.deepStrictEqual(
			problems({ kind: "date", on: "doc", field: "created_at", offset: -60 }, 1),
			["It starts before its record is made or changed, which can't be known: make it after."],
		)
	})

	// KIR-325: a date is not a change: nothing says what it was or who made it
	it("says a condition on what it was, or who made it, can never start a date's run", () => {
		const made = board()
		const saved = made.automations.saveDraft(
			"a1",
			0,
			withTrigger({
				...DUE_SOON,
				conditions: [
					{ field: "was.status", is: "todo" },
					{ field: "by_kind", is: "person" },
					{ field: "status", is: "todo" },
				],
			}),
			ada(),
			"d1",
		)
		assert.deepStrictEqual(
			saved.problems.map((problem) => problem.why),
			[
				"Its trigger asks about was.status, but a date is not a change: nothing says what it was or who made it, so it never starts.",
				"Its trigger asks about by_kind, but a date is not a change: nothing says what it was or who made it, so it never starts.",
			],
		)
	})
})
