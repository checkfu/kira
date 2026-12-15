import type { Schema } from "effect"
import { assert, describe, it } from "vitest"
import {
	formatProblems,
	formatProblemsOf,
	formatScript,
	FORMATTERS,
} from "../src/AutomationFormat.ts"
import { graphOf } from "../src/AutomationGraph.ts"
import type { FormatterName } from "../src/AutomationFormat.ts"
import type { Definition } from "../src/Automations.ts"
import { STEPS_RUN } from "../src/Automations.ts"
import { ranScript } from "./scripts.ts"

// KIR-335: a format step makes text or JSON from what a run holds, in a code step of its own. The
// script is run here as the agent service runs it: handed the trigger and each step's answer.

const run = (template: string, trigger: Schema.Json = {}, nodes: Schema.Json = {}) =>
	ranScript(formatScript(template), trigger, nodes)

const body = {
	body: {
		title: "  Fix the login  ",
		created: "2026-12-15T09:30:00.000Z",
		price: "12.5",
		status: "open",
		payload: '{"user":{"name":"Ada"}}',
		long: "abcdefghij",
	},
}

describe("a format step", () => {
	it("fills text from the trigger and the steps before, as it is written", () => {
		assert.strictEqual(run("Hi {{trigger.body.status}}!", body), "Hi open!")
		assert.strictEqual(
			run("{{nodes.find.output.text}} / {{trigger.body.nope}}", body, {
				find: { output: { text: "found" } },
			}),
			"found / ",
		)
	})

	it("makes JSON when the template is JSON, each string filled, a lone path keeping its type", () => {
		const made = run(
			'{ "title": "{{trigger.body.title | trim}}", "due": "{{trigger.body.created | shift:+3d | date:day}}", "n": "{{trigger.body.count}}", "tags": ["{{trigger.body.status}}"] }',
			{ body: { ...body.body, count: 3 } },
		)
		assert.deepStrictEqual(made, {
			title: "Fix the login",
			due: "2026-12-18",
			n: 3,
			tags: ["open"],
		})
		// a quote in a value cannot break the JSON it is put into
		assert.deepStrictEqual(run('{ "t": "{{trigger.body.t}}" }', { body: { t: 'say "hi"' } }), {
			t: 'say "hi"',
		})
	})

	it("does what each formatter says", () => {
		const one = (formatters: string) => run(`{{trigger.body.${formatters}}}`, body)
		assert.strictEqual(one("status | upper"), "OPEN")
		assert.strictEqual(run("{{trigger.body.status | upper | lower}}", body), "open")
		assert.strictEqual(one("title | trim"), "Fix the login")
		assert.strictEqual(one("long | truncate:5"), "abcd…")
		assert.strictEqual(one("long | truncate:20"), "abcdefghij")
		assert.strictEqual(one("created | shift:+2h"), "2026-12-15T11:30:00.000Z")
		assert.strictEqual(one("created | shift:-1w | date:day"), "2026-12-08")
		assert.strictEqual(one("created | shift:+1mo | date:day"), "2027-01-15")
		assert.strictEqual(one("created | shift:+15m | date:time"), "09:45")
		assert.strictEqual(one("created | date:iso"), "2026-12-15T09:30:00.000Z")
		assert.strictEqual(one("price | number:2"), "12.50")
		assert.strictEqual(one("payload | pick:user.name"), "Ada")
		assert.strictEqual(one("missing | default:none"), "none")
		assert.strictEqual(one("status | default:none"), "open")
		assert.strictEqual(one("status | map:open=Open,closed=Done"), "Open")
		assert.strictEqual(one("status | map:closed=Done"), "open")
	})

	it("stops with a sentence when a date or a number is not one, and shows no secret", () => {
		assert.throws(() => run("{{trigger.body.status | date:day}}", body), /is not a date/u)
		assert.throws(() => run("{{trigger.body.status | number:2}}", body), /is not a number/u)
		assert.strictEqual(run("{{trigger.body.api_key}}", { body: { api_key: "sk-1" } }), "‹secret›")
	})

	it("is checked when saved: unknown formatters and wrong arguments, in words", () => {
		assert.deepStrictEqual(formatProblems("{{trigger.body.a | upper | truncate:5}}"), [])
		assert.deepStrictEqual(formatProblems("plain text"), [])
		assert.deepStrictEqual(formatProblems("  "), [
			"There is nothing to format: write what it should make.",
		])
		assert.deepStrictEqual(
			formatProblems(
				"{{trigger.body.a | shout}} {{x | truncate:many}} {{y | shift:3}} {{z | map:a}} {{ | upper}}",
			),
			[
				'trigger.body.a: "shout" is not a formatter. They are upper, lower, trim, truncate, shift, date, number, pick, default, map.',
				"x: truncate takes a number: truncate:2.",
				"y: shift takes an amount of time: shift:+3d (m, h, d, w, mo).",
				"z: map takes pairs: map:open=Open,closed=Done.",
				"A {{ }} has no path in it.",
			],
		)
		assert.deepStrictEqual(formatProblems("{{a | upper:1}} {{b | date:long}}"), [
			"a: upper takes nothing after it.",
			"b: date takes day, time, iso: date:day.",
		])
	})

	it("has each formatter in the table do something", () => {
		const examples = {
			upper: "upper",
			lower: "lower",
			trim: "trim",
			truncate: "truncate:3",
			shift: "shift:+1d",
			date: "date:day",
			number: "number:1",
			pick: "pick:a",
			default: "default:x",
			map: "map:a=b",
		} satisfies Record<FormatterName, string>
		for (const { name } of FORMATTERS) {
			const used = examples[name]
			assert.isDefined(used, `an example for ${name}`)
			assert.deepStrictEqual(formatProblems(`{{trigger.body.x | ${used}}}`), [])
			// a date for the date formatters, a number for number, any text else
			const given = name === "number" ? "12" : "2026-12-15"
			assert.doesNotThrow(() => run(`{{trigger.body.x | ${used}}}`, { body: { x: given } }))
		}
	})

	it("goes to the agent service as a code step, and a version with one can be turned on", () => {
		const definition: Definition = {
			trigger: { kind: "manual" },
			start: "make",
			steps: {
				make: { kind: "transform", template: '{ "t": "{{trigger.body.title}}" }', next: null },
			},
			bot: "bot_1",
			budget: 100,
		}
		const made = graphOf(definition, () => undefined)
		assert.strictEqual("graph" in made ? made.graph.nodes["make"]?.["type"] : made, "code")
		assert.isTrue(STEPS_RUN.has("transform"))
		assert.deepStrictEqual(formatProblemsOf(definition), [])
	})
})
