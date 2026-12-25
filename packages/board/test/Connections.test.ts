import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { CHECK_LASTS, CONNECTIONS_MOST, TOOLS_MOST, WORKSPACE } from "../src/Connections.ts"
import type { FoundTool } from "../src/Connections.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const AGENT = `agent_${"c".repeat(32)}`
const SERVER = "https://tools.example.com/mcp"

const READ: FoundTool = { name: "search", description: "Finds pages.", readOnly: true }
const SEND: FoundTool = { name: "send", description: "Sends a message.", readOnly: false }

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.bots.connect(AGENT, "Claude", person(ADA, 2))
	return board
}
const refusedOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
}
/** A connection that passed its check and was confirmed with both tools. */
const working = () => {
	const board = setUp()
	board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
	board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ, SEND] }, 11)
	const was = board.connections.get("c1")?.foundDigest ?? ""
	board.connections.confirm("c1", was, ["search", "send"], person(ADA, 12), "k-confirm")
	return board
}

describe("connections", () => {
	it("makes an API connection from a catalogue entry, and keeps its kind and entry", () => {
		const board = setUp()
		const started = board.connections.start(
			{
				id: "c1",
				owner: WORKSPACE,
				server: "https://api.example.com",
				kind: "api",
				catalogId: "mail",
			},
			person(ADA, 10),
			"k-start",
		)
		assert.deepStrictEqual([started.kind, started.catalogId], ["api", "mail"])
		// it reads back as it was stored: the row holds them, not only the answer
		const got = board.connections.get("c1")
		assert.deepStrictEqual([got?.kind, got?.catalogId], ["api", "mail"])
		// one made without either is an MCP server, as every connection was before
		const plain = board.connections.start(
			{ id: "c2", owner: AGENT, server: SERVER },
			person(ADA, 11),
			"k-start-2",
		)
		assert.deepStrictEqual([plain.kind, plain.catalogId], ["mcp", null])
	})
	it("checks, then lists only the tools a person confirmed, each starting where its kind does", () => {
		const board = setUp()
		const started = board.connections.start(
			{ id: "c1", owner: AGENT, server: SERVER },
			person(ADA, 10),
			"k-start",
		)
		assert.deepStrictEqual(
			[started.state, started.bringsOutside, started.tools],
			["checking", true, []],
		)
		board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ, SEND] }, 11)
		const found = board.connections.get("c1")
		// a passing check lists nothing yet: a person confirms what it found
		assert.deepStrictEqual([found?.state, found?.found.length, found?.tools], ["checking", 2, []])
		const confirmed = board.connections.confirm(
			"c1",
			found?.foundDigest ?? "",
			["search"],
			person(ADA, 12),
			"k",
		)
		assert.strictEqual(confirmed.state, "working")
		// off is not listed: the tool left out has no place
		assert.deepStrictEqual(confirmed.tools, [{ ...READ, policy: "ask" }])
	})

	it("a confirm names the list the person saw; a changed list waits for them", () => {
		const board = setUp()
		board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
		board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ] }, 11)
		assert.strictEqual(
			refusedOf(() =>
				board.connections.confirm("c1", "an old digest", ["search"], person(ADA, 12), "k"),
			),
			"Changed",
		)
		assert.strictEqual(
			refusedOf(() =>
				board.connections.confirm(
					"c1",
					board.connections.get("c1")?.foundDigest ?? "",
					["other"],
					person(ADA, 12),
					"k2",
				),
			),
			"BadInput",
		)
	})

	it("holds what the server itself lists for a person to confirm, once, and switches nothing on", () => {
		const board = setUp()
		board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
		board.connections.listed("c1", [READ, SEND], 11)
		const held = board.connections.get("c1")
		assert.deepStrictEqual(held?.found, [READ, SEND])
		assert.strictEqual(held?.state, "checking")
		assert.deepStrictEqual(held?.tools, [])
		// asked again: what is held is not replaced, and an empty list holds nothing
		board.connections.listed("c1", [READ], 12)
		assert.deepStrictEqual(board.connections.get("c1")?.found, [READ, SEND])
		board.connections.start(
			{ id: "c2", owner: AGENT, server: "https://b.example.com/mcp" },
			person(ADA, 13),
			"k2",
		)
		board.connections.listed("c2", [], 14)
		assert.isNull(board.connections.get("c2")?.foundDigest)
		// confirmed, it lists only those the person kept
		const was = board.connections.get("c1")?.foundDigest ?? ""
		board.connections.confirm("c1", was, ["search"], person(ADA, 15), "k-confirm")
		assert.deepStrictEqual(
			board.connections.get("c1")?.tools.map((tool) => tool.name),
			["search"],
		)
	})

	it("breaks a check the server refused with what it answered, and leaves one no longer checked", () => {
		const board = setUp()
		board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
		board.connections.refused("c1", "The server refused the check: it answered 502.", 11)
		assert.deepStrictEqual(
			[board.connections.get("c1")?.state, board.connections.get("c1")?.why],
			["broken", "The server refused the check: it answered 502."],
		)
		// broken already: a later word changes nothing
		board.connections.refused("c1", "Another.", 12)
		assert.strictEqual(
			board.connections.get("c1")?.why,
			"The server refused the check: it answered 502.",
		)
	})

	it("drops an older check's word, and a check that runs too long breaks it", () => {
		const board = setUp()
		board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
		board.connections.expire(10 + CHECK_LASTS)
		assert.deepStrictEqual(
			[board.connections.get("c1")?.state, board.connections.get("c1")?.why],
			["broken", "The check took too long."],
		)
		board.connections.reconnect("c1", person(ADA, 20), "k-again")
		// the first attempt's late word is ignored; only the second's counts
		board.connections.checked("c1", { attempt: 1, ok: false, tools: [], why: "late" }, 21)
		assert.strictEqual(board.connections.get("c1")?.state, "checking")
		board.connections.checked("c1", { attempt: 2, ok: false, tools: [], why: "Sign in again." }, 22)
		assert.deepStrictEqual(
			[board.connections.get("c1")?.state, board.connections.get("c1")?.why],
			["broken", "Sign in again."],
		)
	})

	it("a tool whose words did not change keeps its policy; changed tools wait for a person", () => {
		const board = working()
		board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 13), "k-policy")
		board.connections.broke("c1", "The server's tools changed.", 14)
		assert.strictEqual(board.connections.get("c1")?.state, "broken")
		board.connections.reconnect("c1", person(ADA, 15), "k-again")
		const changed = { ...READ, description: "Finds pages, and now sends them." }
		board.connections.checked("c1", { attempt: 2, ok: true, tools: [changed, SEND] }, 16)
		const was = board.connections.get("c1")?.foundDigest ?? ""
		const after = board.connections.confirm(
			"c1",
			was,
			["search", "send"],
			person(ADA, 17),
			"k-confirm-2",
		)
		assert.deepStrictEqual(
			after.tools.map((tool) => [tool.name, tool.policy]),
			[
				["search", "ask"],
				["send", "always"],
			],
		)
	})

	it("only a person sets a policy, and a person can undo it", () => {
		const board = working()
		const claude = board.bots.admit(ADA, AGENT, "mcp", 20)
		assert.strictEqual(
			refusedOf(() => board.connections.setPolicy("c1", "send", "each", "always", claude, "k-bot")),
			"PeopleOnly",
		)
		board.connections.setPolicy("c1", "send", "each", "off", person(ADA, 21), "k-off")
		const line = board.history("tool", "c1/send").find((each) => each.field === "policy")
		board.undo(line?.seq ?? 0, person(ADA, 22), "k-undo")
		assert.strictEqual(
			board.connections.get("c1")?.tools.find((tool) => tool.name === "send")?.policy,
			"each",
		)
	})

	it("disconnected is final: nothing listed, nothing changes", () => {
		const board = working()
		const gone = board.connections.disconnect("c1", person(ADA, 30), "k-off")
		assert.deepStrictEqual([gone.state, gone.tools], ["disconnected", []])
		assert.strictEqual(
			refusedOf(() => board.connections.reconnect("c1", person(ADA, 31), "k1")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedOf(() =>
				board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 32), "k2"),
			),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedOf(() => board.connections.bringsOutside("c1", true, false, person(ADA, 33), "k3")),
			"NotAllowedHere",
		)
		board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ] }, 34)
		assert.strictEqual(board.connections.get("c1")?.state, "disconnected")
	})

	// the agent service takes twenty servers on an agent, and kira's door is one of them: one more is refused
	// whole, and the agent then holds none of its connections, while its cards say Working
	it("holds a server and its tools only as many as the agent service takes", () => {
		assert.strictEqual(CONNECTIONS_MOST, 19)
		assert.strictEqual(TOOLS_MOST, 128)
		const board = setUp()
		const many = Array.from({ length: TOOLS_MOST + 1 }, (_, at) => ({
			name: `tool_${at}`,
			description: "A tool.",
			readOnly: true,
		}))
		board.connections.start({ id: "c9", owner: AGENT, server: SERVER }, person(ADA, 10), "k9")
		board.connections.checked("c9", { attempt: 1, ok: true, tools: many }, 11)
		const was = board.connections.get("c9")?.foundDigest ?? ""
		assert.strictEqual(
			refusedOf(() =>
				board.connections.confirm(
					"c9",
					was,
					many.map((tool) => tool.name),
					person(ADA, 12),
					"k-all",
				),
			),
			"BadInput",
		)
		board.connections.confirm(
			"c9",
			was,
			many.slice(0, TOOLS_MOST).map((tool) => tool.name),
			person(ADA, 13),
			"k-some",
		)
	})

	it("an agent holds at most nineteen, and only its own person gives it one", () => {
		const board = setUp()
		assert.strictEqual(
			refusedOf(() =>
				board.connections.start({ id: "x", owner: AGENT, server: SERVER }, person(BEA, 3), "k-bea"),
			),
			"NotFound",
		)
		for (let index = 0; index < CONNECTIONS_MOST; index += 1) {
			board.connections.start(
				{ id: `c${index}`, owner: AGENT, server: SERVER },
				person(ADA, 10 + index),
				`k${index}`,
			)
		}
		assert.strictEqual(
			refusedOf(() =>
				board.connections.start(
					{ id: "c-more", owner: AGENT, server: SERVER },
					person(ADA, 40),
					"k-more",
				),
			),
			"NotAllowedHere",
		)
		// the workspace holds a bridge's, given by an admin
		board.connections.start(
			{ id: "bridge", owner: WORKSPACE, server: SERVER },
			person(ADA, 41),
			"k-bridge",
		)
		assert.strictEqual(board.connections.list(WORKSPACE).length, 1)
	})

	it("a bot takes a workspace connection's tools, its person's alone, at the agent's limit", () => {
		const board = setUp()
		// the workspace's connection: an admin gives it, and a bot of theirs takes it
		board.connections.start(
			{ id: "c-ws", owner: WORKSPACE, server: SERVER },
			person(ADA, 10),
			"k-ws",
		)
		// Bea has no bot of her own here: she takes none
		assert.strictEqual(
			refusedOf(() =>
				board.connections.attach("c-ws", AGENT, true, person(BEA, 11), "k-attach-bea"),
			),
			"NotFound",
		)
		board.connections.attach("c-ws", AGENT, true, person(ADA, 12), "k-attach")
		assert.deepStrictEqual(
			board.connections.listForBot(AGENT).map((each) => each.id),
			["c-ws"],
		)
		// taking it again changes nothing; letting it go removes it
		board.connections.attach("c-ws", AGENT, true, person(ADA, 13), "k-again")
		assert.deepStrictEqual(board.connections.get("c-ws")?.attached, [AGENT])
		board.connections.attach("c-ws", AGENT, false, person(ADA, 14), "k-detach")
		assert.deepStrictEqual(
			[board.connections.get("c-ws")?.attached, board.connections.listForBot(AGENT).length],
			[[], 0],
		)
		// a taker's line is a fact's, which no undo puts back: the rows and the recorded field change
		// together, in the one write above, and nowhere else
		assert.strictEqual(
			refusedOf(() =>
				board.undo(
					board.history("connection", "c-ws").findLast((line) => line.field === "attached")?.seq ??
						0,
					person(ADA, 15),
					"undo-detach",
				),
			),
			"CannotUndo",
		)
		assert.deepStrictEqual(
			[board.connections.get("c-ws")?.attached, board.connections.listForBot(AGENT).length],
			[[], 0],
		)
		// one given to a bot is that bot's own: the workspace's bots take none of it
		board.connections.start({ id: "c-own", owner: AGENT, server: SERVER }, person(ADA, 15), "k-own")
		assert.strictEqual(
			refusedOf(() =>
				board.connections.attach("c-own", AGENT, true, person(ADA, 16), "k-own-attach"),
			),
			"NotAllowedHere",
		)
		// an agent holds at most nineteen, taken and given together: the bot's own one and
		for (let index = 0; index < CONNECTIONS_MOST - 2; index += 1) {
			board.connections.start(
				{ id: `c${index}`, owner: WORKSPACE, server: SERVER },
				person(ADA, 17 + index),
				`k-ws${index}`,
			)
			board.connections.attach(`c${index}`, AGENT, true, person(ADA, 47 + index), `k-a${index}`)
		}
		// taking the first one again comes to nineteen, so one more is refused
		board.connections.attach("c-ws", AGENT, true, person(ADA, 90), "k-full")
		board.connections.start(
			{ id: "c-more", owner: WORKSPACE, server: SERVER },
			person(ADA, 91),
			"k-more",
		)
		assert.strictEqual(
			refusedOf(() => board.connections.attach("c-more", AGENT, true, person(ADA, 92), "k-over")),
			"NotAllowedHere",
		)
		// a bot deleted for good takes nothing any more: what is its own alone stays with it
		board.connections.detachBot(AGENT, person(ADA, 94), "k-gone")
		assert.deepStrictEqual(
			[
				board.connections.get("c-more")?.attached,
				board.connections.listForBot(AGENT).map((each) => each.id),
			],
			[[], ["c-own"]],
		)
	})

	it("history holds no secret: only what the record shows", () => {
		const board = working()
		const lines = JSON.stringify(board.history("connection", "c1"))
		assert.notInclude(lines, "token")
		assert.notInclude(lines, "secret")
	})

	it("a person's own account is theirs alone: only they say so, and only they change it", () => {
		const board = setUp()
		assert.strictEqual(
			refusedOf(() =>
				board.connections.start(
					{ id: "c1", owner: AGENT, server: SERVER, ownAccount: BEA },
					person(ADA, 10),
					"k-not-hers",
				),
			),
			"NotYourAccount",
		)
		board.connections.start(
			{ id: "c1", owner: AGENT, server: SERVER, ownAccount: ADA },
			person(ADA, 10),
			"k",
		)
		board.connections.checked("c1", { attempt: 1, ok: true, tools: [READ, SEND] }, 11)
		const was = board.connections.get("c1")?.foundDigest ?? ""
		assert.strictEqual(
			refusedOf(() => board.connections.confirm("c1", was, ["send"], person(BEA, 12), "k-bea")),
			"NotYourAccount",
		)
		board.connections.confirm("c1", was, ["search", "send"], person(ADA, 12), "k-ada")
		assert.strictEqual(
			refusedOf(() =>
				board.connections.setPolicy("c1", "send", "each", "always", person(BEA, 13), "k1"),
			),
			"NotYourAccount",
		)
		assert.strictEqual(
			refusedOf(() => board.connections.bringsOutside("c1", true, false, person(BEA, 14), "k2")),
			"NotYourAccount",
		)
		assert.strictEqual(
			refusedOf(() =>
				board.standing.grant(
					{
						id: "s1",
						bot: AGENT,
						connection: "c1",
						tool: "send",
						fixed: {},
						uses: 1,
						expiresAt: 10 + 86_400_000,
					},
					person(BEA, 15),
					"k3",
				),
			),
			"NotYourAccount",
		)
		assert.strictEqual(
			refusedOf(() => board.connections.disconnect("c1", person(BEA, 16), "k4")),
			"NotYourAccount",
		)
		// its own person does all of it
		board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 17), "k5")
		assert.strictEqual(
			board.connections.disconnect("c1", person(ADA, 18), "k6").state,
			"disconnected",
		)
	})

	it("a bot's own connection is its person's to change, on a shared account too", () => {
		const board = working()
		const bea = person(BEA, 20)
		const grant = {
			id: "s1",
			bot: AGENT,
			connection: "c1",
			tool: "send",
			fixed: {},
			uses: 1,
			expiresAt: 20 + 86_400_000,
		}
		for (const work of [
			() => board.connections.setPolicy("c1", "send", "each", "always", bea, "b1"),
			() => board.connections.bringsOutside("c1", true, false, bea, "b2"),
			() => board.connections.nameTool("c1", "delete", bea, "b3"),
			() => board.connections.label("c1", null, "Bea's", bea, "b4"),
			() => board.connections.disconnect("c1", bea, "b5"),
			() => board.standing.grant(grant, bea, "b6"),
		]) {
			assert.strictEqual(refusedOf(work), "NotYours")
		}
		// nor does she put back what its person tightened
		board.connections.setPolicy("c1", "send", "each", "off", person(ADA, 21), "off")
		const line = board.history("tool", "c1/send").find((each) => each.field === "policy")
		assert.strictEqual(
			refusedOf(() => board.undo(line?.seq ?? 0, person(BEA, 22), "b7")),
			"NotYours",
		)
		assert.strictEqual(
			board.connections.get("c1")?.tools.find((tool) => tool.name === "send")?.policy,
			"off",
		)
	})

	it("a member lets no one else's bot use the workspace's connection without asking", () => {
		const board = setUp()
		board.connections.start(
			{ id: "c-ws", owner: WORKSPACE, server: SERVER },
			person(ADA, 10),
			"k-ws",
		)
		board.connections.checked("c-ws", { attempt: 1, ok: true, tools: [SEND] }, 11)
		const was = board.connections.get("c-ws")?.foundDigest ?? ""
		board.connections.confirm("c-ws", was, ["send"], person(ADA, 12), "k-ok")
		board.connections.attach("c-ws", AGENT, true, person(ADA, 13), "k-take")
		const grant = (who: string) =>
			board.standing.grant(
				{
					id: "s1",
					bot: AGENT,
					connection: "c-ws",
					tool: "send",
					fixed: {},
					uses: 1,
					expiresAt: 20 + 86_400_000,
				},
				person(who, 20),
				`grant:${who}`,
			)
		assert.strictEqual(
			refusedOf(() => grant(BEA)),
			"NotYours",
		)
		assert.strictEqual(grant(ADA).state, "active")
	})

	it("an admin ends a bot's own connection once its person is gone", () => {
		const board = setUp()
		const theirs = `agent_${"e".repeat(32)}`
		board.bots.connect(theirs, "Claude", person(BEA, 2))
		board.connections.start({ id: "c1", owner: theirs, server: SERVER }, person(BEA, 3), "k")
		const end = (key: string, at: number) =>
			board.connections.disconnect("c1", person(ADA, at), key)
		assert.strictEqual(
			refusedOf(() => end("while", 4)),
			"NotYours",
		)
		assert.isUndefined(board.connections.get("c1")?.personGone)
		board.removePerson(BEA, person(ADA, 5), "gone")
		assert.isTrue(board.connections.get("c1")?.personGone)
		assert.strictEqual(end("after", 6).state, "disconnected")
	})

	it("lists a tool by its name when the host found it, never read-only, and keeps its policy when named again", () => {
		const board = setUp()
		board.connections.start({ id: "c1", owner: AGENT, server: SERVER }, person(ADA, 10), "k-start")
		const made = board.connections.nameTool("c1", "search", person(ADA, 11), "k-name")
		assert.deepStrictEqual(
			[made.state, made.tools.map((tool) => [tool.name, tool.readOnly, tool.policy])],
			["working", [["search", false, "each"]]],
		)
		// a person's policy stays when the tool is named again; a second tool is listed beside it
		board.connections.setPolicy("c1", "search", "each", "ask", person(ADA, 12), "k-ask")
		board.connections.nameTool("c1", "search", person(ADA, 13), "k-again")
		const both = board.connections.nameTool("c1", "send", person(ADA, 14), "k-send")
		assert.deepStrictEqual(
			both.tools.map((tool) => [tool.name, tool.policy]),
			[
				["search", "ask"],
				["send", "each"],
			],
		)
		// a broken connection is connected again first; a bot never names one
		board.connections.broke("c1", "The sign-in lapsed.", 20)
		assert.strictEqual(
			refusedOf(() => board.connections.nameTool("c1", "search", person(ADA, 21), "k-broken")),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedOf(() =>
				board.connections.nameTool(
					"c1",
					"search",
					board.bots.admit(ADA, AGENT, "mcp", 22),
					"k-bot",
				),
			),
			"PeopleOnly",
		)
	})
})

describe("which bots take a connection", () => {
	it("are read from what was recorded with a schema: a field that cannot be read names none", () => {
		const sql = memory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.bots.connect(AGENT, "Claude", person(ADA, 2))
		board.connections.start(
			{ id: "c-ws", owner: WORKSPACE, server: SERVER },
			person(ADA, 3),
			"k-ws",
		)
		board.connections.attach("c-ws", AGENT, true, person(ADA, 4), "k-attach")
		assert.deepStrictEqual(board.connections.get("c-ws")?.attached, [AGENT])
		// a row from before, or a hand's edit, that is no list: none is named, and nothing throws
		sql.run("UPDATE connections SET attached = 'not a list' WHERE id = 'c-ws'")
		assert.deepStrictEqual(board.connections.get("c-ws")?.attached, [])
		assert.deepStrictEqual(
			board.connections.list().map((each) => each.attached),
			[[]],
		)
	})
})

describe("a bot that holds a connection's tools", () => {
	it("writes as outside while it holds one that brings outside words, and not once it need not", () => {
		const board = working()
		const outside = () => board.bots.admit(ADA, AGENT, "mcp", 50).outside === true
		// trusted by its person, it would write unmarked: but what a connection returns is outside words
		board.bots.set(AGENT, "trusted", true, person(ADA, 20))
		assert.isTrue(outside())
		// its person says this server's words are not from outside: it writes as itself again
		board.connections.bringsOutside("c1", true, false, person(ADA, 21), "k-out")
		assert.isFalse(outside())
		board.connections.bringsOutside("c1", false, true, person(ADA, 22), "k-in")
		assert.isTrue(outside())
		// every tool off, or the connection gone: nothing it reads
		board.connections.setPolicy("c1", "search", "ask", "off", person(ADA, 23), "k-s")
		board.connections.setPolicy("c1", "send", "each", "off", person(ADA, 24), "k-d")
		assert.isFalse(outside())
	})
})
