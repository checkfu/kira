import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import type { Definition } from "../src/Automations.ts"

const definition = (
	steps: Definition["steps"],
	start = Object.keys(steps)[0] ?? "a",
): Definition => ({
	trigger: { kind: "manual" },
	start,
	steps,
	bot: "bot_1",
	budget: 100,
})
const none = () => undefined

describe("an automation as Checkfu's workflow", () => {
	it("makes one node per step under its own id, texts as they are", () => {
		const made = graphOf(
			definition({
				fetch: {
					kind: "web",
					method: "GET",
					url: "https://status.example/{{trigger.body.service}}",
					next: "check",
					failed: "done",
				},
				check: {
					kind: "if",
					rules: [{ when: "{{nodes.fetch.output.down}}", next: "tell" }],
					otherwise: "done",
				},
				tell: { kind: "agent", prompt: "Say what is down: {{nodes.fetch.output}}", next: "pause" },
				pause: { kind: "wait", seconds: 60, next: "ask" },
				ask: { kind: "approve", message: "Page the on-call?", yes: "done", no: null },
				done: { kind: "end", result: "{{nodes.tell.output}}" },
			}),
			none,
		)
		assert.deepStrictEqual(made, {
			graph: {
				start: "fetch",
				nodes: {
					fetch: {
						type: "http",
						method: "GET",
						url: "https://status.example/{{trigger.body.service}}",
						then: { out: "check", error: "done" },
					},
					check: {
						type: "if",
						cases: [
							{
								when: {
									any: [
										{ value: "{{nodes.fetch.output.down}}", op: "equals", to: true },
										{ value: "{{nodes.fetch.output.down}}", op: "equals", to: "true" },
									],
								},
								then: "tell",
							},
						],
						else: "done",
					},
					tell: {
						type: "agent",
						prompt: "Say what is down: {{nodes.fetch.output}}",
						then: { done: "pause", needs_action: null, error: null },
					},
					pause: { type: "wait", for: 60, then: { out: "ask" } },
					ask: {
						type: "approve",
						message: "Page the on-call?",
						then: { approved: "done", declined: null, timed_out: null },
					},
					done: { type: "end", result: "{{nodes.tell.output}}" },
				},
			},
		})
	})

	it("asks yes or no, or chooses among named answers; unsure ends the run", () => {
		const yesNo = graphOf(
			definition({
				d: { kind: "decide", question: "Is it urgent?", paths: { yes: "e", no: null } },
				e: { kind: "end" },
			}),
			none,
		)
		assert.deepStrictEqual("graph" in yesNo && yesNo.graph.nodes["d"], {
			type: "decide",
			input: "{{trigger.body}}",
			question: { type: "yes_no", ask: "Is it urgent?" },
			then: { yes: "e", no: null, unsure: null },
		})
		const choose = graphOf(
			definition({
				d: {
					kind: "decide",
					question: "Which team?",
					paths: { billing: "e", sign_in: null, other: null },
				},
				e: { kind: "end" },
			}),
			none,
		)
		assert.deepStrictEqual("graph" in choose && choose.graph.nodes["d"], {
			type: "decide",
			input: "{{trigger.body}}",
			question: {
				type: "choose",
				ask: "Which team?",
				options: { billing: "billing", sign_in: "sign in", other: "other" },
			},
			then: { billing: "e", sign_in: null, other: null, unsure: null },
		})
		assert.deepStrictEqual(
			graphOf(
				definition({ d: { kind: "decide", question: "?", paths: { "Not sure": null, no: null } } }),
				none,
			),
			{
				problems: [
					{
						step: "d",
						why: 'The answer "Not sure" must be lower-case letters, digits and _, starting with a letter.',
					},
				],
			},
		)
	})

	it("puts a loop's step inside it, and runs another automation by its Checkfu id", () => {
		const made = graphOf(
			definition({
				each: {
					kind: "loop",
					items: "{{trigger.body.urls}}",
					max: 10,
					each: "ping",
					next: "other",
				},
				ping: { kind: "web", method: "POST", url: "{{trigger.item}}", body: "{}", next: null },
				other: { kind: "sub", automation: "a2", next: null },
			}),
			(id) => (id === "a2" ? "aut_2" : undefined),
		)
		assert.deepStrictEqual(made, {
			graph: {
				start: "each",
				nodes: {
					each: {
						type: "each",
						items: "{{trigger.body.urls}}",
						max_items: 10,
						do: { type: "http", method: "POST", url: "{{trigger.item}}", body: "{}" },
						then: { out: "other", error: null },
					},
					other: { type: "run", automation_id: "aut_2", then: { out: null, error: null } },
				},
			},
		})
	})

	it("says what it cannot send yet: tools, steps Checkfu lacks, an automation never turned on", () => {
		const made = graphOf(
			definition({
				t: { kind: "tool", connection: "c1", tool: "send", input: {}, next: "s" },
				s: { kind: "sub", automation: "a9", next: "x" },
				x: { kind: "transform", template: "{{trigger.body}}", next: null },
			}),
			none,
		)
		assert.deepStrictEqual(made, {
			problems: [
				{ step: "t", why: "A tool step needs a connected app, which Kira does not hold yet." },
				{ step: "s", why: "It runs a9, which has not been turned on yet." },
				{ step: "x", why: "Checkfu cannot run a transform step yet." },
			],
		})
	})

	it("keys a request that changes something by its run and step, so a retry sends it once", () => {
		const steps: Definition["steps"] = {
			post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: "read" },
			read: { kind: "web", method: "GET", url: "https://hooks.example.com/y", next: null },
		}
		const made = graphOf(definition(steps), none, {})
		const graph = "graph" in made ? made.graph : undefined
		assert.deepStrictEqual(graph?.nodes["post"]?.["headers"], {
			"Idempotency-Key": "kira-{{trigger.body.run}}-post",
		})
		assert.strictEqual(graph?.nodes["read"]?.["headers"], undefined)
	})

	it("puts a yes before each outward step set to ask, for marked runs only; always runs straight", () => {
		const steps: Definition["steps"] = {
			each: { kind: "loop", items: "{{trigger.body.urls}}", max: 5, each: "ping", next: "post" },
			ping: { kind: "web", method: "GET", url: "{{trigger.item}}", next: null },
			post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: null },
		}
		const made = graphOf(definition(steps), none, { ping: "ask", post: "always" })
		assert.ok("graph" in made)
		const graph = "graph" in made ? made.graph : undefined
		// the loop is the step a run reaches, so the yes goes before the loop
		assert.strictEqual(graph?.start, "each__gate")
		assert.deepStrictEqual(graph?.nodes["each__gate"], {
			type: "if",
			cases: [
				{
					when: { all: [{ value: "{{trigger.body.outside}}", op: "equals", to: true }] },
					then: "each__ask",
				},
			],
			else: "each",
		})
		assert.deepStrictEqual(
			graph?.nodes["each__ask"]?.["message"],
			"For each of {{trigger.body.urls}}:\nGET {{trigger.item}}",
		)
		assert.strictEqual(graph?.nodes["post__gate"], undefined)
		assert.deepStrictEqual(graph?.nodes["each"]?.["then"], { out: "post", error: null })
	})

	it("refuses a step named where Kira puts its yes", () => {
		const made = graphOf(
			definition({
				post: {
					kind: "web",
					method: "POST",
					url: "https://x.example/{{trigger.body.a}}",
					next: "post__ask",
				},
				post__ask: { kind: "end" },
			}),
			none,
			{ post: "ask" },
		)
		assert.deepStrictEqual(made, {
			problems: [{ step: "post", why: "Rename post__gate or post__ask: Kira puts its yes there." }],
		})
	})
})
