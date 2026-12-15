import { assert, describe, it } from "vitest"
import { eventsIn } from "../src/AutomationEvents.ts"
import { startsNothing } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Projects take no updates any more. What was posted while they did stays in its table, and what
// tells of it still reads: its line in history, the notice it left, an automation that waited for one.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)

/** A workspace from then: a project with one update posted on it, as it was written, and told. */
const before = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", ada(1))
	made.people.invite(BEN, ada(1))
	made.people.join(BEN, "Ben", person(BEN, 1))
	made.projects.create({ id: "p", title: "Launch" }, ada(2), "k0")
	sql.run(
		"INSERT INTO updates (id, project, author, by, health, description, created_at, updated_at) VALUES ('u1', 'p', ?, ?, 'at_risk', 'the heron is late', 10, 10)",
		BEN,
		BEN,
	)
	sql.run(
		"INSERT INTO changes (key, type, record, field, was, now, by, kind, on_behalf, door, at, undoes) VALUES ('posted', 'update', 'u1', 'created', NULL, ?, ?, 'person', NULL, 'screen', 10, NULL)",
		JSON.stringify({ project: "p", health: "at_risk", description: "the heron is late" }),
		BEN,
	)
	sql.run(
		"INSERT INTO notices (person, subject_type, subject, state) VALUES (?, 'project', 'p', 'unread')",
		ADA,
	)
	sql.run(
		"INSERT INTO notice_causes (notice, seq, reason, source_type, source, live) SELECT notices.id, changes.seq, 'update', 'update', 'u1', 1 FROM notices, changes WHERE changes.key = 'posted'",
	)
	return made
}

describe("a project update from before", () => {
	it("still reads as its line in history, in everything that changed and in the inbox it was told to", () => {
		const made = before()
		const [line] = made.history("update", "u1")
		assert.deepInclude(line, { type: "update", record: "u1", field: "created", by: BEN })
		assert.isTrue(made.changesSince(0, 100, ADA).some(({ type }) => type === "update"))
		const [entry] = made.notices.inbox(ADA).entries
		assert.deepInclude(entry, {
			subjectType: "project",
			title: "Launch",
			reason: "update",
			excerpt: "the heron is late",
		})
		assert.strictEqual(made.projectOfUpdate("u1"), "p")
	})

	it("gives its project no health, and can still be undone", () => {
		const made = before()
		assert.isNull(made.projects.list({}, { take: 5 }).entries[0]?.health)
		made.undo(made.history("update", "u1")[0]?.seq ?? 0, person(BEN, 20), "undo")
		assert.strictEqual(made.history("update", "u1").length, 2)
	})

	it("goes with its project when that is erased: no row, and its words nowhere", () => {
		const made = before()
		made.projects.edit("p", "archived", false, true, ada(30), "k2")
		made.projects.purge("p", ada(31), "k3")
		assert.isUndefined(made.projectOfUpdate("u1"))
		assert.isFalse(JSON.stringify(made.backup()).includes("heron"))
	})

	it("is an event nobody can pick, and an automation that waits for one says nothing starts it", () => {
		const made = before()
		assert.isFalse(eventsIn("projects").some(({ on }) => on === "update"))
		assert.isTrue(eventsIn("projects").some(({ on }) => on === "project"))
		const trigger = {
			kind: "event",
			on: "update",
			when: { kind: "created" },
			conditions: [{ field: "health", is: "at_risk" }],
		} as const
		made.bots.connect(BOT, "Claude", ada(2))
		made.automations.create({ id: "a1", title: "Listens" }, ada(4), "a1")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{
				trigger,
				start: "look",
				steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
				bot: BOT,
				budget: 25,
			},
			ada(5),
			"d1",
		)
		assert.deepStrictEqual(saved.problems, [
			{
				step: null,
				why: "It waits for a project update, and Kira has none any more, so nothing starts it. Pick another event.",
			},
		])
		assert.strictEqual(startsNothing(trigger), saved.problems[0]?.why)
		assert.isUndefined(startsNothing({ kind: "event", on: "project", when: { kind: "created" } }))
	})
})
