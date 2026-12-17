import { assert, describe, it } from "vitest"
import { EVENT_CATALOG, EVENT_FACTS, EventOn } from "../src/AutomationEvents.ts"
import { EVENT_FIELDS } from "../src/Automations.ts"
import type { Condition } from "../src/Conditions.ts"
import type { NamedKind } from "../src/FieldWords.ts"
import { changeWords, conditionWords, fieldAsked, FIELDS } from "../src/FieldWords.ts"
import { systemName } from "../src/Values.ts"

// What a condition asks is read by a person: never a column's name, never an id.

const NAMES = new Map([
	["person:ada@example.com", "Ada"],
	["actor:ada@example.com", "Ada"],
	["project:p1", "Billing"],
	["label:lbl_1", "Bug"],
	["channel:chn_1", "launch"],
	["table:tbl_1", "Leads"],
	["actor:agent_1", "Claude"],
	["doc:doc_1", "Home page"],
])
const nameOf = (of: NamedKind, id: string) => NAMES.get(`${of}:${id}`)

describe("a field in words", () => {
	it("is there for every field a condition or an event may name, once, and reads as words", () => {
		for (const on of EventOn.literals) {
			const known = FIELDS[on].map(({ field }) => field)
			assert.deepStrictEqual(known, [...new Set(known)], on)
			const named = EVENT_CATALOG.flatMap((event) =>
				event.on === on && event.when.kind === "changed" && event.when.field !== undefined
					? [event.when.field]
					: [],
			)
			for (const field of [...(EVENT_FIELDS.get(on) ?? []), ...named]) {
				// who made the change is asked of any record, and a message's own is never told apart
				assert.isTrue(field === "by" || known.includes(field), `${on}.${field} has no words`)
			}
			for (const { field, label } of FIELDS[on]) {
				assert.notMatch(label, /_/u, `${on}.${field}`)
			}
		}
	})

	it("is offered only where a run is given it, and never one that only Kira reads", () => {
		for (const on of EventOn.literals) {
			const asked = FIELDS[on].flatMap((each) => (each.offered ? [each.field] : []))
			for (const field of asked) {
				assert.isTrue(
					field === "labels" ||
						EVENT_FACTS[on]?.[field] !== undefined ||
						EVENT_FIELDS.get(on)?.has(field),
					`${on}.${field}`,
				)
			}
			for (const hidden of ["id", "number", "created_at", "updated_at", "home_type"]) {
				// a bot is picked by its name, as what its happenings are about
				assert.isTrue(on === "bot" || !asked.includes(hidden), `${on}.${hidden}`)
			}
		}
	})

	it("reads a condition as a sentence, by names", () => {
		const cases: ReadonlyArray<readonly [EventOn, Condition, string]> = [
			["issue", { field: "priority", is: "urgent" }, "its priority is Urgent"],
			["issue", { field: "status", in: ["todo", "done"] }, "its status is one of Todo, Done"],
			["issue", { field: "assignee", is: "ada@example.com" }, "its assignee is Ada"],
			["issue", { field: "assignee", is: null }, "its assignee is no one"],
			["issue", { field: "labels", has: "lbl_1" }, "it has the label Bug"],
			["issue", { field: "labels", hasNot: "lbl_1" }, "it doesn't have the label Bug"],
			["issue", { field: "archived", is: false }, "it isn't archived"],
			["issue", { field: "archived", isNot: false }, "it is archived"],
			["message", { field: "mentions", has: "ada@example.com" }, "it mentions Ada"],
			["message", { field: "mentions", hasNot: "ada@example.com" }, "it doesn't mention Ada"],
			["message", { field: "reply", is: false }, "it isn't a reply"],
			["issue", { field: "due", is: 20_261_231 }, "its due date is Dec 31, 2026"],
			["issue", { field: "due", lt: 20_261_231 }, "its due date is before Dec 31, 2026"],
			["issue", { field: "title", contains: "bug" }, 'its title contains "bug"'],
			["issue", { field: "was.status", is: "todo" }, "its status before the change is Todo"],
			["issue", { field: "by_kind", is: "agent" }, "the one who changed it is a bot"],
			["project", { field: "status", is: "started" }, "its status is In Progress"],
			["message", { field: "home", is: "chn_1" }, "its channel is launch"],
			// what "A comment is posted on a table's row" asks, shown under "Only if"
			["message", { field: "home_type", is: "row" }, "its place is a table's row"],
			["message", { field: "by", is: "agent_1" }, "the one who changed it is Claude"],
			["row", { field: "table_id", is: "tbl_1" }, "its table is Leads"],
			// "Automate…" on a doc, a design or a whiteboard
			["design", { field: "id", is: "doc_1" }, "its name is Home page"],
			// one that is gone, or not read yet, is said for what it is: never by its id
			["row", { field: "table_id", is: "tbl_9" }, "its table is a table"],
			["issue", { field: "made_up", is: "x" }, 'its made up is "x"'],
		]
		for (const [on, condition, words] of cases) {
			assert.strictEqual(conditionWords(on, condition, nameOf), words)
		}
	})

	it("says a change of a field by its label", () => {
		assert.strictEqual(changeWords("issue", "due"), "due date changes")
		assert.strictEqual(changeWords("issue", "status"), "status changes")
		assert.strictEqual(changeWords("table", "fields"), "columns change")
	})
})

describe("the system actor's words", () => {
	it("are kira, spelled as the product is, for who made a change and for one not known", () => {
		assert.include(JSON.stringify(fieldAsked("issue", "by_kind").words), '"system":"kira"')
		assert.strictEqual(systemName("something_new"), "kira")
	})
})
