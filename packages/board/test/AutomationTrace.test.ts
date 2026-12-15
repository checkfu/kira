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

	// KIR-645. As the agent service at fc9c5a06 reports a run: a loop is one step, `each`, whose
	// output is each item's in order; what a branch did is read apart and put after the at-once step
	it("stands what a loop and an at-once step ran under them, each time of a loop a row", () => {
		const tells: Definition = {
			trigger: { kind: "manual" },
			start: "both",
			steps: {
				each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "tell", next: "done" },
				tell: {
					kind: "act",
					command: "MessagePost",
					input: { body: "Hello {{trigger.item}}" },
					next: null,
				},
				both: { kind: "parallel", branches: ["left", "right"], next: "each" },
				left: { kind: "wait", seconds: 1, next: "left_too" },
				left_too: { kind: "wait", seconds: 1, next: null },
				right: { kind: "wait", seconds: 2, next: null },
				done: { kind: "end" },
			},
			bot: BOT,
			budget: 100,
		}
		const seen = (ran: ReadonlyArray<Parameters<typeof ranStep>[0]>) =>
			withWritten(tells, ran.map(ranStep), { names: ["Ada", "Bea"] }).map(
				({ step, within, reached, item }) =>
					[step, within, reached, item === null ? null : `${item.at} of ${item.of}`] as const,
			)
		const branches = [{ step: "left" }, { step: "left_too" }, { step: "right" }]
		assert.deepStrictEqual(
			seen([{ step: "both" }, ...branches, { step: "each", output: [{}, {}] }, { step: "done" }]),
			[
				["both", null, true, null],
				["left", "both", true, null],
				["left_too", "both", true, null],
				["right", "both", true, null],
				["each", null, true, null],
				["tell", "each", true, "1 of 2"],
				["tell", "each", true, "2 of 2"],
				["done", null, true, null],
			],
		)
		// still going: the at-once step is listed only once it is over, and its branches are under it
		assert.deepStrictEqual(seen([{ step: "left" }]), [
			["both", null, false, null],
			["left", "both", true, null],
			["left_too", "both", false, null],
			["right", "both", false, null],
			["each", null, false, null],
			["tell", "each", false, null],
			["done", null, false, null],
		])
	})

	it("says each time of a loop with its own item and answer, and a failed one as it failed", () => {
		const tells: Definition = {
			trigger: { kind: "manual" },
			start: "each",
			steps: {
				each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "tell", next: null },
				tell: {
					kind: "web",
					method: "POST",
					url: "https://hooks.example.com/hi",
					body: "{{trigger.index}}: {{trigger.item.name}}",
					next: null,
				},
			},
			bot: BOT,
			budget: 100,
		}
		const trigger = { names: [{ name: "Ada" }, { name: "Bea" }] }
		const times = (ran: Parameters<typeof ranStep>[0]) =>
			withWritten(tells, [ranStep(ran)], trigger)
				.slice(1)
				.map(({ step, reached, failed, filled, output }) => [step, reached, failed, filled, output])
		assert.deepStrictEqual(times({ step: "each", output: [{ status: 200 }, { status: 201 }] }), [
			["tell", true, null, "POST https://hooks.example.com/hi\n\n0: Ada", { status: 200 }],
			["tell", true, null, "POST https://hooks.example.com/hi\n\n1: Bea", { status: 201 }],
		])
		// an empty list runs it for nothing
		assert.deepStrictEqual(times({ step: "each", output: [] }), [["tell", false, null, null, null]])
		// the service says one item failed and not which; its item is not guessed at
		const failed = "The host answered 500."
		assert.deepStrictEqual(times({ step: "each", failed, failedAs: "workflow_http_failed" }), [
			["tell", true, failed, null, null],
		])
		assert.deepStrictEqual(
			times({ step: "each", failed: "No list.", failedAs: "workflow_each_items_invalid" }),
			[["tell", false, null, null, null]],
		)
	})

	it("says each item a loop's bot worked on under the one loop, and nothing of the steps that go round", () => {
		const asks: Definition = {
			...triage,
			start: "each",
			steps: {
				each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "ask", next: null },
				ask: { kind: "agent", prompt: "Greet {{trigger.item}}", next: null },
			},
		}
		const took = (index: number) => [
			ranStep({ step: "each__item", output: { item: "x", index, of: 2, gave: [] } }),
			ranStep({ step: "each__more", went: "case_1" }),
		]
		const said = (text: string) => ranStep({ step: "ask", output: { text }, micros: 5 })
		const back = ranStep({ step: "each__back", went: "case_1" })
		const rows = (ran: ReadonlyArray<TraceStep>) =>
			withWritten(asks, ran, { names: ["Ada", "Bea"] }).map((row) => [
				row.step,
				row.within,
				row.reached,
				row.item === null ? null : `${row.item.at} of ${row.item.of}`,
				row.filled,
				row.failed,
			])
		const ada = ["ask", "each", true, "1 of 2", "Greet Ada", null]
		const bea = ["ask", "each", true, "2 of 2", "Greet Bea", null]
		const loop = (reached: boolean, failed: string | null = null) => [
			"each",
			null,
			reached,
			null,
			rows([ranStep({ step: "each", output: [] })])[0]?.[4],
			failed,
		]
		const first = [...took(0), said("Hi Ada")]
		// the first is done and the second at work: the loop is not over
		assert.deepStrictEqual(rows([...first, back, ...took(1)]), [loop(false), ada])
		const both = [...first, back, ...took(1), said("Hi Bea"), back]
		const gave = [{ text: "Hi Ada" }, { text: "Hi Bea" }]
		assert.deepStrictEqual(rows([...both, ranStep({ step: "each", output: gave })]), [
			loop(true),
			ada,
			bea,
		])
		// one that failed is the item's, and the loop's with it
		const failed = ranStep({ step: "ask", failed: "No." })
		assert.deepStrictEqual(rows([...first, back, ...took(1), failed]), [
			loop(true, "No."),
			ada,
			[...bea.slice(0, 5), "No."],
		])
		// a retry goes on at the item it failed at, and says so
		assert.deepStrictEqual(rows([...took(1), said("Hi Bea")]), [loop(false), bea])
		// no list: no item began
		assert.deepStrictEqual(rows([ranStep({ step: "each__item", failed: "No list." })]), [
			loop(true, "No list."),
			["ask", "each", false, null, null, null],
		])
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
				failedAs: null,
				within: null,
				item: null,
			},
		)
	})

	it("reads an answer without what started the run", () => {
		assert.deepStrictEqual(Schema.decodeSync(AutomationRunTrace.successSchema)({ steps: [] }), {
			steps: [],
			started: null,
		})
	})

	it("shows a decision as one step, with its answer and all it took", () => {
		const definition: Definition = {
			trigger: { kind: "manual" },
			start: "urgent",
			steps: {
				urgent: { kind: "decide", question: "Is it urgent?", paths: { Yes: "page", No: null } },
				page: { kind: "agent", prompt: "Page: {{nodes.urgent.output.answer}}", next: null },
			},
			bot: "bot_1",
			budget: 100,
		}
		const asked = { tookMs: 400, tokens: 10, micros: 5 }
		const none = [
			ranStep({ step: "urgent__judge", output: { text: "Perhaps" }, went: "done", ...asked }),
			ranStep({ step: "urgent", output: { answer: "" }, went: "out" }),
			ranStep({ step: "urgent__way", went: "case_1" }),
		]
		const rows = withWritten(definition, [
			...none,
			ranStep({ step: "urgent__judge", output: { text: "Yes" }, went: "done", ...asked }),
			ranStep({ step: "urgent", output: { answer: "Yes", why: "It is down." }, went: "out" }),
			ranStep({ step: "urgent__way", went: "case_2" }),
			ranStep({ step: "page", output: { text: "ok" } }),
		])
		assert.deepStrictEqual(
			rows.map(({ step, kind, output, filled }) => [step, kind, output, filled]),
			[
				["urgent", "decide", "Yes\nIt is down.", null],
				["page", "agent", { text: "ok" }, "Page: Yes"],
			],
		)
		const { tookMs, tokens, micros, went } = rows[0] ?? ranStep({ step: "" })
		assert.deepStrictEqual([tookMs, tokens, micros, went], [800, 20, 10, "Yes"])
		const failed = withWritten(definition, [
			...none,
			ranStep({ step: "urgent__judge", output: { text: "Maybe" }, ...asked }),
			ranStep({ step: "urgent", failed: "Neither." }),
		])
		assert.deepStrictEqual(
			failed.map(({ step, output, failed, reached }) => [step, output, failed, reached]),
			[
				["urgent", null, "Neither.", true],
				["page", null, null, false],
			],
		)
	})
})
