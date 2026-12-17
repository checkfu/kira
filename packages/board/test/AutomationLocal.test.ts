import { assert, describe, it } from "vitest"
import type { Definition } from "../src/Automations.ts"
import { fillAll, fillInput, localSafe, testHolds, turnOf } from "../src/AutomationLocal.ts"
import type { Scope } from "../src/AutomationLocal.ts"

// What a run kira drives itself does at each step: decided from the trigger's body and what the
// steps before it gave, as the agent service would decide it.

const BOT = `agent_${"c".repeat(32)}`
const scope: Scope = {
	trigger: { amount: 150, title: 'Re: "x"', tags: ["a", "b"], who: { name: "Ada" } },
	outputs: new Map([["file", { key: "KIR-7" }]]),
}

const flow: Definition = {
	trigger: { kind: "webhook" },
	start: "check",
	steps: {
		check: {
			kind: "if",
			rules: [
				{
					when: "{{trigger.body.amount}} is more than 100",
					next: "file",
					test: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
				},
			],
			otherwise: null,
		},
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "Big: {{trigger.body.title}}", labels: ["{{trigger.body.tags}}"] },
			next: "pause",
			failed: "stop",
		},
		pause: { kind: "wait", seconds: 60, next: "ask" },
		ask: { kind: "approve", message: "Ship {{nodes.file.output.key}}?", yes: "stop", no: null },
		stop: { kind: "end", result: "{{nodes.file.output.key}}" },
	},
	bot: BOT,
	budget: 0,
}

describe("a flow kira runs itself", () => {
	it("is one whose every step needs no model and nothing outside", () => {
		assert.isTrue(localSafe(flow))
		assert.isFalse(
			localSafe({
				...flow,
				steps: { ...flow.steps, say: { kind: "agent", prompt: "Hi", next: null } },
			}),
		)
		assert.isFalse(
			localSafe({
				...flow,
				steps: {
					...flow.steps,
					call: { kind: "web", method: "GET", url: "https://example.com", next: null },
				},
			}),
		)
	})

	it("fills a text from the trigger's body and a step's output, and what it can't find as nothing", () => {
		assert.strictEqual(
			fillAll("{{trigger.body.who.name}} / {{nodes.file.output.key}}", scope),
			"Ada / KIR-7",
		)
		assert.strictEqual(fillAll("[{{trigger.body.tags}}]", scope), '[["a","b"]]')
		assert.strictEqual(fillAll("x{{trigger.body.nope}}y{{nodes.none.output.z}}z", scope), "xyz")
	})

	it("reads each placeholder once: braces inside a value come out as they are", () => {
		const held: Scope = {
			trigger: { note: "see {{trigger.body.secret}} and {{nodes.file.output.key}}", secret: "S" },
			outputs: new Map([["file", { key: "{{trigger.body.secret}}" }]]),
		}
		assert.strictEqual(
			fillAll("[{{trigger.body.note}}] [{{nodes.file.output.key}}]", held),
			"[see {{trigger.body.secret}} and {{nodes.file.output.key}}] [{{trigger.body.secret}}]",
		)
		assert.deepStrictEqual(fillInput({ a: "{{trigger.body.note}}" }, held), {
			a: "see {{trigger.body.secret}} and {{nodes.file.output.key}}",
		})
	})

	it("fills an action's input string by string, leaving what is not a string as it is", () => {
		assert.deepStrictEqual(
			fillInput(
				{ a: "{{trigger.body.title}}", n: 3, ok: true, l: ["{{nodes.file.output.key}}", "fixed"] },
				scope,
			),
			{
				a: 'Re: "x"',
				n: 3,
				ok: true,
				l: ["KIR-7", "fixed"],
			},
		)
	})

	it("decides an if by its comparison, else by its text, else otherwise", () => {
		assert.deepStrictEqual(turnOf(flow, "check", scope), { _tag: "Go", to: "file" })
		assert.deepStrictEqual(turnOf(flow, "check", { ...scope, trigger: { amount: 50 } }), {
			_tag: "Go",
			to: null,
		})
		const texted: Definition = {
			...flow,
			steps: {
				...flow.steps,
				check: {
					kind: "if",
					rules: [{ when: "{{trigger.body.ok}}", next: "file" }],
					otherwise: null,
				},
			},
		}
		assert.deepStrictEqual(turnOf(texted, "check", { ...scope, trigger: { ok: true } }), {
			_tag: "Go",
			to: "file",
		})
		assert.deepStrictEqual(turnOf(texted, "check", { ...scope, trigger: { ok: false } }), {
			_tag: "Go",
			to: null,
		})
	})

	it("judges comparisons as numbers where both read as one, and as text else", () => {
		const test = (
			op: "is" | "isNot" | "contains" | "gt" | "gte" | "lt" | "lte" | "isNotEmpty",
			value: string,
			to?: string | number,
		) => testHolds({ all: [{ value, op, ...(to === undefined ? {} : { to }) }] }, scope)
		assert.isTrue(test("is", "{{trigger.body.amount}}", "150.0"))
		assert.isTrue(test("isNot", "{{trigger.body.title}}", "other"))
		assert.isTrue(test("contains", "{{trigger.body.title}}", "x"))
		assert.isTrue(test("gte", "{{trigger.body.amount}}", 150))
		assert.isFalse(test("lt", "{{trigger.body.amount}}", 150))
		assert.isTrue(test("lte", "{{trigger.body.amount}}", 150))
		assert.isFalse(test("gt", "{{trigger.body.title}}", 1))
		assert.isTrue(test("isNotEmpty", "{{trigger.body.amount}}"))
		assert.isFalse(test("isNotEmpty", "{{trigger.body.nope}}"))
		assert.isTrue(
			testHolds(
				{
					any: [
						{ value: "{{trigger.body.nope}}", op: "isNotEmpty" },
						{ value: "a", op: "is", to: "a" },
					],
				},
				scope,
			),
		)
	})

	it("turns an action, a wait, an approval and an end into what the runner does", () => {
		assert.deepStrictEqual(turnOf(flow, "file", scope), {
			_tag: "Act",
			command: "IssueFile",
			input: { title: 'Big: Re: "x"', labels: ['["a","b"]'] },
			next: "pause",
			failed: "stop",
		})
		assert.deepStrictEqual(turnOf(flow, "pause", scope), { _tag: "Wait", seconds: 60, to: "ask" })
		assert.deepStrictEqual(turnOf(flow, "ask", scope), {
			_tag: "Ask",
			message: "Ship KIR-7?",
			yes: "stop",
			no: null,
		})
		assert.deepStrictEqual(turnOf(flow, "stop", scope), { _tag: "End", result: "KIR-7" })
		assert.deepStrictEqual(turnOf(flow, "nope", scope), {
			_tag: "Cannot",
			why: "nope is not a step.",
		})
	})
})
