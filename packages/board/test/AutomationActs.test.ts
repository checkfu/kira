import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { Retries } from "../src/Automations.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"
import { graphOf } from "../src/AutomationGraph.ts"
import { stepBotsOf } from "../src/AutomationStepBots.ts"
import { ACT_ADDRESS_AT, ACT_SECRET_AT, ACT_SECRET_HEADER } from "../src/AutomationActWire.ts"
import { ACTS_ALLOWED, ACTS_EXCLUDED, actOf, actProblem } from "../src/AutomationActs.ts"

type Json = typeof Schema.Json.Type

const issuing: Definition = {
	trigger: { kind: "webhook" },
	start: "file",
	steps: {
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "Re: {{trigger.body.title}}", status: "todo" },
			next: null,
			failed: null,
		},
	},
	bot: `agent_${"c".repeat(32)}`,
	budget: 100,
}

/** A loop that files an issue for each item of what the trigger sent. */
const looping: Definition = {
	trigger: { kind: "webhook" },
	start: "each",
	steps: {
		each: { kind: "loop", items: "{{trigger.body.items}}", max: 10, each: "file", next: null },
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "{{trigger.item.title}}" },
			next: null,
		},
	},
	bot: `agent_${"c".repeat(32)}`,
	budget: 100,
}

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`

/** A draft whose only step is an act step. */
const drafted = (act: { readonly command: string; readonly input: Json }): Definition => ({
	trigger: { kind: "manual" },
	start: "do",
	steps: { do: { kind: "act", command: act.command, input: act.input, next: null } },
	bot: BOT,
	budget: 100,
})

/** The problems of a draft made of one act step, saved on a fresh board. */
const saved = (act: { readonly command: string; readonly input: Json }) => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.bots.connect(BOT, "Claude", person(ADA, 2))
	made.automations.create({ id: "a1", title: "Acts" }, person(ADA, 3), "a1")
	return made.automations.saveDraft("a1", 0, drafted(act), person(ADA, 4), "d1")
}

// A step of kind act takes one of the door's commands: which, and whether its input fits, is
// decided at save. A template in an input stands for whatever it says at run time.

describe("the commands an act step may take", () => {
	it("are the door's commands but those that make no sense in a run", () => {
		for (const command of [
			"Undo",
			"UndoSession",
			"AutomationCreate",
			"AutomationSaveDraft",
			"WatchAdd",
			"TaskAdd",
		]) {
			assert.isTrue(ACTS_EXCLUDED.has(command), command)
			assert.isUndefined(actOf(command), command)
		}
		assert.isTrue(ACTS_ALLOWED.includes("IssueFile"))
		assert.isTrue(ACTS_ALLOWED.includes("MessagePost"))
		assert.isFalse((ACTS_ALLOWED as ReadonlyArray<string>).includes("Undo"))
	})
})

describe("an act step's input, checked at save", () => {
	it("is refused for a command that is not allowed or not there, with why", () => {
		assert.match(actProblem("Undo", {}) ?? "", /not something an automation can do/u)
		assert.match(actProblem("Nope", {}) ?? "", /not a command Kira has/u)
		assert.match(actProblem("IssueFile", "title") ?? "", /object of named fields/u)
	})

	it("is refused for a field the command does not take, a missing one, and a value that does not read", () => {
		assert.match(actProblem("IssueFile", { title: "x", colour: "red" }) ?? "", /takes no "colour"/u)
		assert.match(actProblem("IssueFile", {}) ?? "", /needs title/u)
		assert.match(actProblem("IssueFile", { title: 3 }) ?? "", /^IssueFile: title /u)
	})

	it("passes what fits, and a template in place of any value", () => {
		assert.isNull(actProblem("IssueFile", { title: "Ship it" }))
		assert.isNull(
			actProblem("IssueFile", { title: "{{trigger.body.title}}", priority: "{{trigger.body.p}}" }),
		)
		assert.isNull(
			actProblem("IssueFile", {
				title: "From {{trigger.body.who}}",
				labels: ["{{trigger.body.l}}"],
			}),
		)
		// a field still has to be one the command takes, with or without a template in it
		assert.match(
			actProblem("IssueFile", { title: "x", nope: "{{trigger.body.y}}" }) ?? "",
			/takes no "nope"/u,
		)
	})
})

describe("saving a draft with an act step", () => {
	it("keeps it and says why an unknown command or a bad input cannot be turned on", () => {
		assert.isTrue(
			saved({ command: "Undo", input: {} }).problems.some((each) =>
				/not something an automation can do/u.test(each.why),
			),
		)
		assert.isTrue(
			saved({ command: "IssueFile", input: { title: 3 } }).problems.some((each) =>
				each.why.startsWith("IssueFile: title"),
			),
		)
		assert.isTrue(
			saved({ command: "IssueFile", input: { title: "{{trigger.body.t}}" } }).problems.every(
				(each) => !each.why.startsWith("IssueFile"),
			),
		)
	})
})

describe("an act step as the agent service runs it", () => {
	it("is a request to Kira's door: the run and step in headers, the proof in one, nothing of the command in the body", () => {
		const translated = graphOf(issuing, () => undefined)
		assert.isTrue("graph" in translated)
		const node = "graph" in translated ? translated.graph.nodes["file"] : undefined
		assert.strictEqual(node?.["type"], "http")
		assert.strictEqual(node?.["method"], "POST")
		// placeholders the runner fills when it sends: the address, the proof, the boundary
		assert.strictEqual(node?.["url"], ACT_ADDRESS_AT)
		const headers = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.String))(
			node?.["headers"],
		)
		assert.strictEqual(headers[ACT_SECRET_HEADER], ACT_SECRET_AT)
		assert.strictEqual(headers["Idempotency-Key"], "kira-{{trigger.body.run}}-file")
		assert.strictEqual(headers["X-Kira-Act-Run"], "{{trigger.body.run}}")
		const body = String(node?.["body"])
		assert.notInclude(body, "IssueFile")
		assert.notInclude(body, "todo")
		assert.include(body, "Re: {{trigger.body.title}}")
	})

	it("says what it would do in a dry run, and the request to the door is not in it", () => {
		const translated = graphOf(issuing, () => undefined, {}, { dry: true })
		const node = "graph" in translated ? translated.graph.nodes["file"] : undefined
		assert.strictEqual(node?.["type"], "code")
		const script = String(node?.["script"])
		assert.include(script, "would_do")
		assert.include(script, "IssueFile")
		assert.notInclude(script, ACT_ADDRESS_AT)
		assert.notInclude(script, ACT_SECRET_AT)
	})

	it("can be turned on once it reads as the command's own, and is refused for the commands a run may not use", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.bots.connect(BOT, "Claude", person(ADA, 2))
		made.automations.create({ id: "a1", title: "Acts" }, person(ADA, 3), "a1")
		const good = made.automations.saveDraft("a1", 0, issuing, person(ADA, 4), "d1")
		assert.deepStrictEqual(good.problems, [])
		for (const command of ["AutomationTurnOff", "AutomationArchive"]) {
			assert.isTrue(ACTS_EXCLUDED.has(command), command)
			assert.isUndefined(actOf(command), command)
		}
	})
})

describe("an act step in a loop", () => {
	it("is keyed by run, step and item, and is the loop's own request for each item", () => {
		const translated = graphOf(looping, () => undefined)
		const graph = "graph" in translated ? translated.graph : undefined
		// the body is not a node of its own
		assert.deepStrictEqual(Object.keys(graph?.nodes ?? {}), ["each"])
		const node = graph?.nodes["each"]
		assert.strictEqual(node?.["type"], "each")
		assert.strictEqual(node?.["max_items"], 10)
		const request = Schema.decodeUnknownSync(
			Schema.Struct({
				type: Schema.Literal("http"),
				url: Schema.String,
				headers: Schema.Record(Schema.String, Schema.String),
				body: Schema.String,
			}),
		)(node?.["do"])
		assert.strictEqual(request.url, ACT_ADDRESS_AT)
		assert.strictEqual(
			request.headers["Idempotency-Key"],
			"kira-{{trigger.body.run}}-file-{{trigger.index}}",
		)
		assert.strictEqual(request.headers["X-Kira-Act-Step"], "file")
		assert.include(request.body, "{{trigger.item.title}}")
		assert.notInclude(request.body, "IssueFile")
	})

	it("says what it would do for each item in a dry run, with no request to the door", () => {
		const translated = graphOf(looping, () => undefined, {}, { dry: true })
		const node = "graph" in translated ? translated.graph.nodes["each"] : undefined
		assert.strictEqual(node?.["type"], "each")
		const body = Schema.decodeUnknownSync(
			Schema.Struct({ type: Schema.Literal("code"), script: Schema.String }),
		)(node?.["do"])
		assert.include(body.script, "would_do")
		assert.notInclude(body.script, ACT_ADDRESS_AT)
		assert.notInclude(body.script, ACT_SECRET_AT)
	})

	it("is turned on as any loop is, once it reads as the command's own", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.bots.connect(BOT, "Claude", person(ADA, 2))
		made.automations.create({ id: "a1", title: "Loops" }, person(ADA, 3), "a1")
		assert.deepStrictEqual(
			made.automations.saveDraft("a1", 0, looping, person(ADA, 4), "d1").problems,
			[],
		)
	})
})

const retried: Definition = {
	...issuing,
	steps: {
		file: {
			kind: "act",
			command: "IssueFile",
			input: { title: "Re: {{trigger.body.title}}" },
			retries: { times: 2, backoffSeconds: 5 },
			next: "post",
			failed: null,
		},
		post: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/x",
			retries: { times: 1, backoffSeconds: 10 },
			next: null,
		},
	},
}

describe("a request that is tried again", () => {
	it("goes to the agent service with its attempts and its pause only when it is a GET", () => {
		const get: Definition = {
			...retried,
			steps: {
				file: {
					kind: "web",
					method: "GET",
					url: "https://hooks.example.com/x",
					retries: { times: 2, backoffSeconds: 5 },
					next: null,
				},
			},
			start: "file",
		}
		const translated = graphOf(get, () => undefined)
		const nodes = "graph" in translated ? translated.graph.nodes : {}
		// attempts in all: the first and the retries
		assert.deepStrictEqual(nodes["file"]?.["retry"], { max_attempts: 3, backoff_seconds: 5 })
		// the host refuses a graph that retries anything but a GET: none is sent for any other
		const other = graphOf(retried, () => undefined)
		const sent = "graph" in other ? other.graph.nodes : {}
		assert.isUndefined(sent["file"]?.["retry"])
		assert.isUndefined(sent["post"]?.["retry"])
	})

	it("is a problem on an action or a request that is not a GET, said at save", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.bots.connect(BOT, "Claude", person(ADA, 2))
		made.automations.create({ id: "a1", title: "Tries" }, person(ADA, 3), "a1")
		const problems = made.automations.saveDraft("a1", 0, retried, person(ADA, 4), "d1").problems
		assert.deepStrictEqual(
			problems.filter((each) => /tried again/u.test(each.why)).map((each) => each.step),
			["file", "post"],
		)
	})

	it("is refused for more than the agent service takes, and kept for what it takes", () => {
		assert.isTrue(Schema.is(Retries)({ times: 2, backoffSeconds: 30 }))
		assert.isFalse(Schema.is(Retries)({ times: 3, backoffSeconds: 5 }))
		assert.isFalse(Schema.is(Retries)({ times: 0, backoffSeconds: 5 }))
		assert.isFalse(Schema.is(Retries)({ times: 1, backoffSeconds: 31 }))
	})
})

describe("an agent step done by another bot", () => {
	const two: Definition = {
		...issuing,
		start: "first",
		steps: {
			first: { kind: "agent", prompt: "Triage.", next: "second" },
			second: { kind: "agent", prompt: "Code it.", bot: `agent_${"e".repeat(32)}`, next: null },
		},
	}

	it("names its bot's agent and vault by placeholders in its node alone", () => {
		const translated = graphOf(two, () => undefined)
		const nodes = "graph" in translated ? translated.graph.nodes : {}
		assert.isUndefined(nodes["first"]?.["agent"])
		assert.deepStrictEqual(nodes["second"]?.["vault_ids"], [
			`kira-step-bot:agent_${"e".repeat(32)}`,
		])
		assert.deepStrictEqual(stepBotsOf(two), [`agent_${"e".repeat(32)}`])
		// naming the automation's own bot is no different from naming none
		assert.deepStrictEqual(
			stepBotsOf({
				...two,
				steps: { ...two.steps, second: { kind: "agent", prompt: "x", bot: BOT, next: null } },
			}),
			[],
		)
	})

	it("is a problem at save when the bot is not here, or is another person's", () => {
		const made = makeBoard(memory())
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.bots.connect(BOT, "Claude", person(ADA, 2))
		made.automations.create({ id: "a1", title: "Two" }, person(ADA, 3), "a1")
		const problems = made.automations.saveDraft("a1", 0, two, person(ADA, 4), "d1").problems
		assert.deepStrictEqual(
			problems.map((each) => each.step),
			["second"],
		)
		assert.match(problems[0]?.why ?? "", /^Done by: /u)
	})
})
