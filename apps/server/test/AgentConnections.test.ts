import { CONNECTIONS_MOST } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import { assert, describe, it } from "@effect/vitest"
import { saidIn } from "../src/CheckfuEvents.ts"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import {
	agentConnections,
	digestOfConnections,
	isAppServer,
	serverNameOf,
	serversOf,
	toolsetsOf,
} from "../src/AgentConnections.ts"
import { BOT_DOOR_PATH, makeCheckfu } from "../src/Checkfu.ts"

/** The servers and tools an agent was sent with, and what a session was started with. */
const AgentSent = Schema.Struct({
	system: Schema.optional(Schema.String),
	mcp_servers: Schema.Array(Schema.Struct({ name: Schema.String, url: Schema.String })),
	tools: Schema.Array(Schema.Record(Schema.String, Schema.Json)),
})
const agentOf = Schema.decodeEffect(Schema.fromJsonString(AgentSent))
const sessionOf = Schema.decodeEffect(
	Schema.fromJsonString(
		Schema.Struct({
			vault_ids: Schema.Array(Schema.String),
			agent: Schema.Struct({ id: Schema.String, overrides: AgentSent }),
		}),
	),
)

// What a bot's connections are to its agent: only a working one with a key, only what a person
// confirmed, a tool that sends asking first, and none of them in a teammate's session.

const SERVER = "https://mcp.example.com/v1"
const DOOR = "https://kira-door-x.example.workers.dev"
const connection = (over: Partial<Connection> = {}): Connection => ({
	id: "connection_0123456789abcdef0123456789abcdef",
	owner: `agent_${"a".repeat(32)}`,
	server: SERVER,
	label: null,
	kind: "mcp",
	catalogId: null,
	signedInBy: null,
	bringsOutside: true,
	ownAccount: null,
	state: "working",
	why: null,
	found: [],
	foundDigest: null,
	attached: [],
	tools: [
		{ name: "search", description: "Looks things up", readOnly: true, policy: "ask" },
		{ name: "send", description: "Sends a message", readOnly: false, policy: "each" },
		{ name: "drop", description: "Deletes a thing", readOnly: false, policy: "off" },
		{ name: "post", description: "Posts a note", readOnly: false, policy: "ask" },
		{ name: "fetch", description: "Fetches a page", readOnly: true, policy: "always" },
	],
	createdBy: "ada@example.com",
	createdAt: 1,
	updatedAt: 1,
	...over,
})

describe("a bot's connections on its agent", () => {
	it("hold each tool a person confirmed: reading runs, what sends or deletes asks, off is none", () => {
		const held = agentConnections([connection()], new Set([connection().id]))
		assert.deepStrictEqual(held[0]?.tools, [
			{ name: "search", ask: false },
			{ name: "send", ask: true },
			// "ask" is allow unless marked, which the agent cannot see: only a tool that reads runs on it
			{ name: "post", ask: true },
			{ name: "fetch", ask: false },
		])
		assert.strictEqual(held[0]?.url, SERVER)
		const [toolset] = toolsetsOf(held)
		// every tool off but those listed, each with its own policy
		assert.deepStrictEqual(toolset?.default_config, { enabled: false })
		assert.deepStrictEqual(
			toolset?.configs.map(({ name, permission_policy }) => [name, permission_policy.type]),
			[
				["search", "always_allow"],
				["send", "always_ask"],
				["post", "always_ask"],
				["fetch", "always_allow"],
			],
		)
		assert.deepStrictEqual(serversOf(held), [
			{ type: "url", name: serverNameOf(connection()), url: SERVER },
		])
		assert.isTrue(isAppServer(serverNameOf(connection())))
		assert.isFalse(isAppServer("kira"))
	})

	it("a careful bot asks before all but what always runs", () => {
		const held = agentConnections([connection()], new Set([connection().id]), "careful")
		assert.deepStrictEqual(held[0]?.tools, [
			{ name: "search", ask: true },
			{ name: "send", ask: true },
			{ name: "post", ask: true },
			{ name: "fetch", ask: false },
		])
	})

	it("a reviewed bot is held at each call that waits, so that kira can have it looked at", () => {
		const held = (mode: "usual" | "reviewed") =>
			agentConnections([connection()], new Set([connection().id]), mode)
		assert.deepStrictEqual(held("reviewed"), held("usual"))
		assert.isTrue(held("reviewed")[0]?.tools.some(({ ask }) => ask))
	})

	it("leave out one that is not working, has no key on the host, or has no tool listed", () => {
		const keyed = new Set([connection().id])
		for (const broken of ["checking", "broken", "disconnected"] as const) {
			assert.deepStrictEqual(agentConnections([connection({ state: broken })], keyed), [])
		}
		assert.deepStrictEqual(agentConnections([connection()], new Set()), [])
		assert.deepStrictEqual(agentConnections([connection({ tools: [] })], keyed), [])
		// a change a person made is a change of what is held
		const was = digestOfConnections(agentConnections([connection()], keyed), [])
		const off = connection({
			tools: connection().tools.map((tool) =>
				tool.name === "fetch" ? { ...tool, policy: "off" as const } : tool,
			),
		})
		assert.notStrictEqual(digestOfConnections(agentConnections([off], keyed), []), was)
		assert.strictEqual(
			digestOfConnections([], []),
			digestOfConnections(agentConnections([], keyed), []),
		)
		// signed in again: another credential, and its conversations are told
		const signedIn = [{ mcp_server_name: serverNameOf(connection()), credential_id: "vcrd_1" }]
		assert.notStrictEqual(
			digestOfConnections(agentConnections([connection()], keyed), signedIn),
			was,
		)
	})
})

describe("what the host is sent of a bot's connections", () => {
	const hostLayer = (sent: Array<{ line: string; body: string }>) =>
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					const path = new URL(request.url).pathname
					sent.push({
						line: `${request.method} ${path}`,
						body:
							request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "",
					})
					const answer = (said: unknown) =>
						HttpClientResponse.fromWeb(request, Response.json(said, { status: 200 }))
					if (path === "/v1/models") {
						return answer({ data: [{ id: "m1" }], next_page: null })
					}
					if (path === "/v1/environments") {
						return answer({ data: [{ id: "env_1", name: "kira-bots" }], next_page: null })
					}
					if (request.method === "GET" && path.startsWith("/v1/agents/")) {
						return answer({ version: 1, tools: [] })
					}
					if (request.method === "GET") {
						return answer({ data: [], next_page: null })
					}
					return answer({ id: "sess_1" })
				}),
			),
		)

	it.effect("are its servers and toolsets when told, the door alone otherwise", () =>
		Effect.gen(function* () {
			const sent: Array<{ line: string; body: string }> = []
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("k") },
				hostLayer(sent),
			)
			const held = agentConnections([connection()], new Set([connection().id]))
			const bot = { kiraId: "agent_x", name: "Max", instructions: "", model: null, person: "Ada" }
			yield* checkfu.updateBot("agent_host_1", bot, { door: DOOR, connections: held, signIns: [] })
			const body = yield* agentOf(
				sent.find((each) => each.line === "POST /v1/agents/agent_host_1")?.body ?? "{}",
			)
			assert.deepStrictEqual(
				body.mcp_servers.map((each) => [each.name, each.url]),
				[
					["kira", `${DOOR}${BOT_DOOR_PATH}`],
					[serverNameOf(connection()), SERVER],
				],
			)
			assert.isTrue(body.tools.some((tool) => tool.mcp_server_name === serverNameOf(connection())))
			// its text says the same, so the bot can find each tool by its full name
			assert.include(body.system ?? "", `mcp__${serverNameOf(connection())}__search`)
			assert.include(body.system ?? "", "tool search")
			// none left: the agent holds the door alone, so what was taken away is gone from it too
			yield* checkfu.updateBot("agent_host_1", bot, { door: DOOR, connections: [], signIns: [] })
			const again = yield* agentOf(
				sent.filter((each) => each.line === "POST /v1/agents/agent_host_1").at(-1)?.body ?? "{}",
			)
			assert.deepStrictEqual(
				again.mcp_servers.map((each) => each.name),
				["kira"],
			)
			assert.notInclude(again.system ?? "", "tool search")
		}),
	)

	it.effect("start a teammate's chat on the door alone, whatever the agent holds", () =>
		Effect.gen(function* () {
			const sent: Array<{ line: string; body: string }> = []
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("k") },
				hostLayer(sent),
			)
			yield* checkfu.startChat({
				kiraId: "chat_00000002",
				attempt: "kira-chat-chat_00000002",
				agent: "agent_host_1",
				vault: "vlt_ben",
				title: "Hi",
				text: "Hello",
				teammate: {
					door: DOOR,
					mode: "free",
					toolsOff: [],
					pagesHeld: false,
					system: "You act for Ben.",
				},
			})
			const started = sent.find((each) => each.line === "POST /v1/sessions")?.body ?? "{}"
			// what this session changes of its agent is under `overrides`: the agent service refuses a
			// field it doesn't know, so one beside the id started no teammate's chat at all
			assert.deepStrictEqual(Object.keys(JSON.parse(started).agent), ["type", "id", "overrides"])
			const body = yield* sessionOf(started)
			assert.deepStrictEqual(body.vault_ids, ["vlt_ben"])
			assert.strictEqual(body.agent.id, "agent_host_1")
			assert.deepStrictEqual(
				body.agent.overrides.mcp_servers.map((each) => [each.name, each.url]),
				[["kira", `${DOOR}${BOT_DOOR_PATH}`]],
			)
			// and none of the tools of a connection: only the door's, the browser's and the host's own
			assert.isFalse(JSON.stringify(body.agent.overrides.tools).includes("app_"))
			// its agent's own words say that it acts for its person: these stand in their place
			assert.strictEqual(body.agent.overrides.system, "You act for Ben.")
			// the owner's chat names the agent alone, as it did
			sent.length = 0
			yield* checkfu.startChat({
				kiraId: "chat_00000001",
				attempt: "kira-chat-chat_00000001",
				agent: "agent_host_1",
				vault: "vlt_1",
				title: "Hi",
				text: "Hello",
				notes: [{ _tag: "Recalled", notes: [{ path: "a.md", shared: false, text: "Likes tea." }] }],
			})
			// a note goes in front of the person's words, in the same message, as a block of its own
			const { content } = JSON.parse(
				sent.find((each) => each.line === "POST /v1/sessions")?.body ?? "{}",
			).initial_events[0]
			assert.lengthOf(content, 2)
			assert.include(content[0].text, "a.md:\n> Likes tea.")
			assert.strictEqual(saidIn(content).text, "Hello")
			assert.strictEqual(
				JSON.parse(sent.find((each) => each.line === "POST /v1/sessions")?.body ?? "{}").agent,
				"agent_host_1",
			)
		}),
	)

	it("hold no more than the agent service takes, the oldest first, so the update is never refused for one too many", () => {
		const many = Array.from({ length: CONNECTIONS_MOST + 2 }, (_, index) =>
			connection({
				id: `connection_${String(index).padStart(32, "0")}`,
				createdAt: 100 - index,
			}),
		)
		const held = agentConnections(many, new Set(many.map((each) => each.id)))
		assert.strictEqual(held.length, CONNECTIONS_MOST)
		// the oldest are kept: the newest two (the last made) are the ones left off
		assert.notInclude(
			held.map((each) => each.name),
			serverNameOf(many[0] ?? connection()),
		)
		assert.include(
			held.map((each) => each.name),
			serverNameOf(many[CONNECTIONS_MOST + 1] ?? connection()),
		)
	})
})
