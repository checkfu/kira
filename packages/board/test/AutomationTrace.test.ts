import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { AutomationRunTrace } from "../src/Api.ts"
import { OUTPUT_MOST, SECRET_SHOWN } from "../src/AutomationGraph.ts"
import type { Definition } from "../src/Automations.ts"
import { TraceStep } from "../src/Automations.ts"
import { ranStep, startedWith, withWritten, writtenOf } from "../src/AutomationTrace.ts"

// A run's steps as a person reads them: what Checkfu ran, with what each step's version wrote
// beside it, and the steps the run never came to. Nothing is filled in that Kira does not hold.

const BOT = `agent_${"c".repeat(32)}`

const triage: Definition = {
	trigger: { kind: "webhook" },
	start: "read",
	steps: {
		read: { kind: "agent", prompt: "Read {{trigger.body.title}}.", next: "file" },
		file: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/bugs",
			body: "{{nodes.read.output.text}}",
			next: "done",
		},
		done: { kind: "end", result: "Filed." },
	},
	bot: BOT,
	budget: 100,
}

describe("a run's steps with what their version wrote", () => {
	it("puts each step's kind and words beside what Checkfu ran, and lists the ones it never came to", () => {
		const steps = withWritten(triage, [
			ranStep({ step: "read", output: { text: "A bug." }, tookMs: 1200, tokens: 300 }),
			ranStep({ step: "file", failed: "The host answered 500." }),
		])
		assert.deepStrictEqual(
			steps.map(({ step, kind, written, reached, failed }) => [
				step,
				kind,
				written,
				reached,
				failed,
			]),
			[
				["read", "agent", "Read {{trigger.body.title}}.", true, null],
				[
					"file",
					"web",
					"POST https://hooks.example.com/bugs\n\n{{nodes.read.output.text}}",
					true,
					"The host answered 500.",
				],
				["done", "end", "Filed.", false, null],
			],
		)
		// what Checkfu said of a step is kept as it said it
		assert.strictEqual(steps[0]?.tookMs, 1200)
		assert.strictEqual(steps[0]?.tokens, 300)
	})

	it("leaves a step Kira put in, and a run whose version no longer reads, as Checkfu ran them", () => {
		const gate = ranStep({ step: "file__ask", went: "approved" })
		assert.deepStrictEqual(withWritten(triage, [gate])[0], gate)
		assert.deepStrictEqual(withWritten(null, [gate]), [gate])
	})

	it("never fills in a step: the words are the version's, with their {{…}} as written", () => {
		for (const step of Object.values(triage.steps)) {
			const written = writtenOf(step)
			assert.isFalse(written?.includes("A bug.") ?? false)
		}
		assert.include(writtenOf(triage.steps["read"]!), "{{trigger.body.title}}")
	})

	it("hides what is named like a credential in a tool step's input, and cuts a long step", () => {
		const written = writtenOf({
			kind: "tool",
			connection: "mail",
			tool: "send",
			input: {
				to: "ada@example.com",
				api_key: "sk-live-123",
				headers: { Authorization: "Bearer abc" },
			},
			next: null,
		})
		assert.include(written, "mail · send")
		assert.include(written, "ada@example.com")
		assert.notInclude(written, "sk-live-123")
		assert.notInclude(written, "Bearer abc")
		assert.include(written, SECRET_SHOWN)
		const long = writtenOf({ kind: "agent", prompt: "x".repeat(OUTPUT_MOST + 50), next: null })
		assert.strictEqual(long?.length, OUTPUT_MOST + 1)
	})
})

describe("what a run started with, as its steps show it", () => {
	it("reads a kept body as JSON, with anything named like a credential hidden", () => {
		assert.deepStrictEqual(
			startedWith(
				JSON.stringify({ title: "Crash on save", token: "whsec_123", nested: { password: "p" } }),
			),
			{ title: "Crash on save", token: SECRET_SHOWN, nested: { password: SECRET_SHOWN } },
		)
	})

	it("keeps a body that is not JSON as text, cut, and says none where there was none", () => {
		assert.strictEqual(startedWith("plain words"), "plain words")
		assert.strictEqual(startedWith("y".repeat(OUTPUT_MOST + 9)), `${"y".repeat(OUTPUT_MOST)}…`)
		assert.isNull(startedWith(null))
		assert.isNull(startedWith(""))
	})
})

describe("a trace from the version before", () => {
	it("reads a step without what it gained: reached, with nothing written or timed", () => {
		assert.deepStrictEqual(
			Schema.decodeSync(TraceStep)({ step: "read", failed: null, output: "ok" }),
			{
				step: "read",
				failed: null,
				output: "ok",
				kind: null,
				written: null,
				filled: null,
				reached: true,
				tookMs: null,
				tokens: null,
				micros: null,
				went: null,
			},
		)
	})

	it("reads an answer without what started the run", () => {
		assert.deepStrictEqual(Schema.decodeSync(AutomationRunTrace.successSchema)({ steps: [] }), {
			steps: [],
			started: null,
		})
	})
})
