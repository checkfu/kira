import type { Definition, Trigger } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "vitest"
import type { FormEdit } from "../src/AutomationForm.ts"
import { definitionOf, edited, formOf } from "../src/AutomationForm.ts"
import type { QueueEdit } from "../src/AutomationQueueForm.ts"
import { queueWords, writeQueue } from "../src/AutomationQueueForm.ts"
import { BEA, world } from "./world.ts"

type Queue = Extract<Trigger, { readonly kind: "queue" }>
const BOT = `agent_${"c".repeat(32)}`

const of = (trigger: Trigger): Definition => ({
	trigger,
	start: "work",
	steps: { work: { kind: "agent", prompt: "Work it.", next: null } },
	bot: BOT,
	budget: 100,
})

const formed = (trigger: Trigger) => {
	const read = formOf(of(trigger))
	return "form" in read ? read.form : assert.fail(read.why)
}

const queue = (edit: QueueEdit): FormEdit => ({ _tag: "SetQueue", edit })
const set = (index: number, field: "column" | "op" | "value", value: string): FormEdit =>
	queue({ _tag: "SetFilter", index, field, value })

const NAMES = {
	person: (id: string) => (id === "bea@x.test" ? "Bea" : id),
	project: () => "Checkout",
}

/** Every way to compare the form holds, each on a column that takes it. */
const ALL: Queue = {
	kind: "queue",
	view: "lake_issues",
	filters: [
		{ column: "status", op: "in", value: ["todo", "backlog"] },
		{ column: "priority", op: "ne", value: "low" },
		{ column: "assignee", op: "eq", value: null },
		{ column: "project", op: "ne", value: null },
		{ column: "created_at", op: "since", value: 30 },
		{ column: "updated_at", op: "lt", value: Date.UTC(2026, 11, 1) },
		{ column: "updated_at", op: "gt", value: Date.UTC(2026, 10, 1) },
	],
	on: ["issue", "project"],
}

describe("a start from a queue", () => {
	it.each(["due", "created_at"])(
		"includes the chosen midnight for %s, even after reopening",
		(column) => {
			const start = Date.UTC(2026, 0, 15)
			const filter = { column, op: "from" as const, value: "2026-01-15" }
			const trigger = writeQueue({ view: "lake_issues", filters: [filter], on: ["issue"] })
			if ("why" in trigger) {
				return assert.fail(trigger.why)
			}
			const reopened = formed(trigger)
			assert.deepStrictEqual(reopened.trigger.queue.filters, [filter])
			const result = definitionOf(reopened)
			if ("why" in result) {
				return assert.fail(result.why)
			}
			const { board } = world()
			const bea = (at: number) => person(BEA, at)
			board.bots.connect(BOT, "Claude", bea(2))
			board.automations.create({ id: "a1", title: "Triage" }, bea(3), "a1")
			for (const [id, shift] of [
				["before", -1],
				["on", 0],
				["after", 1],
			] as const) {
				board.issues.file({ id, title: id, due: 20_260_115 + shift }, bea(start + shift), id)
			}
			const saved = board.automations.saveDraft("a1", 0, result.definition, bea(start + 2), "d1")
			board.automations.turnOn("a1", 1, saved.digest, {}, bea(start + 3), "start")
			board.automations.tendQueues(start + 4)
			assert.deepStrictEqual(
				board.automations
					.runs("a1")
					.map((run) => run.triggerKey)
					.sort(),
				["queue:after", "queue:on"],
			)
		},
	)

	it("describes a saved strict comparison without making it inclusive", () => {
		const trigger: Queue = {
			...ALL,
			filters: [{ column: "updated_at", op: "gt", value: Date.UTC(2026, 0, 15) }],
		}
		assert.strictEqual(
			queueWords(trigger, NAMES),
			"Each issue once, if its last change is after the start of 2026-01-15 (UTC)",
		)
		assert.deepStrictEqual(definitionOf(formed(trigger)), { definition: of(trigger) })
	})

	it("is built by a person: every issue that is unassigned and High priority", () => {
		const built = [
			{ _tag: "SetTrigger", field: "kind", value: "queue" } as const,
			set(0, "column", "assignee"),
			set(0, "op", "empty"),
			queue({ _tag: "AddFilter" }),
			set(1, "column", "priority"),
			set(1, "value", "high"),
		].reduce(edited, formed({ kind: "manual" }))
		const written = definitionOf(built)
		const trigger = "definition" in written ? written.definition.trigger : null
		assert.deepStrictEqual(trigger, {
			kind: "queue",
			view: "lake_issues",
			filters: [
				{ column: "assignee", op: "eq", value: null },
				{ column: "priority", op: "eq", value: "high" },
			],
			on: ["issue"],
		})
	})

	it("comes back from the form as it was, however it compares", () => {
		assert.deepStrictEqual(definitionOf(formed(ALL)), { definition: of(ALL) })
	})

	it("is left to text where a filter would come back as something else", () => {
		for (const filter of [
			{ column: "status", op: "lt", value: "todo" },
			{ column: "status", op: "eq", value: 5 },
			{ column: "model", op: "in", value: ["a, b"] },
			{ column: "created_at", op: "lt", value: 5 },
		] as const) {
			assert.isTrue("why" in formOf(of({ ...ALL, filters: [filter] })), JSON.stringify(filter))
		}
	})

	it("says which filter isn't finished", () => {
		const unfinished = edited(formed(ALL), set(0, "value", ""))
		assert.deepStrictEqual(definitionOf(unfinished), {
			step: null,
			why: "Pick from 1 to 50 values for its status.",
		})
	})

	it("puts one of several values in and takes it out", () => {
		const toggle = queue({ _tag: "ToggleValue", index: 0, value: "done" })
		const more = edited(formed(ALL), toggle)
		assert.strictEqual(more.trigger.queue.filters[0]?.value, "todo, backlog, done")
		assert.strictEqual(edited(more, toggle).trigger.queue.filters[0]?.value, "todo, backlog")
	})

	it("asks a queue of coding sessions again when one changes", () => {
		const sessions = edited(formed(ALL), queue({ _tag: "SetView", value: "lake_sessions" }))
		assert.deepStrictEqual(sessions.trigger.queue.on, ["code_session"])
		assert.isTrue("definition" in definitionOf(sessions))
	})

	it("reads as a person says it", () => {
		assert.strictEqual(
			queueWords(
				{
					...ALL,
					filters: [
						{ column: "assignee", op: "ne", value: "bea@x.test" },
						{ column: "priority", op: "eq", value: "high" },
					],
				},
				NAMES,
			),
			"Each issue once, if its assignee is set, and isn't Bea and its priority is High",
		)
	})
})
