import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import { covers, TOOL_CREDENTIAL_AT, TOOL_VAULT_AT, toolServerAt } from "../src/AutomationTools.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { FoundTool } from "../src/Connections.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A tool step calls one tool of a connection's server, signed by a credential the host holds for
// that server: the graph names neither, and which credential is found when it is sent.

const ADA = "ada@example.com"
const BOT = `agent_${"c".repeat(32)}`
const OTHER = `agent_${"d".repeat(32)}`
const SERVER = "https://tools.example.com/mcp"
const SEARCH: FoundTool = { name: "search", description: "Finds pages.", readOnly: true }
const SEND: FoundTool = { name: "send", description: "Sends a message.", readOnly: false }

const calling = (connection: string | null, tool: string | null, input = {}): Definition => ({
	trigger: { kind: "manual" },
	start: "call",
	steps: { call: { kind: "tool", connection, tool, input, next: null } },
	bot: BOT,
	budget: 0,
})

/** A board with a working connection of BOT's, confirmed with both tools. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.bots.connect(BOT, "Claude", person(ADA, 2))
	board.bots.connect(OTHER, "Other", person(ADA, 2))
	board.connections.start({ id: "c1", owner: BOT, server: SERVER }, person(ADA, 10), "k-start")
	board.connections.checked("c1", { attempt: 1, ok: true, tools: [SEARCH, SEND] }, 11)
	const was = board.connections.get("c1")?.foundDigest ?? ""
	board.connections.confirm("c1", was, ["search", "send"], person(ADA, 12), "k-confirm")
	board.automations.create({ id: "a1", title: "Tools" }, person(ADA, 13), "a1")
	return board
}

const problemsOf = (
	definition: Definition,
	before: (board: ReturnType<typeof setUp>) => void = () => {},
) => {
	const board = setUp()
	before(board)
	return board.automations
		.saveDraft("a1", 0, definition, person(ADA, 14), "d1")
		.problems.map((each) => each.why)
}

describe("the address a credential is for", () => {
	it("is compared as an address: scheme, host and port first, then the path on a boundary", () => {
		assert.isTrue(covers("https://api.example.com", "https://api.example.com/mcp", "prefix"))
		assert.isTrue(covers("https://api.example.com/", "https://api.example.com", "prefix"))
		assert.isTrue(covers("https://api.example.com/v1", "https://api.example.com/v1/mcp", "prefix"))
		assert.isTrue(covers("https://API.example.com:443/mcp", "https://api.example.com/mcp", "exact"))
		// a host that merely begins with it is another host: the key would go to the wrong server
		assert.isFalse(covers("https://api.example.com", "https://api.example.com.other.net", "prefix"))
		assert.isFalse(
			covers("https://api.example.com", "https://api.example.com.other.net/mcp", "prefix"),
		)
		assert.isFalse(covers("https://api.example.com", "https://api.example.com@evil.net", "prefix"))
		// a path begins only on a "/" boundary
		assert.isFalse(
			covers("https://api.example.com/v1", "https://api.example.com/v10/mcp", "prefix"),
		)
		// another scheme or port is another server
		assert.isFalse(covers("https://api.example.com", "http://api.example.com", "prefix"))
		assert.isFalse(covers("https://api.example.com", "https://api.example.com:8443", "prefix"))
		// exact is the same address, not a prefix of it
		assert.isFalse(covers("https://api.example.com/mcp", "https://api.example.com/mcp/x", "exact"))
		assert.isFalse(covers("not an address", "https://api.example.com", "prefix"))
	})
})

const say = (
	connection: string | null,
	tool: string | null,
	before?: (board: ReturnType<typeof setUp>) => void,
) => problemsOf(calling(connection, tool), before).join("|")

describe("a tool step", () => {
	it("can be turned on when its connection is the bot's own and working, and its tool confirmed", () => {
		assert.deepStrictEqual(problemsOf(calling("c1", "search", { query: "{{trigger.body.q}}" })), [])
	})

	it("says exactly what is missing", () => {
		assert.include(say(null, "search"), "Name its connection and its tool")
		assert.include(say("c1", null), "Name its connection and its tool")
		assert.include(say("nope", "search"), "no connection nope")
		assert.include(say("c1", "delete"), "delete is not a tool a person confirmed")
		assert.include(
			say("c1", "search", (board) => board.connections.broke("c1", "The sign-in lapsed.", 20)),
			"broken: The sign-in lapsed.",
		)
	})

	it("is another bot's connection or a connection not yet checked: a problem", () => {
		// a connection owned by neither the workspace nor the automation's bot is a problem
		assert.include(
			problemsOf(calling("c2", "search"), (board) =>
				board.connections.start({ id: "c2", owner: OTHER, server: SERVER }, person(ADA, 15), "k2"),
			).join("|"),
			"not this workspace's, and not the bot's",
		)
		assert.include(
			problemsOf(calling("c3", "search"), (board) =>
				board.connections.start(
					{ id: "c3", owner: BOT, server: "https://x.example.com" },
					person(ADA, 16),
					"k3",
				),
			).join("|"),
			"not been checked",
		)
	})

	it("goes to the agent service with placeholders for its server and credential, never an id of Kira's", () => {
		const translated = graphOf(calling("c1", "search", { q: "x" }), () => false)
		const node = "graph" in translated ? translated.graph.nodes["call"] : undefined
		assert.deepStrictEqual(node?.["target"], {
			type: "mcp",
			url: toolServerAt("c1"),
			name: "search",
		})
		assert.strictEqual(node?.["vault_id"], TOOL_VAULT_AT)
		assert.strictEqual(node?.["credential_id"], TOOL_CREDENTIAL_AT)
		assert.deepStrictEqual(node?.["arguments"], { q: "x" })
		// no repeat of a call on a failure: nothing here says it may be
		assert.isUndefined(node?.["retry"])
		assert.isUndefined(node?.["idempotent"])
	})

	it("sends nothing in a try: it says what it would call", () => {
		const translated = graphOf(
			calling("c1", "send", { text: "hi" }),
			() => false,
			{},
			{ dry: true },
		)
		const node = "graph" in translated ? translated.graph.nodes["call"] : undefined
		assert.strictEqual(node?.["type"], "code")
		assert.include(String(node?.["script"]), "would_do")
		assert.notInclude(String(node?.["script"]), TOOL_VAULT_AT)
	})

	it("asks a person first when its policy says so, showing its exact input", () => {
		const translated = graphOf(calling("c1", "send", { text: "hi" }), () => false, {
			call: "ask",
		})
		const nodes = "graph" in translated ? translated.graph.nodes : {}
		const ask = nodes["call__ask"]
		assert.strictEqual(ask?.["type"], "approve")
		assert.include(String(ask?.["message"]), '"text": "hi"')
	})

	it("starts no looser than its tool's own policy, whatever was picked at turn on", () => {
		const board = setUp()
		const definition = calling("c1", "send", { text: "hi" })
		const saved = board.automations.saveDraft("a1", 0, definition, person(ADA, 14), "d1")
		assert.deepStrictEqual(saved.problems, [])
		// the tool's own policy, as a person set it, is "each": an "always" pick is not looser
		board.automations.turnOn("a1", 1, saved.digest, { call: "always" }, person(ADA, 15), "on")
		assert.strictEqual(board.automations.policies("a1")["call"], "each")
		// a tool set to be asked about is asked about, whatever was picked
		board.connections.setPolicy("c1", "send", "each", "ask", person(ADA, 16), "k-ask")
		const sent = board.automations.work().send.at(0)
		const nodes =
			sent !== undefined && "graph" in sent.translated ? sent.translated.graph.nodes : {}
		assert.strictEqual(nodes["call__ask"]?.["type"], "approve")
	})

	it("marks a run outside when its connection may bring words from outside, as a web request does", () => {
		const board = setUp()
		const definition = calling("c1", "search", { q: "x" })
		const saved = board.automations.saveDraft("a1", 0, definition, person(ADA, 14), "d1")
		assert.deepStrictEqual(saved.problems, [])
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 15), "on")
		// a run by hand carries no outside words of its own; reading the connection's may
		const run = board.automations.runNow("a1", person(ADA, 16), "k1")
		assert(run.outcome === "admitted")
		assert.strictEqual(board.automations.run(run.run)?.outside, true)
	})

	it("leaves a run clean when a person said the connection brings none", () => {
		const board = setUp()
		board.connections.bringsOutside("c1", true, false, person(ADA, 13), "k-clean")
		const saved = board.automations.saveDraft(
			"a1",
			0,
			calling("c1", "search", { q: "x" }),
			person(ADA, 14),
			"d1",
		)
		assert.deepStrictEqual(saved.problems, [])
		board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 15), "on")
		const run = board.automations.runNow("a1", person(ADA, 16), "k1")
		assert(run.outcome === "admitted")
		assert.strictEqual(board.automations.run(run.run)?.outside, false)
	})
})
