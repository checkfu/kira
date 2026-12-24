import { RuleTest, testWords } from "@kira/board/RuleTests"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import { startedFields } from "../src/AutomationFormMore.ts"
import { BLANK_TRIGGER } from "../src/AutomationFormRead.ts"
import { tokenWords } from "../src/AutomationPills.ts"
import { BLANK_RULE, editedRule, unwrittenTest } from "../src/RuleTestForm.ts"
import { RuleTestFields } from "../src/RuleTestFields.ts"
import { world } from "./world.ts"

// KIR-334: an If rule's comparison, edited: "only continue if the webhook's amount is more than 100",
// by picking, as a test the board takes. The editor is a part of its own; a step's settings place it.

describe("editing an If rule's comparison", () => {
	it("starts from one empty comparison, all of which must hold, and takes each change as a test", () => {
		const first = editedRule(BLANK_RULE, { _tag: "Filled", at: 0, text: "{{trigger.body.amount}}" })
		const more = editedRule(first, { _tag: "Compared", at: 0, op: "gt" })
		const done = editedRule(more, { _tag: "Against", at: 0, to: "100" })
		assert.deepStrictEqual(done, {
			all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }],
		})
		assert.strictEqual(testWords(done), "{{trigger.body.amount}} is more than 100")
	})

	it("keeps words as words for a comparison that is not a number's, and drops what an is-not-empty has no use for", () => {
		const test = editedRule(
			editedRule(
				{ all: [{ value: "{{a}}", op: "gt", to: 5 }] },
				{ _tag: "Compared", at: 0, op: "contains" },
			),
			{ _tag: "Against", at: 0, to: "12" },
		)
		assert.deepStrictEqual(test, { all: [{ value: "{{a}}", op: "contains", to: "12" }] })
		assert.deepStrictEqual(editedRule(test, { _tag: "Compared", at: 0, op: "isNotEmpty" }), {
			all: [{ value: "{{a}}", op: "isNotEmpty" }],
		})
		// an operator it does not know changes nothing
		assert.strictEqual(editedRule(test, { _tag: "Compared", at: 0, op: "matches" }), test)
	})

	it("says which side of a comparison is not written yet", () => {
		assert.strictEqual(unwrittenTest(BLANK_RULE), "Pick what each comparison is about.")
		const about = editedRule(BLANK_RULE, { _tag: "Filled", at: 0, text: "{{trigger.body.amount}}" })
		assert.strictEqual(unwrittenTest(about), "Say what each comparison compares with.")
		assert.isNull(unwrittenTest(editedRule(about, { _tag: "Compared", at: 0, op: "isNotEmpty" })))
		assert.isNull(unwrittenTest(editedRule(about, { _tag: "Against", at: 0, to: "100" })))
	})

	it("adds and removes comparisons, and switches between all of them and any one; the last is emptied, not removed", () => {
		const two = editedRule(BLANK_RULE, { _tag: "Added" })
		assert.lengthOf("all" in two ? two.all : [], 2)
		const any = editedRule(two, { _tag: "Grouped", group: "any" })
		assert.isTrue("any" in any && any.any.length === 2)
		const one = editedRule(any, { _tag: "Removed", at: 0 })
		assert.isTrue("any" in one && one.any.length === 1)
		assert.deepStrictEqual(editedRule(one, { _tag: "Removed", at: 0 }), {
			any: [{ value: "", op: "is", to: "" }],
		})
	})
})

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ test: RuleTest }),
	message: UiSchema.TaggedEnum({ Changed: { test: RuleTest } }),
}).make({
	init: () => ({ test: BLANK_RULE }),
	update: ($, { test }) => $.evolve({ test }),
	view: (h, model) =>
		h.div.children(
			RuleTestFields(h, {
				test: model.test,
				of: "Check",
				fills: [
					{ text: "{{trigger.body.amount}}", words: "What started it: amount" },
					...startedFields({ ...BLANK_TRIGGER, kind: "manual", runOn: "issue" }),
				],
				said: (token) => tokenWords(token, () => undefined),
				changed: (test) => ({ _tag: "Changed" as const, test }),
			}),
			h.output.attrs({ "aria-label": "Test" }).children(testWords(model.test)),
		),
})

describe("the comparison editor", () => {
	it("is built by picking: a value from the run, how it compares, what with", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(
				HtmlLocator.role("button", { name: "Take comparison 1's value from the run" }),
			)
			yield* page.click(HtmlLocator.role("menuitem", { name: "What started it: amount" }))
			// SEEN: "{{trigger.body.}}" in the field and over it; what is picked is said by its name
			yield* page.expect(HtmlLocator.role("button", { name: "Take out amount" })).toExist()
			yield* page.expect(HtmlLocator.label("Value of comparison 1")).toBeAbsent()
			yield* page.change(HtmlLocator.label("How comparison 1 compares"), "gt")
			yield* page.type(HtmlLocator.label("What comparison 1 compares with"), "100")
			yield* page
				.expect(HtmlLocator.label("Test"))
				.toHaveText("{{trigger.body.amount}} is more than 100")
			// a second comparison offers which must hold; an is-not-empty has nothing to compare with
			yield* page.click(HtmlLocator.role("button", { name: "+ And another" }))
			yield* page.change(HtmlLocator.label("How comparison 2 compares"), "isNotEmpty")
			yield* page.expect(HtmlLocator.label("What comparison 2 compares with")).toBeAbsent()
			yield* page.change(HtmlLocator.label("Which of the comparisons must hold"), "any")
			yield* page.expect(HtmlLocator.label("Which of the comparisons must hold")).toHaveValue("any")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a walk: "priority is High" was typed as the app says it everywhere, and never held: the
	// run is given "high", and took Otherwise with nothing said
	it("picks what a field of set choices compares with, by their names", async () => {
		const { layer } = world()
		const against = HtmlLocator.label("What comparison 1 compares with")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(
				HtmlLocator.role("button", { name: "Take comparison 1's value from the run" }),
			)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Its priority" }))
			yield* page.expect(HtmlLocator.role("option", { name: "High" })).toExist()
			yield* page.change(against, "high")
			yield* page.expect(HtmlLocator.label("Test")).toHaveText("{{trigger.body.priority}} is high")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
