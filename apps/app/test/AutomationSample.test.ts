import { inWords } from "../src/AutomationSteps.ts"
import { saidBy } from "../src/AutomationPillField.ts"
import { assert, describe, it } from "vitest"
import {
	definitionOf,
	edited,
	formOf,
	STARTER,
	stepsBefore,
	stepFieldsBefore,
} from "../src/AutomationForm.ts"
import { insertedAt, outputFields, sampleFields } from "../src/AutomationSample.ts"

// A sample of what a webhook delivers gives a step its fields to pick, and what fills in goes where
// the caret was.

describe("a sample of what a webhook delivers", () => {
	it("offers each field of a delivery as the path a run fills it in from", () => {
		const fields = sampleFields(
			JSON.stringify({ customer: { email: "a@b.test", tags: ["x", "y"] }, total: 5 }),
		)
		assert.deepStrictEqual(
			fields.map((each) => each.text),
			[
				"{{trigger.body.customer.email}}",
				"{{trigger.body.customer.tags.0}}",
				"{{trigger.body.customer.tags.1}}",
				"{{trigger.body.total}}",
			],
		)
		assert.strictEqual(fields[0]?.words, "Its customer › email")
		assert.deepStrictEqual(sampleFields("not json"), [])
		assert.deepStrictEqual(sampleFields(undefined), [])
		assert.deepStrictEqual(sampleFields("[1, 2]").length, 2)
	})

	it("puts what fills in at the caret, or at the end when there is none", () => {
		assert.strictEqual(insertedAt("Hello , bye", 6, "{{x}}"), "Hello {{x}}, bye")
		assert.strictEqual(insertedAt("Hello", null, "{{x}}"), "Hello {{x}}")
		assert.strictEqual(insertedAt("", 4, "{{x}}"), "{{x}}")
	})

	it("is kept with the draft and never written into the steps; a caret move changes nothing else", () => {
		const start = formOf(STARTER("bot_1"))
		assert.isTrue("form" in start)
		if (!("form" in start)) {
			return
		}
		const sampled = edited(start.form, { _tag: "Set", field: "sample", value: '{"a":1}' })
		const moved = edited(sampled, { _tag: "MovedCaret", field: "ask_a_bot:prompt", at: 3 })
		assert.deepStrictEqual(moved.caret, { field: "ask_a_bot:prompt", at: 3 })
		assert.deepStrictEqual(definitionOf(moved), definitionOf(start.form))
	})

	it("offers the fields of what a test's steps gave back, as later steps fill them in", () => {
		assert.deepStrictEqual(outputFields("post", "Step 2, post", '{"id":7,"by":{"name":"A"}}'), [
			{ text: "{{nodes.post.output.id}}", words: "Step 2, post, its id" },
			{ text: "{{nodes.post.output.by.name}}", words: "Step 2, post, its by › name" },
		])
		assert.deepStrictEqual(outputFields("post", "x", "7"), [])
		const start = formOf(STARTER("bot_1"))
		assert.isTrue("form" in start)
		if (!("form" in start)) {
			return
		}
		const added = edited(start.form, { _tag: "AddStep", kind: "wait" })
		const first = added.steps.at(0)?.id ?? ""
		const tested = edited(added, { _tag: "SetOutputs", outputs: { [first]: '{"answer":"yes"}' } })
		assert.deepStrictEqual(
			stepFieldsBefore(tested, 1).map((each) => each.text),
			[`{{nodes.${first}.output.answer}}`],
		)
		// what a test gave is a sample for picking only: the definition is the same
		assert.deepStrictEqual(definitionOf(tested), definitionOf(added))
	})
})

it("offers issue fields and labels existing whole-result messages as JSON", () => {
	const text = "{{nodes.file.output}}"
	const definition = {
		trigger: { kind: "manual" },
		start: "file",
		bot: "bot_1",
		budget: 0,
		steps: {
			file: { kind: "act", command: "IssueFile", input: { title: "Ready" }, next: "post" },
			post: {
				kind: "act",
				command: "MessagePost",
				input: { channel: "launch", body: text },
				next: null,
			},
		},
	} as const
	const draft = formOf(definition)
	if (!("form" in draft)) {
		throw new Error("Expected an editable action")
	}
	const choices = stepsBefore(draft.form, 1)
	assert.deepStrictEqual(
		choices.map((choice) => choice.text),
		[
			"{{nodes.file.output.issue.key}}",
			"{{nodes.file.output.issue.title}}",
			"{{nodes.file.output.issue.url}}",
			text,
		],
	)
	assert.include(saidBy(draft.form)(text) ?? "", "Whole result (JSON)")
	assert.include(inWords(definition, text), "Whole result (JSON)")
	assert.include(inWords(definition, "{{nodes.file.output.issue.url}}"), "Issue link")
	assert.include(JSON.stringify(definitionOf(draft.form)), text)
})

it("offers a later step the row, doc or project an action made, by what names it", () => {
	const offered = (command: string) => {
		const draft = formOf({
			trigger: { kind: "manual" },
			start: "make",
			bot: "bot",
			budget: 100,
			steps: {
				make: { kind: "act", command, input: {}, next: "post" },
				post: {
					kind: "act",
					command: "MessagePost",
					input: { channel: "launch", body: "Hi" },
					next: null,
				},
			},
		})
		if (!("form" in draft)) {
			throw new Error("Expected an editable action")
		}
		const [first] = stepsBefore(draft.form, 1)
		return [first?.text, saidBy(draft.form)(first?.text ?? "")]
	}
	assert.deepStrictEqual(offered("RowAdd"), ["{{nodes.make.output.rows.0}}", "Make · Row"])
	assert.deepStrictEqual(offered("RowSet"), ["{{nodes.make.output.rows.0}}", "Make · Row"])
	assert.deepStrictEqual(offered("DocCreate"), ["{{nodes.make.output.doc.id}}", "Make · Doc"])
	assert.deepStrictEqual(offered("ProjectCreate"), [
		"{{nodes.make.output.project.name}}",
		"Make · Project name",
	])
})
