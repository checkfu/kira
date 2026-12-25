import type { Graph } from "@kira/board/AutomationGraph"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { CheckfuError } from "../src/Checkfu.ts"
import { checkTool, credentialsOf, leavingWith } from "../src/ToolCredentials.ts"
import type { KeptCredential } from "../src/ToolCredentials.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A tool is confirmed by its name only on the host's word: its credential is found by the server's
// address, and the host is asked to look the tool up with it.

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`
const SERVER = "https://tools.example.com/mcp"

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 3)
	board.connections.start({ id: "c1", owner: MAX, server: SERVER }, person(ADA, 4), "k")
	return board
}

const hostWith = (
	held: ReadonlyArray<{ readonly id: string; readonly auth: { readonly mcp_server_url?: string } }>,
	problems: ReadonlyArray<{ readonly node: string; readonly problem: string }> = [],
	down = false,
	checked = 1,
) => {
	const asked: Array<string> = []
	return {
		asked,
		host: {
			credentials: () => Effect.succeed(held),
			testTools: (graph: Graph) =>
				down
					? Effect.fail(new CheckfuError({ status: 503, message: "down" }))
					: Effect.sync(() => {
							asked.push(JSON.stringify(graph.nodes["check"]))
							return { checked, problems }
						}),
		},
	}
}

describe("checking a tool by its name", () => {
	it.effect(
		"passes only when the one credential for the server is found and the host finds no problem",
		() =>
			Effect.gen(function* () {
				const board = setUp()
				const connection = board.connections.get("c1")
				assert.isDefined(connection)
				if (connection === undefined) {
					return
				}
				const good = hostWith([{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				assert.isNull(yield* checkTool(board, good.host, connection, "search"))
				// the host was asked of that tool, with that credential and that vault
				const sent = JSON.parse(good.asked.at(0) ?? "{}")
				assert.strictEqual(sent.credential_id, "cred_1")
				assert.strictEqual(sent.vault_id, "vlt_max")
				assert.deepStrictEqual(sent.target, { type: "mcp", url: SERVER, name: "search" })
				// the host finds a problem: said, with the tool and the server
				const refused = hostWith(
					[{ id: "cred_1", auth: { mcp_server_url: SERVER } }],
					[{ node: "check", problem: "no such tool" }],
				)
				const said = yield* checkTool(board, refused.host, connection, "nope")
				assert.include(said ?? "", "no such tool")
				assert.include(said ?? "", "nope")
				// no credential for the server (another host with a similar name does not count): not asked
				const wrong = hostWith([
					{ id: "cred_2", auth: { mcp_server_url: "https://tools.example.com.other.net/mcp" } },
				])
				assert.include(
					(yield* checkTool(board, wrong.host, connection, "search")) ?? "",
					"No credential",
				)
				assert.deepStrictEqual(wrong.asked, [])
				// no problem with nothing checked is not a pass either
				const none = hostWith([{ id: "cred_1", auth: { mcp_server_url: SERVER } }], [], false, 0)
				assert.include(
					(yield* checkTool(board, none.host, connection, "search")) ?? "",
					"did not check",
				)
				// a host that cannot be reached is a reason, never a pass
				const down = hostWith([{ id: "cred_1", auth: { mcp_server_url: SERVER } }], [], true)
				assert.include(
					(yield* checkTool(board, down.host, connection, "search")) ?? "",
					"couldn't be reached",
				)
			}),
	)

	it.effect(
		"asks the server itself for its tools when no key is set, so one that needs none can be used",
		() =>
			Effect.gen(function* () {
				const board = setUp()
				const connection = board.connections.get("c1")
				assert.isDefined(connection)
				if (connection === undefined) {
					return
				}
				const none = hostWith([])
				const asked: Array<string> = []
				const lists = (names: ReadonlyArray<string> | undefined) => (server: string) =>
					Effect.sync(() => {
						asked.push(server)
						return names
					})
				// the server lists the tool: confirmed, with nothing asked of the agent service's vault
				assert.isNull(
					yield* checkTool(board, none.host, connection, "search", lists(["search", "fetch"])),
				)
				assert.deepStrictEqual([asked, none.asked], [[SERVER], []])
				// it lists others: said, with the names it does list, never a pass
				const missing = yield* checkTool(
					board,
					none.host,
					connection,
					"nope",
					lists(["search", "fetch"]),
				)
				assert.include(missing ?? "", "nope")
				assert.include(missing ?? "", "search, fetch")
				// it can't be asked (it wants a key, or says nothing): the key is asked for, as before
				assert.include(
					(yield* checkTool(board, none.host, connection, "search", lists(undefined))) ?? "",
					"No credential",
				)
				// a server with a key is checked by the agent service with that key, never asked here
				const keyed = hostWith([{ id: "cred_1", auth: { mcp_server_url: SERVER } }])
				assert.isNull(
					yield* checkTool(board, keyed.host, connection, "search", lists(["something-else"])),
				)
				assert.strictEqual(keyed.asked.length, 1)
			}),
	)
})

describe("whose a credential is, where one app was connected more than once", () => {
	const at = (kept: string) => Date.parse(kept)
	const auth = { mcp_server_url: SERVER }
	const ANA = {
		id: "c_ana",
		server: SERVER,
		createdAt: at("2026-12-01T00:00:00Z"),
		state: "disconnected" as const,
		updatedAt: at("2026-12-10T00:00:00Z"),
	}
	const BO = {
		id: "c_bo",
		server: SERVER,
		createdAt: at("2026-12-15T00:00:00Z"),
		state: "working" as const,
		updatedAt: at("2026-12-15T00:00:00Z"),
	}
	const all = [BO, ANA]
	const ids = (held: ReadonlyArray<KeptCredential>, whose: typeof BO | typeof ANA, among = all) =>
		credentialsOf(held, whose, among).map(({ id }) => id)

	it("never signs a teammate in with the key of whoever disconnected before them", () => {
		const left = [{ id: "ana", created_at: "2026-12-02T00:00:00Z", auth }]
		assert.deepStrictEqual(ids(left, BO), [])
		// the same person connecting it anew is asked to sign in, too
		assert.deepStrictEqual(ids(left, ANA), ["ana"])
	})

	it("finds the key kept for the one connected now, before keys named their connection", () => {
		const held = [
			{ id: "ana", created_at: "2026-12-02T00:00:00Z", auth },
			{ id: "bo", created_at: "2026-12-16T00:00:00Z", auth, metadata: { kira_key: "oauth" } },
		]
		assert.deepStrictEqual(ids(held, BO), ["bo"])
	})

	it("gives one that doesn't say when it was kept to nobody, unless there was only one", () => {
		const held = [{ id: "by-hand", auth }]
		assert.deepStrictEqual(ids(held, BO), [])
		assert.deepStrictEqual(ids(held, BO, [BO]), ["by-hand"])
	})

	it("takes no key kira keeps for something else at that address", () => {
		const held = [{ id: "chat", auth, metadata: { kira_key: "chat_app" } }]
		assert.deepStrictEqual(ids(held, BO, [BO]), [])
	})

	describe("what goes with one that is disconnected", () => {
		const CY = { ...BO, id: "c_cy", server: "https://tools.example.com/other" }
		const goes = (
			held: ReadonlyArray<KeptCredential>,
			among: Parameters<typeof credentialsOf>[2],
		) => leavingWith(held, ANA, among).map(({ id }) => id)
		const named = (id: string, connection: string) => ({
			id,
			auth,
			metadata: { kira_key: "oauth", kira_connection: connection },
		})

		it("is every one kira kept for it, with its name or from before, and never another's", () => {
			const before = {
				id: "before",
				created_at: "2026-12-02T00:00:00Z",
				auth,
				metadata: { kira_key: "connection" },
			}
			assert.deepStrictEqual(goes([named("ana", ANA.id), named("bo", BO.id), before], all), [
				"ana",
				"before",
			])
		})

		it("is not one whose address covers another still connected, until that one goes too", () => {
			const wide = {
				id: "wide",
				created_at: "2026-12-02T00:00:00Z",
				auth: { scope: { match: "prefix", targets: ["https://tools.example.com/"] } },
				metadata: { kira_key: "connection" },
			}
			assert.deepStrictEqual(goes([wide], [ANA, CY]), [])
			assert.deepStrictEqual(goes([wide], [ANA, { ...CY, state: "disconnected" }]), ["wide"])
		})

		it("is not one put there by hand, nor one kira keeps for something else", () => {
			const held = [
				{ id: "by-hand", auth },
				{ id: "chat", auth, metadata: { kira_key: "chat_app" } },
			]
			assert.deepStrictEqual(goes(held, [ANA]), [])
		})
	})
})
