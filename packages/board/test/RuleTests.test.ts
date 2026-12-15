import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import { makeBoard } from "../src/Board.ts"
import { memory } from "./sqlite.ts"
import { person } from "../src/Values.ts"
import { Definition } from "../src/Automations.ts"
import type { Definition as Def } from "../src/Automations.ts"
import { RULE_OP_LIST, RuleTest, serviceWhen, testProblem, testWords } from "../src/RuleTests.ts"

// KIR-334: an If rule is a real comparison ("the webhook's amount is more than 100"), not only a text
// that must read as true. A rule keeps its words in `when`; its `test` is what the service judges.

const over100: RuleTest = {
	all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }],
}

const flow = (rule: { when: string; test?: RuleTest }): Def => ({
	trigger: { kind: "webhook" },
	start: "check",
	steps: {
		check: { kind: "if", rules: [{ ...rule, next: "tell" }], otherwise: null },
		tell: { kind: "end", result: "big" },
	},
	bot: "bot_1",
	budget: 100,
})

describe("an If rule's comparison", () => {
	it("is judged by the agent service as the comparison, in its own words", () => {
		const made = graphOf(flow({ when: testWords(over100), test: over100 }), () => undefined)
		assert.deepStrictEqual("graph" in made ? made.graph.nodes["check"] : made, {
			type: "if",
			cases: [
				{
					when: { all: [{ value: "{{trigger.body.amount}}", op: "gt", to: 100 }] },
					then: "tell",
				},
			],
			else: null,
		})
	})

	it("maps each operator to the service's word, and keeps any-of as any", () => {
		const test: RuleTest = {
			any: [
				{ value: "a", op: "is", to: "x" },
				{ value: "a", op: "isNot", to: "y" },
				{ value: "a", op: "contains", to: "z" },
				{ value: "a", op: "isNotEmpty" },
			],
		}
		assert.deepStrictEqual(serviceWhen(test), {
			any: [
				{ value: "a", op: "equals", to: "x" },
				{ value: "a", op: "not_equals", to: "y" },
				{ value: "a", op: "contains", to: "z" },
				{ value: "a", op: "exists" },
			],
		})
		assert.strictEqual(testWords(test), "a is x or a is not y or a contains z or a is not empty")
		assert.strictEqual(RULE_OP_LIST.length, 8)
	})

	it("says in words what it asks, all of or any of", () => {
		assert.strictEqual(testWords(over100), "{{trigger.body.amount}} is more than 100")
		assert.strictEqual(
			testWords({
				all: [
					{ value: "{{trigger.body.amount}}", op: "gte", to: 100 },
					{ value: "{{trigger.body.region}}", op: "is", to: "eu" },
				],
			}),
			"{{trigger.body.amount}} is at least 100 and {{trigger.body.region}} is eu",
		)
	})

	it("is a problem when it names nothing to compare with, or compares a number with words", () => {
		assert.isNull(testProblem(over100))
		assert.isNull(testProblem({ all: [{ value: "{{trigger.body.name}}", op: "isNotEmpty" }] }))
		assert.isNull(
			testProblem({ all: [{ value: "{{a}}", op: "lt", to: "{{trigger.body.limit}}" }] }),
		)
		assert.match(
			testProblem({ all: [{ value: "{{a}}", op: "is" }] }) ?? "",
			/names nothing to compare it with/u,
		)
		assert.match(
			testProblem({ all: [{ value: "{{a}}", op: "gt", to: "many" }] }) ?? "",
			/"many", which is not a number/u,
		)
	})

	it("decodes a rule from before it, as text alone, and refuses an operator it does not know", () => {
		const decode = Schema.decodeUnknownSync(Definition)
		const old = decode(flow({ when: "{{nodes.a.output.down}}" }))
		const rules = old.steps["check"]?.kind === "if" ? old.steps["check"].rules : []
		assert.deepStrictEqual(rules, [{ when: "{{nodes.a.output.down}}", next: "tell" }])
		assert.throws(() =>
			Schema.decodeUnknownSync(RuleTest)({ all: [{ value: "a", op: "matches", to: "x" }] }),
		)
		assert.throws(() => Schema.decodeUnknownSync(RuleTest)({ all: [] }))
	})

	it("is checked as the draft is saved: the problem names the step, and a good one saves clean", () => {
		const made = makeBoard(memory())
		const ada = (at: number) => person("ada@example.com", at)
		made.people.join("ada@example.com", "Ada", ada(1))
		const bot = `agent_${"a".repeat(32)}`
		made.bots.connect(bot, "Claude", ada(2))
		made.automations.create({ id: "a1", title: "Big orders" }, ada(3), "a1")
		const bad = made.automations.saveDraft(
			"a1",
			0,
			{ ...flow({ when: "x", test: { all: [{ value: "{{a}}", op: "is" }] } }), bot },
			ada(4),
			"d1",
		)
		assert.deepStrictEqual(
			bad.problems.filter((problem) => problem.step === "check").map((problem) => problem.why),
			["A rule asks whether {{a}} is, and names nothing to compare it with."],
		)
		const good = made.automations.saveDraft(
			"a1",
			1,
			{ ...flow({ when: testWords(over100), test: over100 }), bot },
			ada(5),
			"d2",
		)
		assert.deepStrictEqual(
			good.problems.filter((problem) => problem.step === "check"),
			[],
		)
	})
})
