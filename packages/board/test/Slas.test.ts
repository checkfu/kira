import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import type { NewSla } from "../src/Slas.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// How long an issue may take to reach a status: whose moment is kept, when it goes, and what
// automations are told.

const ADA = "ada@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const HOUR = 60 * 60_000
const START = Date.UTC(2026, 11, 14)
const ada = (at: number) => person(ADA, at)
const URGENT: NewSla = {
	id: "s1",
	project: null,
	conditions: [{ field: "priority", is: "urgent" }],
	to: "in_progress",
	hours: 4,
}

const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(CLAUDE, "Claude", ada(2))
	made.issues.file({ id: "before", title: "Old", priority: "urgent" }, ada(START - 1), "before")
	made.slas.keep(URGENT, ada(START), "sla")
	made.issues.file({ id: "i1", title: "Down", priority: "urgent" }, ada(START + HOUR), "i1")
	made.issues.file({ id: "i2", title: "Typo", priority: "low" }, ada(START + HOUR), "i2")
	return made
}
const by = (made: ReturnType<typeof board>, id: string) => made.issues.get(id)?.slaBy
const FILED = START + HOUR

describe("how long an issue may take", () => {
	it("is kept on the issues its rule is for, filed since, until they get there", () => {
		const made = board()
		assert.strictEqual(by(made, "i1"), FILED + 4 * HOUR)
		assert.isNull(by(made, "i2"))
		assert.isNull(by(made, "before"))
		assert.strictEqual(
			made.issues.list({}, { take: 10 }).entries.find((issue) => issue.id === "i1")?.slaBy,
			FILED + 4 * HOUR,
		)
		made.issues.edit("i1", "status", "backlog", "in_progress", ada(FILED + 1), "start")
		assert.isNull(by(made, "i1"))
		assert.isNull(made.slas.nextDue())
		// one that comes to meet the conditions later is counted from when it was filed all the same
		made.issues.edit("i2", "priority", "low", "urgent", ada(FILED + 2), "up")
		assert.strictEqual(by(made, "i2"), FILED + 4 * HOUR)
	})

	it("takes the soonest of its rules, and lets go of one taken away", () => {
		const made = board()
		made.slas.keep({ ...URGENT, id: "s2", conditions: [], hours: 2, to: "done" }, ada(START), "s2")
		assert.strictEqual(by(made, "i1"), FILED + 2 * HOUR)
		assert.strictEqual(by(made, "i2"), FILED + 2 * HOUR)
		made.slas.drop("s2", ada(FILED), "drop")
		assert.strictEqual(by(made, "i1"), FILED + 4 * HOUR)
		assert.isNull(by(made, "i2"))
	})

	it("tells automations once when three quarters has gone, and once when it is late", () => {
		const made = board()
		for (const event of ["sla_soon", "sla_breached"] as const) {
			made.automations.create({ id: event, title: event }, ada(START), event)
			const saved = made.automations.saveDraft(
				event,
				0,
				{
					trigger: { kind: "event", on: "issue", when: { kind: "happens", event } },
					start: "say",
					steps: { say: { kind: "agent", prompt: "Say so.", next: null } },
					bot: CLAUDE,
					budget: 50,
				},
				ada(START),
				`${event}-draft`,
			)
			assert.deepStrictEqual(saved.problems, [])
			made.automations.turnOn(event, 1, saved.digest, {}, ada(START), `${event}-on`)
		}
		const runs = () => ["sla_soon", "sla_breached"].map((id) => made.automations.runs(id).length)
		const soon = FILED + 3 * HOUR
		assert.strictEqual(made.slas.nextDue(), soon)
		made.slas.tend(soon - 1)
		assert.deepStrictEqual(runs(), [0, 0])
		made.slas.tend(soon)
		made.slas.tend(soon + 1)
		assert.deepStrictEqual(runs(), [1, 0])
		// the run is told which rule, by its id and in words
		const sent = made.automations.work().send.find((each) => each.id === "sla_soon")
		made.automations.sent("sla_soon", "aut_1", sent?.digest ?? "")
		assert.deepInclude(JSON.parse(String(made.automations.work().start[0]?.input)), {
			key: "KIR-2",
			sla_rule: "s1",
			sla: "In Progress within 4 hours",
		})
		assert.strictEqual(made.slas.nextDue(), FILED + 4 * HOUR)
		made.slas.tend(FILED + 4 * HOUR)
		made.slas.tend(FILED + 5 * HOUR)
		assert.deepStrictEqual(runs(), [1, 1])
		assert.isNull(made.slas.nextDue())
		// late, it still says by how much
		assert.strictEqual(by(made, "i1"), FILED + 4 * HOUR)
	})

	it("is for a project's issues, their sub-issues too as they move with them", () => {
		const made = board()
		made.projects.create({ id: "p1", title: "Web" }, ada(FILED), "p1")
		made.slas.keep({ ...URGENT, conditions: [], project: "p1" }, ada(FILED), "in-p1")
		made.issues.file({ id: "below", title: "Below", parent: "i1" }, ada(FILED), "below")
		assert.isNull(by(made, "below"))
		made.issues.edit("i1", "project", null, "p1", ada(FILED + 1), "move")
		assert.strictEqual(by(made, "below"), FILED + 4 * HOUR)
	})

	it("is a person's to set, on fields an issue has", () => {
		const made = board()
		const cases: ReadonlyArray<readonly [RefusalTag, () => void]> = [
			[
				"PeopleOnly",
				() =>
					made.slas.keep(URGENT, { by: CLAUDE, kind: "agent", for: ADA, door: "mcp", at: 5 }, "k1"),
			],
			[
				"BadInput",
				() => made.slas.keep({ ...URGENT, conditions: [{ field: "mood", is: "x" }] }, ada(5), "k2"),
			],
		]
		for (const [tag, refused] of cases) {
			try {
				refused()
				assert.fail("it was set")
			} catch (error) {
				assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
			}
		}
	})
})
