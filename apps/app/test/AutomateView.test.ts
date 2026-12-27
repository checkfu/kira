import { PLAIN_DISPLAY } from "@kira/board/Views"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
import { comesTo, queueOfView } from "../src/AutomateView.ts"
import { formOf, STARTER } from "../src/AutomationForm.ts"
import { nothingChosen } from "../src/FilterBar.ts"
import { BEA, world } from "./world.ts"

// A list as a queue: it works the issues the list shows, and no others.

const BOT = `agent_${"c".repeat(32)}`
const list = { home: "all", tab: "all", chosen: nothingChosen } as const

const filtersOf = (...given: Parameters<typeof queueOfView>) => {
	const queue = queueOfView(...given)
	return queue._tag === "Queue" && queue.trigger.kind === "queue" ? queue.trigger.filters : queue
}

describe("a saved view as a queue", () => {
	it("asks for what its tab, its filters, its project and its reader say", () => {
		assert.deepStrictEqual(
			filtersOf(
				{
					home: "p1",
					tab: "active",
					chosen: {
						...nothingChosen,
						status: ["todo", "done"],
						priority: ["high", "urgent"],
						assignee: [":none"],
					},
				},
				BEA,
			),
			[
				// done is not on the Active tab
				{ column: "status", op: "eq", value: "todo" },
				{ column: "priority", op: "in", value: ["high", "urgent"] },
				{ column: "assignee", op: "eq", value: null },
				{ column: "project", op: "eq", value: "p1" },
			],
		)
		assert.deepStrictEqual(filtersOf({ ...list, home: "mine", tab: "backlog" }, BEA), [
			{ column: "assignee", op: "eq", value: BEA },
		])
	})

	it("is none for a list narrowed by what a queue can't ask, or not narrowed at all", () => {
		const labelled = { ...list, chosen: { ...nothingChosen, labels: ["l1"] } }
		assert.deepStrictEqual(queueOfView(labelled, BEA), {
			_tag: "Not",
			why: "not with its labels filter",
		})
		assert.strictEqual(queueOfView(list, BEA)._tag, "Not")
		const outOfTab = { ...nothingChosen, status: ["done"] }
		assert.strictEqual(
			queueOfView({ home: "all", tab: "backlog", chosen: outOfTab }, BEA)._tag,
			"Not",
		)
	})

	it("never widens a queue by dropping a second constraint", () => {
		const active = { ...list, tab: "active" } as const
		for (const picks of [
			{ status: ["todo"], not: ["status"] },
			{ priority: ["low"], not: ["priority"] },
			{ title: ["announcement"] },
			{ due: ["week"] },
			{ created: ["today"] },
			{ updated: ["month"] },
			{ creator: [BEA] },
			{ member: [BEA] },
			{ cycle: ["c1"] },
			{ milestone: ["m1"] },
		]) {
			const chosen = { ...nothingChosen, ...picks }
			assert.strictEqual(queueOfView({ ...active, chosen }, BEA)._tag, "Not", JSON.stringify(picks))
		}
		const display = { ...PLAIN_DISPLAY, subIssues: false }
		const parents = { ...active, display }
		assert.strictEqual(queueOfView(parents, BEA)._tag, "Not")
	})

	it("is one the builder shows and the board takes, as a column's trigger is", () => {
		const { board } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
		})
		const active = queueOfView({ ...list, tab: "active", home: "p1" }, BEA)
		const triggers = [
			...(active._tag === "Queue" ? [active.trigger] : []),
			comesTo("done", "p1"),
			comesTo("in_review", null),
		]
		assert.strictEqual(triggers.length, 3)
		for (const [at, trigger] of triggers.entries()) {
			const definition = {
				...STARTER(BOT),
				trigger,
				steps: {
					ask_a_bot: { kind: "agent" as const, prompt: "Summarize the issue.", next: null },
				},
			}
			assert.isTrue("form" in formOf(definition))
			board.automations.create({ id: `a${at}`, title: "One" }, person(BEA, 3), `c${at}`)
			const saved = board.automations.saveDraft(`a${at}`, 0, definition, person(BEA, 4), `d${at}`)
			assert.deepStrictEqual(saved.problems, [])
		}
	})
})
