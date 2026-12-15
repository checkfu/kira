import { Definition } from "@kira/board/Automations"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { definitionOf, edited, formOf, STARTER } from "../src/AutomationForm.ts"
import type { Form, FormEdit } from "../src/AutomationForm.ts"

// The builder's form holds an automation's steps as a tree: a path of steps, some of which branch.
// What is read from a definition writes back as it was, and each change to a branch is one edit.

const decoded = (steps: Readonly<Record<string, typeof Schema.Json.Type>>, start: string) =>
	Schema.decodeUnknownSync(Definition)({
		trigger: { kind: "manual" },
		start,
		steps,
		bot: "bot_1",
		budget: 100,
	})

const sample = decoded(
	{
		decide: {
			kind: "decide",
			question: "Is it a bug?",
			paths: { Bug: "draft", Other: "end_other" },
		},
		draft: { kind: "agent", prompt: "Draft a reply", next: "approve" },
		approve: { kind: "approve", message: "Send it?", yes: "send", no: "end_no" },
		send: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/reply",
			next: "done",
			failed: "retry",
		},
		retry: { kind: "wait", seconds: 60, next: "done" },
		done: { kind: "end" },
		end_no: { kind: "end", result: "not sent" },
		end_other: { kind: "end", result: "skipped" },
	},
	"decide",
)

const formFor = (definition: Definition): Form => {
	const shown = formOf(definition)
	assert.isTrue("form" in shown, "why" in shown ? shown.why : "")
	if (!("form" in shown)) {
		throw new Error("no form")
	}
	return shown.form
}

const written = (form: Form) => {
	const saved = definitionOf(form)
	assert.isTrue("definition" in saved, "why" in saved ? saved.why : "")
	return "definition" in saved ? saved.definition : null
}

const after = (form: Form, ...changes: ReadonlyArray<FormEdit>): Form =>
	changes.reduce(edited, form)

describe("the form's steps as a tree", () => {
	it("holds a straight path with no branches, as it always did", () => {
		const form = formFor(STARTER("bot_1"))
		assert.strictEqual(form.branches, undefined)
		assert.deepStrictEqual(written(form), STARTER("bot_1"))
	})

	it("reads the decide, draft, approval and request sample and writes it back unchanged", () => {
		const form = formFor(sample)
		assert.deepStrictEqual(
			form.steps.map((step) => step.id),
			["decide"],
		)
		assert.deepStrictEqual(
			form.branches?.map((branch) => [branch.owner, branch.label, branch.steps.length]),
			[
				["decide", "Bug", 2],
				["approve", "Yes", 2],
				["send", "If it fails", 1],
				["approve", "No", 1],
				["decide", "Other", 1],
			],
		)
		assert.deepStrictEqual(written(form)?.steps, sample.steps)
		assert.strictEqual(written(form)?.start, "decide")
	})

	it("adds a decision to a path, with its two answers, and writes it", () => {
		const base = formFor(STARTER("bot_1"))
		const form = after(base, { _tag: "AddStep", kind: "decide", at: 0 })
		assert.deepStrictEqual(
			form.branches?.map((branch) => branch.label),
			["Yes", "No"],
		)
		const named = after(form, { _tag: "SetStep", index: 0, field: "question", value: "Ok?" })
		const saved = written(named)
		assert.strictEqual(saved?.steps.decide?.kind, "decide")
	})

	it("adds a step inside a branch and takes the branch away with its steps", () => {
		const base = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "approve", at: 0 })
		const inYes = after(base, {
			_tag: "AddStep",
			kind: "wait",
			within: { owner: "approve", branch: 0 },
		})
		assert.deepStrictEqual(
			inYes.branches?.find((branch) => branch.label === "Yes")?.steps.map((step) => step.kind),
			["wait"],
		)
		const without = after(inYes, {
			_tag: "RemoveStep",
			index: 0,
			within: { owner: "approve", branch: 0 },
		})
		assert.strictEqual(without.branches?.find((branch) => branch.label === "Yes")?.steps.length, 0)
	})

	it("removing a step takes its branches and what was inside them", () => {
		const form = after(formFor(sample), { _tag: "RemoveStep", index: 0 })
		assert.deepStrictEqual(form.steps, [])
		assert.strictEqual(form.branches, undefined)
	})

	it("a rename follows through branches: what a step takes and who owns the paths", () => {
		const renamed = after(formFor(sample), {
			_tag: "RenameStep",
			index: 0,
			within: { owner: "approve", branch: 0 },
			name: "Post reply",
		})
		assert.isTrue(renamed.branches?.some((branch) => branch.owner === "post_reply"))
		assert.isTrue(
			renamed.branches?.some((branch) => branch.steps.some((step) => step.id === "post_reply")),
		)
		assert.strictEqual(written(renamed)?.steps.post_reply?.kind, "web")
	})

	it("adds and takes away what a request does if it fails", () => {
		const base = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "web", at: 1 })
		const withFailure = after(base, { _tag: "AddBranch", owner: "web" })
		assert.deepStrictEqual(
			withFailure.branches?.map((branch) => [branch.owner, branch.label, branch.rejoins]),
			[["web", "If it fails", false]],
		)
		const gone = after(withFailure, { _tag: "RemoveBranch", owner: "web", branch: 0 })
		assert.strictEqual(gone.branches, undefined)
	})

	it("an if keeps its otherwise, and a decision keeps two answers", () => {
		const base = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "if", at: 0 })
		const more = after(base, { _tag: "AddBranch", owner: "if" })
		assert.deepStrictEqual(
			more.branches?.map((branch) => branch.label),
			["", "", "Otherwise"],
		)
		const stuck = after(base, { _tag: "RemoveBranch", owner: "if", branch: 1 })
		assert.strictEqual(stuck.branches?.length, 2)
		const decided = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "decide", at: 0 })
		assert.strictEqual(
			after(decided, { _tag: "RemoveBranch", owner: "decide", branch: 0 }).branches?.length,
			2,
		)
	})

	it("says what is missing in a path before it saves", () => {
		const base = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "loop", at: 0 })
		const saved = definitionOf(base)
		assert.isTrue("why" in saved)
	})

	it("keeps a rule that is a comparison through the form and back", () => {
		const test = { all: [{ value: "{{trigger.body.priority}}", op: "is", to: "urgent" }] }
		const rule = Schema.decodeUnknownSync(Definition)({
			trigger: { kind: "manual" },
			start: "check",
			steps: {
				check: {
					kind: "if",
					rules: [{ when: "it has the bug label", next: "end_yes", test }],
					otherwise: "end_no",
				},
				end_yes: { kind: "end", result: "yes" },
				end_no: { kind: "end", result: "no" },
			},
			bot: "bot_1",
			budget: 100,
		})
		assert.deepStrictEqual(written(formFor(rule))?.steps, rule.steps)
		// words typed over it are the rule instead
		const typed = after(formFor(rule), {
			_tag: "SetBranch",
			owner: "check",
			branch: 0,
			label: "it is urgent",
		})
		const saved = written(typed)?.steps.check
		assert.deepStrictEqual(saved?.kind === "if" ? saved.rules : null, [
			{ when: "it is urgent", next: "end_yes" },
		])
	})

	it("sets an if's rule as a comparison, says it in words, and turns it back to words", () => {
		const base = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "if", at: 0 })
		const test = { all: [{ value: "{{trigger.body.amount}}", op: "gt" as const, to: 5 }] }
		const compared = after(base, { _tag: "SetBranchTest", owner: "if", branch: 0, test })
		const rule = compared.branches?.at(0)
		assert.deepStrictEqual(rule?.test, test)
		assert.notStrictEqual(rule?.label, "")
		const saved = written(compared)
		const step = saved?.steps.if
		assert.deepStrictEqual(step?.kind === "if" ? step.rules.at(0)?.test : null, test)
		const back = after(compared, { _tag: "SetBranchTest", owner: "if", branch: 0, test: null })
		assert.isUndefined(back.branches?.at(0)?.test)
		assert.strictEqual(back.branches?.at(0)?.label, rule?.label)
	})
})
