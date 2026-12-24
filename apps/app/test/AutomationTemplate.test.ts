import { assert, it } from "vitest"
import { readTemplate, templateOf } from "../src/AutomationTemplate.ts"
const trigger = { kind: "manual", inputs: ["name"] } as const
const steps = {
	greet: { kind: "transform", template: "Hello {{trigger.body.name | trim}}", next: "answer" },
	answer: { kind: "end", result: "{{nodes.greet.output}}" },
} as const
const source = { trigger, steps, start: "greet", bot: "private_bot", budget: 7391, errorLimit: 4 }
const template = { format: "kira.automation.v1", trigger, steps, start: "greet" }
it("transfers only the reviewed graph and needs a new identity", () => {
	const file = templateOf(source)
	assert.isUndefined(file.error)
	if (!file.text) {
		throw Error("no file")
	}
	assert.deepEqual(JSON.parse(file.text), template)
	assert.deepEqual(readTemplate(file.text).definition, {
		trigger,
		start: "greet",
		steps,
		bot: "",
		budget: 100,
	})
})
it("rejects added fields, bad graphs, invalid input and untrusted references", () => {
	for (const bad of [
		{ format: "v2" },
		{ bot: "mine" },
		{ trigger: { ...trigger, on: "issue" } },
		{ start: "lost" },
		{ steps: { ...steps, bad: { kind: "end" } } },
		{ steps: { ...steps, "bad.id": { kind: "end" } } },
		...[
			{ next: "greet" },
			{ next: "lost" },
			{ kind: "code", script: "run" },
			{ script: "run" },
			{ template: "a".repeat(4001) },
			{ template: "{{nodes.greet.output}}" },
			{ template: "{{trigger.body.missing}}" },
			{ template: "{{secrets.private}}" },
		].map((change) => ({ steps: { ...steps, greet: { ...steps.greet, ...change } } })),
	]) {
		assert.isString(
			readTemplate(JSON.stringify({ ...template, ...bad })).error,
			JSON.stringify(bad).slice(0, 100),
		)
	}
	assert.isString(readTemplate("{").error)
	assert.isString(readTemplate(" ".repeat(65_536) + JSON.stringify(template)).error)
	assert.include(
		templateOf({ ...source, steps: { greet: { kind: "sub", automation: "private", next: null } } })
			.error ?? "",
		"“Greet”",
	)
})

it("preserves both exits of a condition and refuses unavailable branch outputs", () => {
	const branch = {
		kind: "if",
		rules: [{ when: "{{trigger.body.name}}", next: "greet" }],
		otherwise: "skip",
	} as const
	const both = {
		...source,
		start: "check",
		steps: { ...steps, check: branch, skip: { kind: "end", result: "Skipped" } as const },
	}
	const reviewed = templateOf(both)
	assert.isUndefined(reviewed.error)
	assert.deepEqual(reviewed.definition?.steps, both.steps)
	const broken = { ...both, steps: { ...both.steps, skip: steps.answer } }
	assert.include(templateOf(broken).error ?? "", "skip.result")
})
