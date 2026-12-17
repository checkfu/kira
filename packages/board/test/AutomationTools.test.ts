import type { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { graphOf } from "../src/AutomationGraph.ts"
import { covers, TOOL_CREDENTIAL_AT, TOOL_VAULT_AT, toolServerAt } from "../src/AutomationTools.ts"
import { startingPolicies } from "../src/AutomationDefinition.ts"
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

	// SEEN: with no bot named, every tool step said to connect the app for the workspace first, so a
	// tool-only automation could never be turned on, though the connection it picked was the workspace's
	it("can be turned on with no bot at all when its connection is the workspace's", () => {
		const noBot = { ...calling("w1", "search"), bot: "" }
		const workspace = (board: ReturnType<typeof setUp>) => {
			board.connections.start(
				{ id: "w1", owner: "workspace", server: SERVER },
				person(ADA, 15),
				"k-w1",
			)
			board.connections.checked("w1", { attempt: 1, ok: true, tools: [SEARCH, SEND] }, 16)
			const was = board.connections.get("w1")?.foundDigest ?? ""
			board.connections.confirm("w1", was, ["search", "send"], person(ADA, 17), "k-w1c")
		}
		assert.deepStrictEqual(problemsOf(noBot, workspace), [])
		// a connection that is a bot's own is not the workspace's: with no bot, it is said so
		assert.include(
			problemsOf({ ...calling("c1", "search"), bot: "" }).join("|"),
			"not this workspace's",
		)
	})

	it("says exactly what is missing", () => {
		assert.include(say(null, "search"), "Name its connection and its action")
		assert.include(say("c1", null), "Name its connection and its action")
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

	it("goes to the agent service with placeholders for its server and credential, never an id of kira's", () => {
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
describe("an API action", () => {
	/**
	 * A working connection made from a catalogue entry: kind "api", no confirmed tools of its own.
	 * Given the board the draft saves on, as `problemsOf` runs it.
	 */
	const apiSetUp = (board: ReturnType<typeof setUp>) => {
		board.connections.start(
			{ id: "api1", owner: BOT, server: "https://api.example.com", kind: "api", catalogId: "mail" },
			person(ADA, 30),
			"k-api",
		)
		board.connections.checked("api1", { attempt: 1, ok: true, tools: [] }, 31)
		const was = board.connections.get("api1")?.foundDigest ?? ""
		board.connections.confirm("api1", was, [], person(ADA, 32), "k-api-confirm")
	}

	/** The snapshot of one operation, as the target's takes it. */
	const SEARCH = {
		name: "search_messages",
		description: "Search messages.",
		method: "get",
		path: "/messages",
		parameters: [{ name: "query", in: "query", required: true, style: "form", explode: true }],
		input_schema: {
			type: "object",
			properties: { query: { type: "string" } },
			required: ["query"],
		},
		effect: "read",
	}

	const apiCalling = (
		connection: string | null,
		operation: Schema.Json,
		input = { query: "x" },
	): Definition => ({
		trigger: { kind: "manual" },
		start: "call",
		steps: {
			call: {
				kind: "tool",
				connection,
				action: { _tag: "Api", operation },
				tool: null,
				input,
				next: null,
			},
		},
		bot: BOT,
		budget: 0,
	})

	it("runs on a connection made from its catalogue entry, though it confirms no tools", () => {
		assert.deepStrictEqual(problemsOf(apiCalling("api1", SEARCH), apiSetUp), [])
	})

	it("is not one an MCP server's connection takes, whatever tools it confirms", () => {
		assert.include(problemsOf(apiCalling("c1", SEARCH)).join("|"), "catalogue entry")
	})

	it("is refused when its snapshot is not the operation the target takes one", () => {
		const said = { ...SEARCH, method: "GET" }
		assert.include(
			problemsOf(apiCalling("api1", said), apiSetUp).join("|"),
			"pick the action again",
		)
		const pathed = { ...SEARCH, path: "/messages?all=1" }
		assert.include(
			problemsOf(apiCalling("api1", pathed), apiSetUp).join("|"),
			"pick the action again",
		)
	})

	it("goes to the agent service as the operation itself, and says it may be repeated when it only reads", () => {
		const translated = graphOf(apiCalling("api1", SEARCH), () => false)
		const node = "graph" in translated ? translated.graph.nodes["call"] : undefined
		assert.deepStrictEqual(node?.["target"], {
			type: "openapi",
			url: toolServerAt("api1"),
			operation: SEARCH,
		})
		// a read of an app may be tried again: said on the node, and the target above holds no
		// such word (it is all the target says)
		assert.strictEqual(node?.["idempotent"], true)
	})

	it("starts at the stricter of what its method says and what its snapshot says", () => {
		// a read starts as one: it may go ahead
		assert.deepStrictEqual(startingPolicies(apiCalling("api1", SEARCH)), { call: "always" })
		// a DELETE whose snapshot says read is destructive still: a yes every time
		const said = { ...SEARCH, method: "delete", effect: "read" }
		assert.deepStrictEqual(startingPolicies(apiCalling("api1", said)), { call: "ask" })
		const translated = graphOf(apiCalling("api1", said), () => false)
		const node = "graph" in translated ? translated.graph.nodes["call"] : undefined
		assert.isUndefined(node?.["idempotent"])
	})
})

describe("the apps one automation calls", () => {
	it("are at most sixteen, and it says so when a draft calls more", () => {
		const steps = Object.fromEntries(
			Array.from({ length: 17 }, (_, at) => [
				`call_${at}`,
				{
					kind: "tool" as const,
					connection: `c${at}`,
					tool: "search",
					input: {},
					next: at === 16 ? null : `call_${at + 1}`,
				},
			]),
		)
		const many: Definition = { ...calling("c1", "search"), start: "call_0", steps }
		assert.include(
			problemsOf(many).join("|"),
			"It calls 17 connected apps, and one automation takes at most 16.",
		)
		const sixteen: Definition = {
			...many,
			steps: Object.fromEntries(Object.entries(steps).slice(0, 16)),
		}
		assert.notInclude(problemsOf(sixteen).join("|"), "connected apps, and one automation")
	})
})
