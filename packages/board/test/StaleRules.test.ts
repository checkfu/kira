import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { isRefused } from "../src/Refused.ts"
import { monthsBefore, STALE_AT_ONCE, STALE_EVERY, STALE_MORE_IN } from "../src/StaleRules.ts"
import type { StaleAfter } from "../src/StaleRules.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The built-in rules for issues nobody touches: what they change, what they leave, and how it is
// put back.

const ADA = "ada@example.com"
const THEN = Date.UTC(2026, 0, 10)
const NOW = Date.UTC(2026, 11, 14)
const ada = (at: number) => person(ADA, at)
const CLOSES: StaleAfter = { _tag: "After", months: 6, statuses: ["backlog", "todo"] }
const ARCHIVES: StaleAfter = { _tag: "After", months: 3, statuses: ["done", "canceled"] }

/** Ada; a project; and an old issue in each of the statuses that matter, with one in the project. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.projects.create({ id: "p1", title: "Web" }, ada(2), "p1")
	for (const [id, status, project] of [
		["old", "todo", null],
		["working", "in_progress", null],
		["finished", "done", null],
		["in_p1", "todo", "p1"],
	] as const) {
		made.issues.file({ id, title: id, status, project }, ada(THEN), id)
	}
	return made
}
const statusOf = (made: ReturnType<typeof board>, id: string) => made.issues.get(id)?.status

describe("the rules for stale issues", () => {
	it("do nothing until a person turns one on, and only a person may", () => {
		const made = board()
		assert.isNull(made.stale.nextDue(NOW))
		assert.deepStrictEqual(made.stale.tend(NOW), [])
		try {
			made.stale.set(
				"close_stale",
				null,
				CLOSES,
				{ ...ada(NOW), by: "agent_x", kind: "agent", for: ADA, door: "mcp" },
				"k",
			)
			assert.fail("an agent set it")
		} catch (error) {
			assert.strictEqual(isRefused(error) ? error.tag : String(error), "PeopleOnly")
		}
	})

	it("closes what nobody touched, says why, and one undo reopens it for as long again", () => {
		const made = board()
		assert.strictEqual(made.stale.count("close_stale", null, CLOSES, NOW), 2)
		made.stale.set("close_stale", null, CLOSES, ada(NOW), "on")
		assert.strictEqual(made.stale.nextDue(NOW), NOW)
		assert.deepStrictEqual(made.stale.tend(NOW), ["in_p1", "old"])
		assert.strictEqual(statusOf(made, "old"), "canceled")
		assert.strictEqual(statusOf(made, "working"), "in_progress")
		assert.include(made.messages.thread("issue", "old")[0]?.body, "for 6 months")
		const line = made.history("issue", "old").at(-1)
		assert.deepInclude(line, { field: "status", by: "close_stale", kind: "system" })
		made.undo(line?.seq ?? 0, ada(NOW + 1), "undo")
		assert.strictEqual(statusOf(made, "old"), "todo")
		assert.strictEqual(made.stale.nextDue(NOW), NOW + STALE_EVERY)
		assert.deepStrictEqual(made.stale.tend(NOW + STALE_EVERY), [])
	})

	it("leaves one somebody wrote on, and one with a sub-issue still open", () => {
		const made = board()
		made.messages.post(
			{ id: "m1", homeType: "issue", home: "old", body: "Still true" },
			ada(NOW - 1000),
			"m1",
		)
		made.issues.file({ id: "below", title: "Below", parent: "in_p1" }, ada(NOW - 1000), "below")
		assert.strictEqual(made.stale.count("close_stale", null, CLOSES, NOW), 0)
	})

	it("leaves one that is due today or later, until its day has gone", () => {
		const made = board()
		made.issues.edit("old", "due", null, 20_261_214, ada(THEN), "today")
		made.issues.edit("in_p1", "due", null, 20_261_201, ada(THEN), "gone")
		assert.strictEqual(made.stale.count("close_stale", null, CLOSES, NOW), 1)
		made.stale.set("close_stale", null, CLOSES, ada(NOW), "on")
		assert.deepStrictEqual(made.stale.tend(NOW), ["in_p1"])
		assert.deepStrictEqual(made.stale.tend(NOW + 2 * STALE_EVERY), ["old"])
	})

	it("does in a project what was set for it, in the place of everywhere", () => {
		const made = board()
		made.stale.set("close_stale", null, CLOSES, ada(NOW), "on")
		made.stale.set("close_stale", "p1", { _tag: "Off" }, ada(NOW), "off")
		assert.strictEqual(made.stale.count("close_stale", null, CLOSES, NOW), 1)
		assert.strictEqual(made.stale.count("close_stale", "p1", CLOSES, NOW), 1)
		assert.deepStrictEqual(made.stale.tend(NOW), ["old"])
	})

	it("archives what is finished, never what is below it and isn't", () => {
		const made = board()
		made.issues.file({ id: "below", title: "Below", parent: "finished" }, ada(THEN), "below")
		made.stale.set("archive_finished", null, ARCHIVES, ada(NOW), "on")
		assert.deepStrictEqual(made.stale.tend(NOW), [])
		made.issues.edit("below", "archived", false, true, ada(NOW), "away")
		assert.deepStrictEqual(made.stale.tend(NOW + 1), ["finished"])
		assert.strictEqual(made.issues.get("finished")?.archived, true)
		assert.strictEqual(made.history("issue", "finished").at(-1)?.by, "archive_finished")
	})

	it("goes a few at a time, and waits while automations are paused", () => {
		const made = board()
		for (let each = 0; each < STALE_AT_ONCE; each += 1) {
			made.issues.file({ id: `i${each}`, title: "x", status: "todo" }, ada(THEN), `i${each}`)
		}
		made.stale.set("close_stale", null, CLOSES, ada(NOW), "on")
		made.automations.pause(true, ada(NOW), "pause")
		assert.isNull(made.stale.nextDue(NOW))
		assert.deepStrictEqual(made.stale.tend(NOW), [])
		made.automations.pause(false, ada(NOW), "go")
		assert.strictEqual(made.stale.tend(NOW).length, STALE_AT_ONCE)
		assert.strictEqual(made.stale.nextDue(NOW), NOW + STALE_MORE_IN)
		assert.strictEqual(made.stale.tend(NOW + STALE_MORE_IN).length, 2)
	})

	it("counts in calendar months", () => {
		assert.strictEqual(monthsBefore(Date.UTC(2026, 2, 31), 1), Date.UTC(2026, 1, 28))
		assert.strictEqual(monthsBefore(Date.UTC(2026, 0, 15, 9), 2), Date.UTC(2025, 10, 15, 9))
	})
})
