import { Schema } from "effect"
import { runInNewContext } from "node:vm"
import { assert, describe, it } from "vitest"
import {
	automationNodeCountOf,
	graphOf,
	OUTPUT_MOST,
	SECRET_SHOWN,
	shownOutput,
} from "../src/AutomationGraph.ts"
import type { Definition } from "../src/Automations.ts"
import { isList } from "../src/JsonValues.ts"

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
const none = () => false

/** A node a loop's bot goes round by, as far as the test follows it. */
const readNode = Schema.decodeUnknownSync(
	Schema.Union([
		Schema.Struct({
			type: Schema.Literal("code"),
			script: Schema.String,
			then: Schema.Struct({ out: Schema.String }),
		}),
		Schema.Struct({
			type: Schema.Literal("agent"),
			then: Schema.Struct({ done: Schema.String }),
		}),
		Schema.Struct({ type: Schema.Literal("if"), else: Schema.String }),
	]),
)
const readHeld = Schema.decodeUnknownSync(
	Schema.Struct({ item: Schema.Json, going: Schema.Boolean, more: Schema.Boolean }),
)
/** What a script answers, as the service keeps it. */
const readJson = (value: unknown) => Schema.decodeUnknownSync(Schema.Json)(structuredClone(value))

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
				done: { kind: "end", result: "{{trigger.body.service}}" },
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
					done: { type: "end", result: "{{trigger.body.service}}" },
				},
			},
		})
	})

	// SEEN on a real deployment: the agent service's own decide step runs only where that deployment
	// holds a key of its own, so every automation with one turned itself off
	it("asks a decision of a model with no tools, reads its answer, and asks once more", () => {
		const made = graphOf(
			definition({
				d: { kind: "decide", question: "Is it urgent?", paths: { Yes: "e", No: null } },
				e: { kind: "end" },
			}),
			none,
		)
		const graph = "graph" in made ? made.graph : assert.fail(JSON.stringify(made.problems))
		assert.strictEqual(graph.start, "d__judge")
		assert.deepStrictEqual(Object.keys(graph.nodes), ["d__judge", "d", "d__way", "e"])
		const { prompt, ...judge } = graph.nodes["d__judge"] ?? {}
		assert.deepStrictEqual(judge, {
			type: "agent",
			agent: { type: "agent", id: "kira-decider", version: 1 },
			vault_ids: [],
			then: { done: "d", needs_action: null, error: null },
		})
		assert.include(String(prompt), "Is it urgent?")
		assert.include(String(prompt), "- Yes\n- No")
		const when = (to: string) => ({
			all: [{ value: "{{nodes.d.output.answer}}", op: "equals", to }],
		})
		assert.deepStrictEqual(graph.nodes["d__way"], {
			type: "if",
			cases: [
				{ when: when(""), then: "d__judge" },
				{ when: when("Yes"), then: "e" },
				{ when: when("No"), then: null },
			],
			else: null,
			repeat: { exit: "case_1", max_attempts: 2, exhausted: null },
		})
	})

	it("asks a question that fills in what an earlier step wrote where the service fills it", () => {
		const question = "Is {{nodes.a.output.text}} urgent?"
		const made = graphOf(
			definition({
				a: { kind: "agent", prompt: "Look", next: "d" },
				d: { kind: "decide", question, paths: { yes: null, no: null } },
			}),
			none,
		)
		const nodes = "graph" in made ? made.graph.nodes : assert.fail(JSON.stringify(made.problems))
		assert.isTrue(String(nodes["d__judge"]?.["prompt"]).startsWith(`${question}\n`))
	})

	it("tests no more answers at one step than the service takes", () => {
		const paths = Object.fromEntries(Array.from({ length: 32 }, (_, at) => [`Team ${at}`, null]))
		const made = graphOf(definition({ d: { kind: "decide", question: "Who?", paths } }), none)
		const nodes = "graph" in made ? made.graph.nodes : assert.fail(JSON.stringify(made.problems))
		const tests = ["d__way", "d__wayx", "d__wayxx"].map((name) => nodes[name])
		assert.deepStrictEqual(
			tests.map((test) => [isList(test?.["cases"]) && test["cases"].length, test?.["else"]]),
			[
				[16, "d__wayx"],
				[16, "d__wayxx"],
				[1, null],
			],
		)
	})

	it.each([
		["Yes", "Yes"],
		["  **yes**. ", "Yes"],
		['"No"', "No"],
		["Yes, it is urgent", ""],
		["Yes\nNo", ""],
		["", ""],
	])("reads the answer %j as %j, and guesses at nothing", (said, answer) => {
		const made = graphOf(
			definition({ d: { kind: "decide", question: "?", paths: { Yes: null, No: null } } }),
			none,
		)
		const script = "graph" in made ? String(made.graph.nodes["d"]?.["script"]) : ""
		const read = (before: Readonly<Record<string, Schema.Json>>) =>
			String(
				runInNewContext(`JSON.stringify((({ trigger, nodes }) => { ${script} })(given))`, {
					given: { trigger: {}, nodes: { d__judge: { output: { text: said } }, ...before } },
				}),
			)
		assert.strictEqual(read({}), JSON.stringify({ answer }))
		// asked a second time, an answer that is none of them is the end of it
		const again = { d: { output: { answer: "" } } }
		if (answer === "") {
			assert.throws(() => {
				read(again)
			}, /neither answer was one of its choices/u)
		} else {
			assert.strictEqual(read(again), JSON.stringify({ answer }))
		}
	})

	it("puts a loop's step inside it, and waits for another automation kira runs as a step", () => {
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
			(id) => id === "a2",
		)
		assert.deepStrictEqual(made, {
			graph: {
				start: "each",
				nodes: {
					each: {
						type: "each",
						items: "{{trigger.body.urls}}",
						max_items: 10,
						do: {
							type: "http",
							method: "POST",
							url: "{{trigger.item}}",
							// each item under a key of its own: a retry sends again none that went
							headers: {
								"Idempotency-Key": "kira-{{trigger.body.run}}-ping-{{trigger.index}}",
							},
							body: "{}",
						},
						then: { out: "other", error: null },
					},
					other: {
						type: "wait",
						until: { signal: "other", timeout: 86_400 },
						then: { out: null, timed_out: null },
					},
				},
			},
		})
	})

	it("says what it cannot send yet: an automation never turned on", () => {
		const made = graphOf(
			definition({
				s: { kind: "sub", automation: "a9", next: null },
			}),
			none,
		)
		assert.deepStrictEqual(made, {
			problems: [{ step: "s", why: "The automation it runs has not been turned on yet." }],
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

	it("asks before a step set to ask every time, marked or not, and ends a run at a step turned off", () => {
		const steps: Definition["steps"] = {
			ping: {
				kind: "web",
				method: "GET",
				url: "https://x.example/{{trigger.body.a}}",
				next: "post",
			},
			post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: null },
		}
		const made = graphOf(definition(steps), none, { ping: "each", post: "off" })
		const graph = "graph" in made ? made.graph : undefined
		// no question of where the words came from: every run asks first
		assert.strictEqual(graph?.start, "ping__ask")
		assert.strictEqual(graph?.nodes["ping__gate"], undefined)
		assert.deepStrictEqual(graph?.nodes["ping__ask"]?.["then"], {
			approved: "ping",
			declined: null,
			timed_out: null,
		})
		// the step before goes on to the end that says nothing went out, never to the step
		assert.deepStrictEqual(graph?.nodes["ping"]?.["then"], { out: "post__off", error: null })
		assert.deepStrictEqual(graph?.nodes["post__off"], {
			type: "end",
			result: "post is turned off: nothing went out.",
		})
	})

	const asking = (over: Definition["steps"] = {}) =>
		definition({
			each: { kind: "loop", items: "{{trigger.body.names}}", max: 10, each: "ask", next: "done" },
			ask: {
				kind: "agent",
				prompt: "Greet {{trigger.item.name}}, {{ trigger.index }} of {{trigger.body.items}}",
				next: null,
			},
			done: { kind: "end", result: "{{nodes.each.output}}" },
			...over,
		})

	it("goes round a loop's bot once for each item, and answers with what each gave", () => {
		const made = graphOf(asking(), none)
		assert.ok("graph" in made, JSON.stringify(made))
		const { start, nodes } = made.graph
		assert.strictEqual(
			nodes["ask"]?.["prompt"],
			"Greet {{nodes.each__item.output.item.name}}, {{nodes.each__item.output.index }} of {{trigger.body.items}}",
		)
		/** The graph run as the service runs one: what it asked the bot of, and what the loop gave. */
		const run = (names: Schema.Json) => {
			const gave: Record<string, { readonly output: Schema.Json }> = {}
			const asked: Array<Schema.Json> = []
			let backs = 0
			for (let at = start, steps = 0; at !== "done"; steps += 1) {
				assert.isBelow(steps, 100)
				const node = readNode(nodes[at])
				if (node.type === "code") {
					gave[at] = { output: readJson(ran(node, { body: { names } }, gave)) }
					at = node.then.out
					continue
				}
				const held = readHeld(gave["each__item"]?.output)
				if (node.type === "agent") {
					asked.push(held.item)
					gave[at] = { output: { text: `Hi ${String(held.item)}` } }
					at = node.then.done
				} else if (at === "each__more") {
					at = held.going ? "ask" : node.else
				} else if (held.more) {
					// the tenth time is refused by the service, and goes to the end instead
					backs += 1
					at = backs >= 10 ? "each" : "each__item"
				} else {
					at = node.else
				}
			}
			return { asked, gave: gave["each"]?.output }
		}
		for (const count of [0, 1, 2, 10]) {
			const names = Array.from({ length: count }, (_, at) => `p${at}`)
			assert.deepStrictEqual(run(names), {
				asked: names,
				gave: names.map((name) => ({ text: `Hi ${name}` })),
			})
		}
		assert.throws(() => run(Array.from({ length: 11 }, String)), /at most 10 items/u)
		assert.throws(() => run("no list"), /has to be a list/u)
	})

	it("leads to a loop's bot by its next item, dry and not, and takes another bot for it", () => {
		const first = {
			first: { kind: "wait", seconds: 1, next: "each" },
			ask: { kind: "agent", prompt: "Hi", bot: "bot_other", next: null },
		} satisfies Definition["steps"]
		for (const how of [{}, { dry: true }]) {
			const made = graphOf({ ...asking(first), start: "first" }, none, {}, how)
			assert.ok("graph" in made, JSON.stringify(made))
			assert.deepStrictEqual(made.graph.nodes["first"]?.["then"], { out: "each__item" })
			assert.deepStrictEqual(made.graph.nodes["ask"]?.["vault_ids"], ["kira-step-bot:bot_other"])
		}
	})

	it("refuses a step named where kira puts its yes", () => {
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
			problems: [
				{
					step: "post",
					why: "Rename post__gate, post__ask or post__off: kira puts its yes there.",
				},
			],
		})
	})
})

/** Runs a code step's script as Checkfu does: given what the trigger sent and what steps gave back. */
/** What Checkfu hands a code step: what the trigger sent, or what the steps before gave back. */
type Given = Readonly<Record<string, Schema.Json>>
const Script = Schema.Struct({ script: Schema.String })
const Sent = Schema.Struct({ would_send: Schema.Struct({ body: Schema.String }) })
const ran = (node: unknown, trigger: Given, nodes: Given = {}) => {
	const { script } = Schema.decodeUnknownSync(Script)(node)
	return runInNewContext(`(() => { ${script} })()`, { trigger, nodes }) as unknown
}

describe("a dry run's graph", () => {
	it("answers each request with what it would have sent, filled in, and asks for no yes", () => {
		const steps: Definition["steps"] = {
			think: { kind: "agent", prompt: "Say hello to {{trigger.body.name}}.", next: "post" },
			post: {
				kind: "web",
				method: "POST",
				url: "https://hooks.example.com/{{trigger.body.room}}",
				body: '{"text": "{{nodes.think.output}}"}',
				next: "each",
			},
			each: { kind: "loop", items: "{{trigger.body.urls}}", max: 3, each: "ping", next: null },
			ping: { kind: "web", method: "GET", url: "https://example.com/ping", next: null },
		}
		const made = graphOf(definition(steps), none, { post: "ask" }, { dry: true })
		const graph = "graph" in made ? made.graph : undefined
		assert.strictEqual(graph?.start, "think")
		assert.deepStrictEqual(Object.keys(graph?.nodes ?? {}), ["think", "post", "each"])
		assert.strictEqual(graph?.nodes["think"]?.["type"], "agent")
		assert.deepStrictEqual(graph?.nodes["post"]?.["then"], { out: "each", error: null })
		assert.deepStrictEqual(
			ran(
				graph?.nodes["post"],
				{ body: { room: "general", run: "a1.1" } },
				{ think: { output: "hi Ada" } },
			),
			{
				dry: true,
				would_send: {
					method: "POST",
					url: "https://hooks.example.com/general",
					headers: { "Idempotency-Key": "kira-a1.1-post" },
					body: '{"text": "hi Ada"}',
				},
			},
		)
		const each = graph?.nodes["each"]?.["do"]
		assert.deepStrictEqual(ran(each, {}), {
			dry: true,
			would_send: { method: "GET", url: "https://example.com/ping", headers: {}, body: null },
		})
	})
	it("shows a secret as ‹secret›, never its value", () => {
		const steps: Definition["steps"] = {
			post: {
				kind: "web",
				method: "POST",
				url: "https://hooks.example.com/x",
				body: '{"key": "{{trigger.body.api_key}}", "who": "{{trigger.body.name}}"}',
				next: null,
			},
		}
		const made = graphOf(definition(steps), none, {}, { dry: true })
		const graph = "graph" in made ? made.graph : undefined
		const sent = Schema.decodeUnknownSync(Sent)(
			ran(graph?.nodes["post"], { body: { api_key: "sk-123", name: "Ada" } }),
		)
		assert.strictEqual(sent.would_send.body, '{"key": "‹secret›", "who": "Ada"}')
	})
})

describe("a step's output in a trace", () => {
	it("hides what is named like a credential, at any depth, and keeps the rest", () => {
		assert.deepStrictEqual(
			shownOutput({
				status: 200,
				headers: { Authorization: "Bearer x", "content-type": "json" },
				body: [{ api_key: "k", name: "Ada" }],
			}),
			{
				status: 200,
				headers: { Authorization: SECRET_SHOWN, "content-type": "json" },
				body: [{ api_key: SECRET_SHOWN, name: "Ada" }],
			},
		)
	})

	it("is cut at the most a trace shows, saying so", () => {
		const shown = shownOutput({ text: "a".repeat(OUTPUT_MOST * 2) })
		assert.strictEqual(typeof shown, "string")
		assert.strictEqual(String(shown).length, OUTPUT_MOST + 1)
		assert.isTrue(String(shown).endsWith("…"))
	})
})

describe("a draft's count of its nodes", () => {
	it("counts a decision as its judge, its reading and its test, three", () => {
		assert.strictEqual(
			automationNodeCountOf(
				definition({
					choose: { kind: "decide", question: "Is it a bug?", paths: { bug: null, fine: null } },
				}),
			),
			3,
		)
	})

	it("counts a filter with the run's end beside it", () => {
		assert.strictEqual(
			automationNodeCountOf(
				definition({
					keep: {
						kind: "if",
						filter: true,
						rules: [{ when: "{{trigger.body.go}}", next: null }],
						otherwise: null,
					},
				}),
			),
			2,
		)
	})

	it("adds what an outward step's policy puts beside it, and drops one turned off", () => {
		const sends = definition({
			send: { kind: "web", method: "POST", url: "https://x.example", next: null },
		})
		assert.strictEqual(automationNodeCountOf(sends), 1)
		assert.strictEqual(automationNodeCountOf(sends, { send: "each" }), 2)
		assert.strictEqual(automationNodeCountOf(sends, { send: "ask" }), 3)
		assert.strictEqual(automationNodeCountOf(sends, { send: "off" }), 1)
	})

	it("counts a loop with a bot's step as the five that go round", () => {
		assert.strictEqual(
			automationNodeCountOf(
				definition({
					go: { kind: "loop", items: "{{trigger.body.items}}", max: 5, each: "work", next: null },
					work: { kind: "agent", prompt: "Handle {{trigger.item}}", next: "go" },
				}),
			),
			5,
		)
	})

	it("says null for a draft that can't be written", () => {
		assert.strictEqual(
			automationNodeCountOf(
				definition({
					go: { kind: "loop", items: "{{trigger.body.items}}", max: 5, each: "nope", next: null },
				}),
			),
			null,
		)
	})
})
