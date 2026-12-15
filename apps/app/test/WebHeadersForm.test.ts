import type { Definition } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import type { Form, FormEdit } from "../src/AutomationForm.ts"
import { definitionOf, edited, formOf } from "../src/AutomationForm.ts"

const post = {
	kind: "web",
	method: "POST",
	url: "https://a.example.com/y",
	headers: { "Content-Type": "application/json", "X-From": "{{nodes.read.output.body}}" },
	next: null,
} as const
const held: Definition = {
	trigger: { kind: "manual" },
	start: "read",
	steps: {
		read: { kind: "web", method: "GET", url: "https://a.example.com/x", next: "post" },
		post,
	},
	bot: "bot_1",
	budget: 100,
}
const form = () => {
	const made = formOf(held)
	return "form" in made ? made.form : assert.fail(made.why)
}
const after = (start: Form, ...edits: ReadonlyArray<FormEdit>) => edits.reduce(edited, start)
const on = (edit: Extract<FormEdit, { _tag: "SetHeaders" }>["edit"]): FormEdit => ({
	_tag: "SetHeaders",
	index: 1,
	edit,
})
const whyOf = (made: Form) => {
	const written = definitionOf(made)
	return "why" in written ? written.why : null
}

describe("a web request's headers in the builder", () => {
	it("come back from the form as they were, and follow a step's new name", () => {
		assert.deepStrictEqual(definitionOf(form()), { definition: held })
		const renamed = after(form(), { _tag: "RenameStep", index: 0, name: "Fetch" })
		assert.strictEqual(renamed.steps[1]?.headers[1]?.value, "{{nodes.fetch.output.body}}")
	})

	it("are added, filled in and taken away; a row left empty is not saved", () => {
		const made = after(
			form(),
			on({ _tag: "Removed", at: 0 }),
			on({ _tag: "Added" }),
			on({ _tag: "Named", at: 1, name: "Accept " }),
			on({ _tag: "Valued", at: 1, value: "text/plain" }),
			on({ _tag: "Added" }),
		)
		const written = definitionOf(made)
		const post = held.steps["post"]
		if (post?.kind !== "web") {
			assert.fail("the step held is a web request")
		}
		assert.deepStrictEqual("definition" in written && written.definition.steps["post"], {
			...post,
			headers: { "X-From": "{{nodes.read.output.body}}", Accept: "text/plain" },
		})
	})

	it("say why they can't be saved: no name, two of one, a name that isn't one, a secret typed out", () => {
		const added = after(form(), on({ _tag: "Added" }), on({ _tag: "Valued", at: 2, value: "v" }))
		const named = (name: string) => whyOf(after(added, on({ _tag: "Named", at: 2, name })))
		assert.include(whyOf(added) ?? "", "Name the header")
		assert.include(named("content-type") ?? "", "two headers")
		assert.include(named("X Y") ?? "", "isn't a header's name")
		assert.include(named("Authorization") ?? "", "carries a secret")
		assert.isNull(named("X-V"))
	})
})
