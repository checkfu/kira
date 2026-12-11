import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { ACTOR_HEADER, AGENT_HEADER, callerHeaders, handlers } from "../src/Handlers.ts"
import { memory } from "./sqlite.ts"

const ADA = { headers: { [ACTOR_HEADER]: "ada@example.com" } }
const CLAUDE = { headers: { [ACTOR_HEADER]: "ada@example.com", [AGENT_HEADER]: "agent_claude" } }

const client = Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
	Effect.provide(Api.toLayer(Effect.sync(() => handlers(makeBoard(memory()))))),
)

describe("the server's answers", () => {
	it.effect("a person joins, files a task, an agent edits it, and history says who", () =>
		Effect.gen(function* () {
			const api = yield* client
			assert.strictEqual((yield* api.Me(undefined, ADA)).name, null)
			yield* api.Join({ name: "Ada" }, ADA)
			assert.deepStrictEqual(yield* api.Me(undefined, ADA), {
				email: "ada@example.com",
				name: "Ada",
				prefix: "KIR",
			})
			const filed = yield* api.TaskFile({ task: { id: "a", title: "First" }, key: "k1" }, ADA)
			assert.strictEqual(filed.number, 1)
			const edited = yield* api.TaskEdit(
				{ id: "a", field: "status", was: "backlog", to: "todo", key: "k2" },
				CLAUDE,
			)
			assert.strictEqual(edited.status, "todo")
			const { history } = yield* api.TaskGet({ number: 1 }, ADA)
			assert.deepStrictEqual(
				history.map((line) => [line.field, line.by, line.kind, line.for]),
				[
					["created", "ada@example.com", "person", "ada@example.com"],
					["status", "agent_claude", "agent", "ada@example.com"],
				],
			)
			const page = yield* api.TaskList({ filter: {}, order: "board", take: 10 }, ADA)
			assert.deepStrictEqual(
				page.entries.map((task) => task.id),
				["a"],
			)
			assert.strictEqual(yield* api.Pulse(undefined, ADA), 2)
		}),
	)

	it.effect("refusals reach the caller with their tag", () =>
		Effect.gen(function* () {
			const api = yield* client
			const stranger = yield* Effect.flip(
				api.TaskFile({ task: { id: "a", title: "First" }, key: "k1" }, ADA),
			)
			assert.strictEqual(stranger.tag, "NotAMember")
			yield* api.Join({ name: "Ada" }, ADA)
			yield* api.TaskFile({ task: { id: "a", title: "First" }, key: "k1" }, ADA)
			yield* api.TaskEdit({ id: "a", field: "status", was: "backlog", to: "todo", key: "k2" }, ADA)
			const stale = yield* Effect.flip(
				api.TaskEdit({ id: "a", field: "status", was: "backlog", to: "done", key: "k3" }, ADA),
			)
			assert.strictEqual(stale.tag, "Changed")
			yield* api.ProjectCreate({ project: { id: "p", title: "Plan" }, key: "k4" }, ADA)
			yield* api.ProjectEdit({ id: "p", field: "archived", was: false, to: true, key: "k5" }, ADA)
			const agent = yield* Effect.flip(api.ProjectPurge({ id: "p", key: "k6" }, CLAUDE))
			assert.strictEqual(agent.tag, "PeopleOnly")
			const signedOut = yield* Effect.flip(
				api.TaskFile({ task: { id: "b", title: "B" }, key: "k7" }),
			)
			assert.strictEqual(signedOut.tag, "SignedOut")
			const taken = yield* api.BackupTake(undefined, ADA)
			assert.strictEqual(taken.tables["tasks"]?.length, 1)
			assert.strictEqual((yield* Effect.flip(api.BackupTake(undefined, CLAUDE))).tag, "PeopleOnly")
			assert.strictEqual(
				(yield* Effect.flip(api.BackupRestore({ backup: taken }, ADA))).tag,
				"IdTaken",
			)
			const undone = yield* api.Undo({ seq: 2, key: "k8" }, ADA)
			assert.deepStrictEqual(undone, { type: "task", record: "a" })
		}),
	)

	it.effect("given names of its own, the server takes no caller's word under the plain ones", () =>
		Effect.gen(function* () {
			const names = callerHeaders("made-up-by-the-server")
			const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
				Effect.provide(Api.toLayer(Effect.sync(() => handlers(makeBoard(memory()), names)))),
			)
			const spoofed = yield* Effect.flip(api.Join({ name: "Mallory" }, ADA))
			assert.strictEqual(spoofed.tag, "SignedOut")
			yield* api.Join({ name: "Ada" }, { headers: { [names.actor]: "ada@example.com" } })
		}),
	)
})
