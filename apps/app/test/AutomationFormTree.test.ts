import { stepsInOrder } from "@kira/board/AutomationOrder"
import { Definition } from "@kira/board/Automations"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	definitionOf,
	edited,
	formOf,
	itemFields,
	STARTER,
	stepsBefore,
} from "../src/AutomationForm.ts"
import type { Form, FormEdit, Within } from "../src/AutomationForm.ts"
import { afterPath, endsAt, stepNumbers } from "../src/AutomationFormPaths.ts"

// The builder's form holds an automation's steps as a tree: a path of steps, some of which branch.
// What is read from a definition writes back as it was, and each change to a branch is one edit.

const decoded = (steps: Readonly<Record<string, Schema.Json>>, start: string) =>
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

// KIR-334, 335, 338: the builder places Filter, Format and At once, reads each from a definition
// and writes it back unchanged, and an added one is written as the engine runs it.

const kept = (definition: Definition) => {
	assert.deepStrictEqual(written(formFor(definition)), definition)
}

describe("filter, format and at-once steps in the builder", () => {
	const filtering = decoded(
		{
			only_big: {
				kind: "if",
				filter: true,
				rules: [
					{
						when: "amount is more than 100",
						next: "say",
						test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
					},
				],
				otherwise: null,
			},
			say: { kind: "agent", prompt: "Say it is big.", next: null },
		},
		"only_big",
	)
	const formatting = decoded(
		{
			make: {
				kind: "transform",
				template: '{ "title": "{{trigger.body.title | trim}}" }',
				next: "say",
			},
			say: { kind: "agent", prompt: "Use {{nodes.make.output.title}}", next: null },
		},
		"make",
	)
	const together = decoded(
		{
			fork: { kind: "parallel", branches: ["left", "right"], next: "after" },
			left: { kind: "agent", prompt: "Do the left.", next: "left_two" },
			left_two: { kind: "agent", prompt: "Then more.", next: null },
			right: { kind: "agent", prompt: "Do the right.", next: null },
			after: { kind: "end", result: "all done" },
		},
		"fork",
	)

	it("reads a filter and writes it back as it was: one comparison, no otherwise", () => {
		kept(filtering)
		const form = formFor(filtering)
		assert.deepStrictEqual(
			form.steps.map((step) => step.kind),
			["filter", "agent"],
		)
		assert.deepStrictEqual(
			(form.branches ?? []).map((branch) => [branch.owner, branch.label, branch.steps.length]),
			[["only_big", "amount is more than 100", 0]],
		)
	})

	it("reads a format step and writes it back; its template is what is saved", () => {
		kept(formatting)
		assert.strictEqual(
			formFor(formatting).steps.at(0)?.template,
			'{ "title": "{{trigger.body.title | trim}}" }',
		)
	})

	it("reads an at-once step, its branches each a chain, and writes it back", () => {
		kept(together)
		const form = formFor(together)
		assert.deepStrictEqual(
			(form.branches ?? []).map((branch) => [branch.owner, branch.steps.length, branch.rejoins]),
			[
				["fork", 2, false],
				["fork", 1, false],
			],
		)
	})

	it("adds a filter with its one path, says what is missing, and writes it once it has words", () => {
		const form = after(formFor(formatting), { _tag: "AddStep", kind: "filter", at: 1 })
		assert.deepStrictEqual(
			form.steps.map((step) => step.kind),
			["transform", "filter", "agent"],
		)
		const bare = definitionOf(form)
		assert.deepStrictEqual("why" in bare ? bare.why : null, "Say what a run must be like to go on.")
		const said = after(form, {
			_tag: "SetBranch",
			owner: "filter",
			branch: 0,
			label: "there is a title",
		})
		const saved = written(said)
		assert.deepStrictEqual(saved?.steps["filter"], {
			kind: "if",
			filter: true,
			rules: [{ when: "there is a title", next: "say" }],
			otherwise: null,
		})
		// a filter has no more paths to add or take away
		assert.strictEqual(after(said, { _tag: "AddBranch", owner: "filter" }), said)
		assert.strictEqual(after(said, { _tag: "RemoveBranch", owner: "filter", branch: 0 }), said)
	})

	it("adds a format step and writes it once it says what it makes", () => {
		const form = after(formFor(filtering), { _tag: "AddStep", kind: "transform", at: 1 })
		const bare = definitionOf(form)
		assert.deepStrictEqual("why" in bare ? bare.why : null, "Say what it makes: text, or JSON.")
		const made = after(form, {
			_tag: "SetStep",
			index: 1,
			field: "template",
			value: "{{trigger.body.title | upper}}",
		})
		assert.deepStrictEqual(written(made)?.steps["format"], {
			kind: "transform",
			template: "{{trigger.body.title | upper}}",
			next: "say",
		})
	})

	it("adds an at-once step with two branches, needs a step in each, and keeps two to eight", () => {
		const form = after(formFor(filtering), { _tag: "AddStep", kind: "parallel", at: 1 })
		assert.deepStrictEqual(
			(form.branches ?? []).filter((branch) => branch.owner === "at_once").length,
			2,
		)
		const bare = definitionOf(form)
		assert.deepStrictEqual(
			"why" in bare ? bare.why : null,
			"Each at-once branch needs a step to do.",
		)
		const filled = after(
			form,
			{ _tag: "AddStep", kind: "agent", within: { owner: "at_once", branch: 0 } },
			{ _tag: "AddStep", kind: "agent", within: { owner: "at_once", branch: 1 } },
		)
		const saved = written(filled)
		assert.deepStrictEqual(saved?.steps["at_once"], {
			kind: "parallel",
			branches: ["ask_a_bot", "ask_a_bot_2"],
			next: "say",
		})
		assert.strictEqual(
			saved?.steps["ask_a_bot"]?.kind === "agent" && saved.steps["ask_a_bot"].next,
			null,
		)
		// two branches stay; more may be added, to eight
		assert.strictEqual(after(filled, { _tag: "RemoveBranch", owner: "at_once", branch: 0 }), filled)
		const many = Array.from({ length: 8 }).reduce<Form>(
			(each) => after(each, { _tag: "AddBranch", owner: "at_once" }),
			filled,
		)
		assert.strictEqual(
			(many.branches ?? []).filter((branch) => branch.owner === "at_once").length,
			8,
		)
	})
})

// KIR-332: the issue's own sample, built with the builder's edits alone: decide, then draft, then an
// approval, then a web request, with a failure path. It writes, reads and writes again unchanged,
// and an old straight draft opens as it was.
describe("the issue's sample, built by edits", () => {
	const bug = { owner: "decide", branch: 0 } as const
	const yes = { owner: "approve", branch: 0 } as const
	const failed = { owner: "web", branch: 0 } as const
	const built = after(
		{ ...formFor(STARTER("bot_1")), steps: [], branches: undefined },
		{ _tag: "AddStep", kind: "decide" },
		{ _tag: "SetStep", index: 0, field: "question", value: "Is it a bug?" },
		{ _tag: "SetBranch", owner: "decide", branch: 0, label: "Bug" },
		{ _tag: "SetBranch", owner: "decide", branch: 1, label: "Other" },
		{ _tag: "AddStep", kind: "agent", within: bug },
		{ _tag: "SetStep", index: 0, within: bug, field: "prompt", value: "Draft a reply" },
		{ _tag: "AddStep", kind: "approve", within: bug },
		{ _tag: "SetStep", index: 1, within: bug, field: "message", value: "Send it?" },
		{ _tag: "AddStep", kind: "web", within: yes },
		{ _tag: "SetStep", index: 0, within: yes, field: "method", value: "POST" },
		{
			_tag: "SetStep",
			index: 0,
			within: yes,
			field: "url",
			value: "https://hooks.example.com/reply",
		},
		{ _tag: "AddBranch", owner: "web" },
		{ _tag: "AddStep", kind: "wait", within: failed },
		{ _tag: "SetStep", index: 0, within: failed, field: "seconds", value: "60" },
	)

	it("is written as the flow it is, with its failure path", () => {
		const saved = written(built)
		assert.strictEqual(saved?.start, "decide")
		assert.deepStrictEqual(saved?.steps["decide"], {
			kind: "decide",
			question: "Is it a bug?",
			paths: { Bug: "ask_a_bot", Other: null },
		})
		assert.deepStrictEqual(saved?.steps["ask_a_bot"], {
			kind: "agent",
			prompt: "Draft a reply",
			next: "approve",
		})
		assert.deepStrictEqual(saved?.steps["approve"], {
			kind: "approve",
			message: "Send it?",
			yes: "web",
			no: null,
		})
		assert.deepStrictEqual(saved?.steps["web"], {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/reply",
			next: null,
			failed: "wait",
		})
		assert.deepStrictEqual(saved?.steps["wait"], { kind: "wait", seconds: 60, next: null })
	})

	it("reads back and writes again to the same definition", () => {
		const first = written(built)
		assert.isNotNull(first)
		if (first === null) {
			return
		}
		assert.deepStrictEqual(written(formFor(first)), first)
		// and once more: nothing drifts
		assert.deepStrictEqual(written(formFor(written(formFor(first)) ?? first)), first)
	})

	it("opens an old straight draft exactly as it was", () => {
		const straight = decoded(
			{
				one: { kind: "agent", prompt: "First", next: "two" },
				two: { kind: "web", method: "GET", url: "https://example.com/x", next: "three" },
				three: { kind: "wait", seconds: 30, next: "four" },
				four: { kind: "end", result: "done" },
			},
			"one",
		)
		const form = formFor(straight)
		assert.strictEqual(form.branches, undefined)
		assert.deepStrictEqual(written(form), straight)
	})
})

// KIR-332, as built by hand on the page: what a trip to the text and back drew otherwise
describe("a form through its text and back", () => {
	const drawn = (form: Form) => ({
		steps: form.steps.map((step) => step.id),
		// a step's paths are drawn under it, so only the order of one step's own says anything
		paths: (form.branches ?? [])
			.toSorted((a, b) => a.owner.localeCompare(b.owner))
			.map((branch) => [
				branch.owner,
				branch.label,
				branch.steps.map((step) => step.id),
				afterPath(form, branch),
			]),
	})
	const add = (kind: "decide" | "approve" | "web" | "agent", at: number, within?: Within) =>
		({ _tag: "AddStep", kind, at, ...(within === undefined ? {} : { within }) }) as const
	const trip = (form: Form) => {
		const saved = written(form)
		assert.ok(saved !== null)
		const text = JSON.stringify(saved)
		return formFor(Schema.decodeSync(Schema.fromJsonString(Definition))(text))
	}
	const asked = (form: Form) => ({
		...form,
		steps: form.steps.map((step) => ({ ...step, ...FILLED_IN })),
		branches: (form.branches ?? []).map((branch) => ({
			...branch,
			steps: branch.steps.map((step) => ({ ...step, ...FILLED_IN })),
		})),
	})
	const FILLED_IN = {
		prompt: "Do it",
		question: "Which?",
		message: "Go?",
		url: "https://a.example.com",
	}

	it("keeps a request after an approval there, with the paths drawn as they were", () => {
		const built = asked(
			after(
				formFor(STARTER("bot_1")),
				add("decide", 1),
				add("agent", 2),
				add("approve", 3),
				add("web", 4),
				{ _tag: "AddBranch", owner: "web" },
			),
		)
		assert.deepStrictEqual(drawn(trip(built)), drawn(built))
		assert.deepStrictEqual(JSON.stringify(written(trip(built))), JSON.stringify(written(built)))
		// the approval's Yes goes on to the request, and its No ends the run
		assert.deepStrictEqual(
			drawn(built).paths.filter(([owner]) => owner === "approve"),
			[
				["approve", "Yes", [], "goes on"],
				["approve", "No", [], "ends"],
			],
		)
	})

	it("keeps an approval and its request inside a decision's answer inside it", () => {
		const yes = { owner: "decide", branch: 0 }
		const built = asked(
			after(
				formFor(STARTER("bot_1")),
				add("decide", 1),
				add("agent", 0, yes),
				add("approve", 1, yes),
				add("web", 0, { owner: "approve", branch: 0 }),
			),
		)
		assert.deepStrictEqual(drawn(trip(built)), drawn(built))
		assert.deepStrictEqual(JSON.stringify(written(trip(built))), JSON.stringify(written(built)))
		// nothing follows any of it, so no path has a choice of going on
		assert.isTrue(drawn(built).paths.every(([, , , comesTo]) => comesTo === "nothing to choose"))
	})

	it("says a path goes on again through a last step whose paths had all ended", () => {
		const yes = { owner: "decide", branch: 0 }
		const ends = (owner: string, branch: number, rejoins: boolean): FormEdit => ({
			_tag: "SetBranchRejoins",
			owner,
			branch,
			rejoins,
		})
		const built = after(
			formFor(STARTER("bot_1")),
			add("decide", 1),
			add("agent", 2),
			add("approve", 0, yes),
			ends("approve", 0, false),
		)
		const comesTo = (form: Form, owner: string, at: number) => {
			const branch = (form.branches ?? []).filter((each) => each.owner === owner)[at]
			return branch === undefined ? null : afterPath(form, branch)
		}
		assert.strictEqual(comesTo(built, "decide", 0), "ends")
		assert.strictEqual(comesTo(built, "approve", 0), "nothing to choose")
		const on = after(built, ends("decide", 0, true))
		assert.deepStrictEqual(
			[comesTo(on, "decide", 0), comesTo(on, "approve", 0), comesTo(on, "approve", 1)],
			["goes on", "goes on", "ends"],
		)
	})

	it("says what ends where a path does: the run, a loop's item or an at-once branch", () => {
		const forked = after(formFor(STARTER("bot_1")), { _tag: "AddStep", kind: "parallel", at: 1 })
		const owner = forked.steps[1]?.id ?? ""
		const form = after(forked, add("approve", 0, { owner, branch: 0 }), add("decide", 2))
		assert.deepStrictEqual([endsAt(form, "approve"), endsAt(form, "decide")], ["branch", "run"])
	})
})

describe("what a step in a loop is offered to fill in", () => {
	const form = formFor(
		decoded(
			{
				read: { kind: "agent", prompt: "List them", next: "each" },
				each: { kind: "loop", items: "{{nodes.read.output}}", max: 5, each: "ask", next: "say" },
				ask: { kind: "agent", prompt: "Do {{trigger.item}}", next: null },
				say: { kind: "agent", prompt: "Sum up", next: null },
			},
			"read",
		),
	)
	const inLoop: Within = { owner: "each", branch: 0 }
	const texts = (fields: ReadonlyArray<{ readonly text: string }>) => fields.map(({ text }) => text)

	it("is the item and its place, and nothing of the loop, which is not over", () => {
		assert.deepStrictEqual(texts(itemFields(form, inLoop)), [
			"{{trigger.item}}",
			"{{trigger.index}}",
		])
		assert.deepStrictEqual(texts(stepsBefore(form, 0, inLoop)), ["{{nodes.read.output}}"])
	})

	it("is what the loop gave, and no item, once it is after it", () => {
		assert.deepStrictEqual(texts(itemFields(form)), [])
		assert.deepStrictEqual(texts(stepsBefore(form, 2)), [
			"{{nodes.read.output}}",
			"{{nodes.each.output}}",
		])
	})
})

describe("a step's number in the builder", () => {
	/** A loop, then two at once, then a last one. */
	const looping = decoded(
		{
			each: { kind: "loop", items: "{{trigger.body}}", max: 5, each: "post", next: "both" },
			post: { kind: "wait", seconds: 1, next: null },
			both: { kind: "parallel", branches: ["left", "right"], next: "last" },
			left: { kind: "wait", seconds: 1, next: null },
			right: { kind: "wait", seconds: 1, next: null },
			last: { kind: "wait", seconds: 1, next: null },
		},
		"each",
	)
	/** Only some go on, then a request whose failure and whose success come together again. */
	const joining = decoded(
		{
			only: {
				kind: "if",
				filter: true,
				rules: [{ when: "{{trigger.body.go}}", next: "send" }],
				otherwise: null,
			},
			send: {
				kind: "web",
				method: "POST",
				url: "https://hooks.example.com/reply",
				next: "log",
				failed: "tell",
			},
			tell: { kind: "wait", seconds: 1, next: null },
			log: { kind: "wait", seconds: 1, next: null },
		},
		"only",
	)

	// SEEN: "Step 2" over two steps and "Step 3" over three, where the page, a problem and a run's
	// line called the last of them step 6
	it("is the one its page and every message give it, and no other step's", () => {
		for (const definition of [sample, looping, joining]) {
			assert.deepStrictEqual(
				[...stepNumbers(formFor(definition))].toSorted(([, a], [, b]) => a - b),
				stepsInOrder(definition).map(({ name }, at) => [name, at + 1]),
			)
		}
		assert.strictEqual(stepNumbers(formFor(looping)).get("last"), 6)
	})

	it("holds while a step is still to be filled in", () => {
		const form = formFor(sample)
		const half: Form = {
			...form,
			branches: (form.branches ?? []).map((branch) => ({ ...branch, label: "" })),
		}
		assert.isTrue("why" in definitionOf(half))
		assert.deepStrictEqual([...stepNumbers(half)], [...stepNumbers(form)])
	})
})
