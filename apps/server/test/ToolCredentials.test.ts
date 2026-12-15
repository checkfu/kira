import type { Graph } from "@kira/board/AutomationGraph"
import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { DatabaseSync } from "node:sqlite"
import { CheckfuError } from "../src/Checkfu.ts"
import { checkTool } from "../src/ToolCredentials.ts"

// A tool is confirmed by its name only on the host's word: its credential is found by the server's
// address, and the host is asked to look the tool up with it.

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`
const SERVER = "https://tools.example.com/mcp"

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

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
})
