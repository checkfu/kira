import { makeBoard } from "@kira/board/Board"
import { digestOfUse } from "@kira/board/ProjectTools"
import type { NewHostedSession } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import * as Effect from "effect/Effect"
import { hostedToolsOf, NO_TOOLS } from "../src/HostedTools.ts"

// The tool servers a project gives its hosted sessions: none before someone answerable for the
// connection said yes, none once what they said yes to has changed, and never the vault it is in.

const ADA = "ada@example.com"
const ada = (at: number) => person(ADA, at)
const SERVER = "https://mcp.errors.example/v1"
const FIND = { name: "find_errors", description: "Finds errors", readOnly: true }

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.settings.sayWorkspaceVaultId("vlt_ws")
	board.projects.create(
		{ id: "p1", title: "Shop", repo: "https://github.com/acme/shop" },
		ada(2),
		"p1",
	)
	board.connections.start({ id: "c1", owner: "workspace", server: SERVER }, ada(3), "c1")
	board.connections.checked("c1", { attempt: 1, ok: true, tools: [FIND] }, 4)
	const confirm = (key: string) =>
		board.connections.confirm(
			"c1",
			board.connections.get("c1")?.foundDigest ?? "",
			["find_errors"],
			ada(5),
			key,
		)
	confirm("ok1")
	board.projects.edit(
		"p1",
		"tool_servers",
		null,
		JSON.stringify([{ _tag: "Connection", connection: "c1", values: [], on: true }]),
		ada(6),
		"t1",
	)
	const session = (id: string, more: Partial<NewHostedSession> = {}) =>
		board.code.host({ id, title: id, prompt: "Go", project: "p1", ...more }, ada(7), id)
	const asked: Array<string> = []
	const checkfu = {
		credentials: (vault: string) =>
			Effect.sync(() => {
				asked.push(vault)
				return [
					{
						id: "vcrd_other",
						auth: {
							type: "static_secret",
							scope: { match: "exact", targets: ["https://other.example/mcp"] },
						},
					},
					{
						id: "vcrd_1",
						auth: { type: "static_secret", scope: { match: "exact", targets: [SERVER] } },
					},
				]
			}),
	}
	const given = (id: string, mode: "works" | "plans_first" | "only_asks" = "works") => {
		const found = board.code.get(id)
		assert.isDefined(found)
		return hostedToolsOf(board, checkfu, found, mode)
	}
	const allow = (key: string) => {
		const found = board.connections.get("c1")
		assert.isDefined(found)
		return board.projectTools.allow("p1", "c1", digestOfUse(found), ada(8), key)
	}
	return { board, session, given, allow, asked, confirm }
}

describe("the tool servers of a hosted session's project", () => {
	it.effect("are passed to no session before a yes, nor once the tool list changed", () =>
		Effect.gen(function* () {
			const { board, session, given, allow, asked, confirm } = setUp()
			session("s1")
			assert.deepStrictEqual(yield* given("s1"), NO_TOOLS)
			assert.deepStrictEqual(asked, [])
			allow("y1")
			const held = yield* given("s1")
			assert.deepStrictEqual(
				held.servers.map(({ url }) => url),
				[SERVER],
			)
			assert.deepStrictEqual(
				held.credentials,
				held.servers.map(({ name }) => ({ mcp_server_name: name, credential_id: "vcrd_1" })),
			)
			assert.deepStrictEqual(held.toolsets[0]?.configs, [
				{ name: "find_errors", enabled: true, permission_policy: { type: "always_allow" } },
			])
			// the server lists its tool in other words, and its person confirms that
			board.connections.broke("c1", "It stopped answering.", 9)
			board.connections.reconnect("c1", ada(9), "again")
			board.connections.checked(
				"c1",
				{
					attempt: 2,
					ok: true,
					tools: [{ ...FIND, description: "Finds errors, and deletes them" }],
				},
				10,
			)
			confirm("ok2")
			assert.strictEqual(board.connections.get("c1")?.state, "working")
			assert.deepStrictEqual(yield* given("s1"), NO_TOOLS)
			allow("y2")
			assert.strictEqual((yield* given("s1")).servers.length, 1)
			board.projectTools.allow("p1", "c1", null, ada(11), "no")
			assert.deepStrictEqual(yield* given("s1"), NO_TOOLS)
		}),
	)

	it.effect(
		"are not for one that only reads, one started without them, or someone else's code",
		() =>
			Effect.gen(function* () {
				const { board, session, given, allow } = setUp()
				allow("y1")
				board.pullRequests.seen(
					{
						repo: "acme/shop",
						number: 7,
						title: "Fix it",
						url: "https://github.com/acme/shop/pull/7",
						state: "open",
						body: "",
						branch: "patch",
						fork: true,
					},
					5,
				)
				session("s1")
				session("off", { without: ["connection:c1"] })
				session("fork", { base: { kind: "pull", number: 7 } })
				assert.strictEqual((yield* given("s1")).servers.length, 1)
				assert.deepStrictEqual(yield* given("s1", "plans_first"), NO_TOOLS)
				assert.deepStrictEqual(yield* given("s1", "only_asks"), NO_TOOLS)
				assert.deepStrictEqual(yield* given("off"), NO_TOOLS)
				assert.deepStrictEqual(yield* given("fork"), NO_TOOLS)
			}),
	)
})
