import { assert, describe, it } from "vitest"
import type { Definition, Step } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// KIR-337. SEEN on live: a draft saved with nothing wrong, turned on, and then turned itself off:
// "The agent service cannot run it". Each thing it can't be sent with is said as the draft is
// saved, of the step it is about, and what is saved with nothing wrong can be sent.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const ada = (at: number) => person(ADA, at)
type Steps = Definition["steps"]

const web: Step = { kind: "web", method: "GET", url: "https://a.example.com/x", next: null }
const bot = { kind: "agent", prompt: "Hi", next: null } as const satisfies Step
const loop = (items = "{{trigger.body.list}}", max = 5, next: string | null = null): Step => ({
	kind: "loop",
	items,
	max,
	each: "b",
	next,
})
const decide = (paths: Readonly<Record<string, null>>, question = "Is it?"): Step => ({
	kind: "decide",
	question,
	paths,
})
const asks = (to: string | number): Step => ({
	kind: "if",
	rules: [
		{
			when: "x",
			next: null,
			test: { all: [{ value: "{{trigger.body.n}}", op: "gt", to }] },
		},
	],
	otherwise: "b",
})

/** A draft of these steps, as it is saved; `sendable` turns it on and asks what is sent. */
const drafted = (steps: Steps) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", ada(1))
	made.bots.connect(BOT, "Claude", ada(2))
	made.automations.create({ id: "a1", title: "One" }, ada(3), "a1")
	made.automations.create({ id: "a2", title: "Other" }, ada(4), "a2")
	const saved = made.automations.saveDraft(
		"a1",
		0,
		{ trigger: { kind: "manual" }, start: "a", steps, bot: BOT, budget: 10 },
		ada(5),
		"d1",
	)
	const turnOn = (policies = {}) =>
		made.automations.turnOn("a1", 1, saved.digest, policies, ada(6), "on")
	return { made, saved, turnOn }
}

type Cannot = readonly [steps: Steps, step: string | null, why: RegExp]

/** Every kind of flow that can't be sent, with the step it is said of and words from what is said. */
const cannot = {
	"code that calls tools": [
		{
			a: {
				kind: "code",
				script: "return 1",
				tools: [{ connection: "c1", tool: "search" }],
				next: null,
			},
		},
		"a",
		/tools/u,
	],
	"a tool step with no app": [
		{ a: { kind: "tool", connection: null, tool: null, input: {}, next: null } },
		"a",
		/connection/u,
	],
	"a loop of a step that isn't there": [{ a: loop() }, "a", /no such step|isn't a step/u],
	"a loop of waits": [
		{ a: loop(), b: { kind: "wait", seconds: 5, next: null } },
		"a",
		/loop runs/u,
	],
	"a loop of a decision": [{ a: loop(), b: decide({ yes: null, no: null }) }, "a", /loop runs/u],
	"a loop of a yes": [
		{ a: loop(), b: { kind: "approve", message: "Go?", yes: null, no: null } },
		"a",
		/loop runs/u,
	],
	"a loop of another automation": [
		{ a: loop(), b: { kind: "sub", automation: "a2", next: null } },
		"a",
		/loop runs/u,
	],
	"a loop of bots over more than ten": [{ a: loop(undefined, 11), b: bot }, "a", /at most 10/u],
	"a loop of bots over words": [{ a: loop("a, b"), b: bot }, "a", /one value/u],
	"a loop of requests over words": [
		{ a: loop("Of {{trigger.body.list}}"), b: web },
		"a",
		/one value/u,
	],
	"a loop's answer read in the loop": [
		{ a: loop(), b: { ...bot, prompt: "{{nodes.a.output}}" } },
		"b",
		/has not run before it/u,
	],
	"a decision's question reading a step that has not run": [
		{
			a: { kind: "decide", question: "Is {{nodes.b.output}} fine?", paths: { yes: "b", no: null } },
			b: bot,
		},
		"a",
		/has not run before it/u,
	],
	"an automation never turned on": [
		{ a: { ...bot, next: "b" }, b: { kind: "sub", automation: "a2", next: null } },
		"b",
		/not been turned on yet/u,
	],
	"a decision with one answer": [{ a: decide({ yes: null }) }, "a", /two answers/u],
	"a decision with an answer of no words": [
		{ a: decide({ yes: null, "": null }) },
		"a",
		/no words/u,
	],
	"a decision that asks nothing": [
		{ a: decide({ yes: null, no: null }, "") },
		"a",
		/asks nothing/u,
	],
	"a decision with too many answers": [
		{ a: decide(Object.fromEntries(Array.from({ length: 33 }, (_, at) => [`a${at}`, null]))) },
		"a",
		/at most 32/u,
	],
	"a step nothing leads to": [{ a: bot, b: web }, "b", /Nothing leads/u],
	"a path that goes back": [
		{ a: { ...bot, next: "b" }, b: { ...web, next: "a" } },
		"a",
		/back to it/u,
	],
	"a step read that isn't there": [
		{ a: { ...bot, prompt: "{{nodes.gone.output}}" } },
		"a",
		/no step/u,
	],
	"a step read before it ran on every path": [
		{ a: asks(1), b: { ...bot, next: null, prompt: "{{nodes.c.output}}" }, c: web },
		"b",
		/has not run before it/u,
	],
	"a value that is nothing a run has": [
		{ a: { ...bot, prompt: "Hello {{name}}" } },
		"a",
		/nothing a run has/u,
	],
	"a value left open": [
		{ a: { ...bot, prompt: "Hello {{trigger.body" } },
		"a",
		/nothing a run has/u,
	],
	"more than a thing that is no number": [
		{ a: asks("{{trigger.body.m}}"), b: bot },
		"a",
		/number/u,
	],
	"a signing header": [
		{ a: { ...web, headers: { Authorization: "{{trigger.body.token}}" } } },
		"a",
		/header authorization/u,
	],
	"one header twice": [{ a: { ...web, headers: { "X-A": "1", "x-a": "2" } } }, "a", /twice/u],
	"a GET with a body": [{ a: { ...web, body: "x" } }, "a", /no body/u],
	"words that are too long": [
		{ a: { ...bot, prompt: "x".repeat(4097) } },
		"a",
		/longer than 4096/u,
	],
	"code that is too long": [
		{ a: { kind: "code", script: "x".repeat(16_385), tools: [], next: null } },
		"a",
		/longer than 16384/u,
	],
	"too many steps": [
		Object.fromEntries(
			Array.from({ length: 33 }, (_, at) => [
				at === 0 ? "a" : `s${at}`,
				{ ...bot, next: at === 32 ? null : `s${at + 1}` },
			]),
		),
		null,
		/at most 32/u,
	],
	"a step named where Kira puts a loop's": [
		{ a: loop(undefined, 5, "a__more"), b: bot, a__more: web },
		"a",
		/Rename/u,
	],
	"a name with no room beside it": [
		{
			a: { ...bot, next: "n".repeat(38) },
			["n".repeat(38)]: { ...web, url: "https://a.example.com/{{trigger.body.x}}" },
		},
		"n".repeat(38),
		/too long/u,
	],
} satisfies Readonly<Record<string, Cannot>>

describe("what would stop an automation being sent", () => {
	it.each(Object.entries<Cannot>(cannot))(
		"says %s as the draft is saved",
		(_, [steps, step, why]) => {
			const { saved, turnOn } = drafted(steps)
			assert.isTrue(
				saved.problems.some((each) => each.step === step && why.test(each.why)),
				JSON.stringify(saved.problems),
			)
			assert.throws(() => turnOn(), /Fix its problems/u)
		},
	)

	it.each<readonly [string, Steps]>([
		["a loop of bots", { a: loop(undefined, 10), b: { ...bot, prompt: "Do {{trigger.item}}" } }],
		["a loop of requests", { a: loop(undefined, 50), b: web }],
		["a decision as the page writes one", { a: decide({ Yes: null, No: null }) }],
		["a comparison with a number", { a: asks("5"), b: bot }],
	])("says nothing of %s, and sends it", (_, steps) => {
		const { made, saved, turnOn } = drafted(steps)
		assert.deepStrictEqual(saved.problems, [])
		turnOn()
		assert.deepStrictEqual(
			made.automations.work().send.map(({ translated }) => "graph" in translated),
			[true],
		)
	})

	it("sends a flow with a step turned off in the middle", () => {
		const { made, saved, turnOn } = drafted({ a: { ...web, next: "b" }, b: bot })
		assert.deepStrictEqual(saved.problems, [])
		turnOn({ a: "off" })
		const [sent] = made.automations.work().send
		assert.deepStrictEqual(
			sent !== undefined && "graph" in sent.translated
				? Object.keys(sent.translated.graph.nodes)
				: sent,
			["a__off"],
		)
	})

	it("refuses policies that make more steps than can be sent, saying so", () => {
		// each yes is a step or two of its own
		const steps: Steps = Object.fromEntries(
			Array.from({ length: 16 }, (_, at) => [
				at === 0 ? "a" : `s${at}`,
				{ ...web, next: at === 15 ? null : `s${at + 1}` },
			]),
		)
		const { made, saved, turnOn } = drafted(steps)
		assert.deepStrictEqual(saved.problems, [])
		const each = Object.fromEntries(Object.keys(steps).map((name) => [name, "ask"]))
		assert.throws(() => turnOn(each), /comes to 48 steps/u)
		assert.strictEqual(made.automations.get("a1")?.on, false)
	})

	it("says by the step that its bot is to be picked, or can't reach Kira's own actions", () => {
		const { made } = drafted({ a: decide({ yes: null, no: null }) })
		made.automations.create({ id: "b1", title: "B" }, ada(9), "b1")
		const saved = (steps: Steps, as: string) => {
			const was = made.automations.get("b1")?.latest ?? 0
			return made.automations.saveDraft(
				"b1",
				was,
				{ trigger: { kind: "manual" }, start: "a", steps, bot: as, budget: 10 },
				ada(10),
				`d:${as}`,
			).problems
		}
		const none = saved({ a: decide({ yes: null, no: null }) }, "")
		assert.isTrue(none.some(({ step, why }) => step === "a" && /pick one/u.test(why)))
		// a bot that only connects from outside has no address there: SEEN, refused as it was sent
		const act: Step = { kind: "act", command: "IssueFile", input: { title: "x" }, next: null }
		const beside = saved({ a: { ...bot, next: "b" }, b: act }, BOT)
		assert.isTrue(beside.some(({ step, why }) => step === "b" && /lives in Kira/u.test(why)))
	})
})
