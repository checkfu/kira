import { CATALOG } from "@kira/board/ActCatalog"
import { assert, describe, it } from "vitest"
import {
	actFieldsOf,
	cellField,
	choiceWords,
	fieldText,
	inputForCommand,
	pickedValue,
	picksOf,
	withFieldText,
	withItem,
	withTable,
} from "../src/AutomationActForm.ts"
import type { Cell } from "../src/AutomationActForm.ts"
import { definitionOf, edited, formOf, STARTER } from "../src/AutomationForm.ts"
import type { FormEdit } from "../src/AutomationForm.ts"
import { stepEntries, stepPicked } from "../src/AutomationStepPick.ts"

// A step that does something in kira, as a form: each field typed by its command's schema, its
// value kept in the step's input, and what is typed the same as what is written as text.

const field = (command: string, name: string) => {
	const found = actFieldsOf(command).find((each) => each.name === name)
	assert.isDefined(found, `${command} has no ${name}`)
	return found ?? { name, optional: true, kind: { _tag: "Text" } as const }
}

describe("a step that does something in kira, as a form", () => {
	it("types each field by its command's schema", () => {
		assert.deepStrictEqual(field("IssueFile", "title").kind, { _tag: "Text" })
		assert.deepStrictEqual(field("IssueFile", "description").kind, { _tag: "Long" })
		assert.deepStrictEqual(field("IssueFile", "labels").kind, { _tag: "List" })
		assert.strictEqual(field("IssueFile", "priority").kind._tag, "Choice")
		assert.isFalse(field("IssueFile", "title").optional)
		assert.isTrue(field("IssueFile", "priority").optional)
		assert.deepStrictEqual(actFieldsOf("Undo"), [])
	})

	it("keeps a row's cells by their columns, each typed as its column is", () => {
		const cell = (kind: Cell["kind"], into: Cell["into"], choices: ReadonlyArray<string> = []) =>
			cellField({ id: "f1", name: "Amount", kind, choices, into })
		const added = withTable("{}", "RowAdd", "t1") ?? ""
		const filled = withFieldText(added, cell("number", "rows"), "12") ?? ""
		assert.deepStrictEqual(JSON.parse(filled), { table: "t1", rows: [{ f1: 12 }] })
		assert.strictEqual(fieldText(filled, cell("number", "rows")), "12")
		const fromRun = withFieldText(added, cell("number", "rows"), "{{trigger.body.n}}") ?? ""
		assert.deepStrictEqual(JSON.parse(fromRun).rows, [{ f1: "{{trigger.body.n}}" }])
		// one an agent wrote by the column's name is changed where it is
		const named = '{"row":"r1","set":{"amount":3,"Other":"x"}}'
		assert.strictEqual(fieldText(named, cell("number", "set")), "3")
		assert.deepStrictEqual(JSON.parse(withFieldText(named, cell("number", "set"), "4") ?? ""), {
			row: "r1",
			set: { amount: 4, Other: "x" },
		})
		assert.deepStrictEqual(JSON.parse(withFieldText(named, cell("number", "set"), "") ?? "").set, {
			Other: "x",
		})
		// another table takes the cells of the one before
		assert.deepStrictEqual(JSON.parse(withTable(named, "RowSet", "t2") ?? ""), { row: "r1" })
		assert.deepStrictEqual(cell("status", "set", ["In review"]).kind, {
			_tag: "Choice",
			options: ["In review"],
		})
	})

	it("keeps every digit of an unsafe amount for correction in Add a row and Set cells", () => {
		for (const [into, input] of [
			["rows", '{"table":"t1","rows":[{}]}'],
			["set", '{"row":"r1","set":{}}'],
		] as const) {
			const amount = cellField({ id: "f1", name: "Amount", kind: "number", choices: [], into })
			for (const typed of ["9007199254740993", "-9007199254740993", "9.007199254740993e15"]) {
				const changed = withFieldText(input, amount, typed) ?? ""
				assert.strictEqual(fieldText(changed, amount), typed)
				assert.strictEqual(fieldText(withFieldText(changed, amount, "1.25") ?? "", amount), "1.25")
			}
		}
	})

	it("asks first for what a command needs", () => {
		assert.strictEqual(actFieldsOf("MessagePost")[0]?.name, "body")
		for (const { command } of CATALOG) {
			const optional = actFieldsOf(command).map((each) => each.optional)
			assert.deepStrictEqual(
				optional,
				optional.toSorted((a, b) => Number(a) - Number(b)),
				command,
			)
		}
	})

	it("says each choice as the record's own page does", () => {
		const said = (command: string, name: string) => {
			const { kind } = field(command, name)
			const choices = kind._tag === "Choice" ? kind.options : []
			return choices.map((each) => choiceWords(command, choices)?.[each])
		}
		assert.includeMembers(said("IssueSetStatus", "status"), ["In Progress", "In Review"])
		assert.include(said("IssueSetStatus", "was"), "In Review")
		assert.include(said("IssueFile", "priority"), "No priority")
		// a project's "started" reads as its own page says it
		assert.include(said("ProjectSetStatus", "status"), "In Progress")
		for (const { command } of CATALOG) {
			for (const { name, kind } of actFieldsOf(command)) {
				if (kind._tag === "Choice") {
					assert.notInclude(said(command, name), undefined, `${command}.${name}`)
				}
			}
		}
	})

	it("sets a field as the type it has, and takes it out when nothing is typed", () => {
		const labels = field("IssueFile", "labels")
		const title = field("IssueFile", "title")
		const typed = withFieldText("{}", title, "Fix {{trigger.body.title}}") ?? ""
		const both = withFieldText(typed, labels, "bug, urgent") ?? ""
		assert.deepStrictEqual(JSON.parse(both), {
			title: "Fix {{trigger.body.title}}",
			labels: ["bug", "urgent"],
		})
		assert.strictEqual(fieldText(both, labels), "bug, urgent")
		assert.deepStrictEqual(JSON.parse(withFieldText(both, labels, "") ?? ""), {
			title: "Fix {{trigger.body.title}}",
		})
		assert.isUndefined(withFieldText("not json", title, "x"))
	})

	it("keeps only the fields the next command shares", () => {
		const kept = inputForCommand('{"issue":"KIR-1","title":"x","body":"y"}', "IssueRename")
		assert.deepStrictEqual(JSON.parse(kept), { issue: "KIR-1", title: "x" })
	})

	it("lists every app, then flow and outside, and reads what a pick stands for", () => {
		const names = stepEntries(true).flatMap((entry) =>
			entry._tag === "Submenu" ? [entry.label] : [],
		)
		assert.deepStrictEqual(names.slice(0, 2), ["Issues", "Projects"])
		assert.deepStrictEqual(names.slice(-2), ["Flow", "Outside kira"])
		const choices = (group: string, last: boolean) =>
			stepEntries(last).flatMap((entry) =>
				entry._tag === "Submenu" && entry.value === group
					? entry.entries.flatMap((item) => (item._tag === "Item" ? [item.label] : []))
					: [],
			)
		const flow = [
			"Bot",
			"Message a bot",
			"Wait",
			"If",
			"Decide",
			"Approval",
			"Loop",
			"Run another automation",
			"Format",
			"Filter",
			"At once",
		]
		assert.deepStrictEqual(choices("flow", false), flow)
		assert.deepStrictEqual(choices("flow", true), [...flow, "End"])
		assert.deepStrictEqual(choices("outside", true), ["App action", "Web request", "Code"])
		assert.isUndefined(stepPicked("act"))
		assert.deepStrictEqual(stepPicked("act:IssueFile"), { kind: "act", command: "IssueFile" })
		assert.deepStrictEqual(stepPicked("wait"), { kind: "wait" })
		assert.isUndefined(stepPicked("act:Undo"))
	})

	it("builds by picking and filling, and what it writes reads back as the same form", () => {
		const start = formOf(STARTER("bot_1"))
		assert.isTrue("form" in start)
		if (!("form" in start)) {
			return
		}
		const edits: ReadonlyArray<FormEdit> = [
			{ _tag: "AddStep", kind: "act", command: "IssueFile" },
			{ _tag: "SetActField", index: 1, name: "title", value: "{{trigger.body.title}}" },
			{ _tag: "SetActField", index: 1, name: "priority", value: "high" },
		]
		const form = edits.reduce(edited, start.form)
		const written = definitionOf(form)
		assert.isTrue("definition" in written, "why" in written ? written.why : "")
		if (!("definition" in written)) {
			return
		}
		assert.deepStrictEqual(written.definition.steps["create_issue"], {
			kind: "act",
			command: "IssueFile",
			input: { title: "{{trigger.body.title}}", priority: "high" },
			next: null,
		})
		const back = formOf(written.definition)
		assert.isTrue("form" in back)
		assert.deepStrictEqual("form" in back ? definitionOf(back.form) : null, written)
	})

	it("picks people, projects, channels and labels by name, and adds a label once", () => {
		assert.strictEqual(picksOf(field("IssueAssign", "assignee")), "person")
		assert.strictEqual(picksOf(field("MessagePost", "channel")), "channel")
		assert.strictEqual(picksOf(field("IssueFile", "labels")), "label")
		assert.isUndefined(picksOf(field("IssueFile", "title")))
		const thing = { id: "ben@example.test", name: "Ben" }
		assert.strictEqual(pickedValue("person", thing), "ben@example.test")
		assert.strictEqual(pickedValue("project", { id: "p1", name: "Website" }), "Website")
		assert.strictEqual(pickedValue("channel", { id: "channel_1", name: "launch" }), "channel_1")
		assert.strictEqual(withItem("bug", "urgent"), "bug, urgent")
		assert.strictEqual(withItem("bug, urgent", "bug"), "bug, urgent")
		assert.strictEqual(withItem("", "bug"), "bug")
	})
})

it("keeps a picked label with a comma through saving and reopening", () => {
	const labels = field("IssueSetLabels", "labels")
	const picked = withItem("bug", "Scratch, comma")
	const saved = withFieldText("{}", labels, picked) ?? ""
	assert.deepStrictEqual(JSON.parse(saved), { labels: ["bug", "Scratch, comma"] })
	assert.strictEqual(fieldText(saved, labels), picked)
	assert.strictEqual(withItem(picked, "Scratch, comma"), picked)
})
