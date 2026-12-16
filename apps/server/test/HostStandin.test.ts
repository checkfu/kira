import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { drifted, matched, startStandin } from "../tools/host-standin.ts"
import { makeCheckfu } from "../src/Checkfu.ts"
import type { BotOnHost } from "../src/Checkfu.ts"

// The stand-in agent service (tools/host-standin.ts) is for looking at pages on a dev stage, never deployed.
// It is kept in step with Kira's own client and the service's contract here: Kira's client makes a bot on
// it, starts a chat, is held for a yes, answers it, and no reply the stand-in gave was one the contract of
// `@checkfu/sdk` would not read (it says so in `drifted`).

const BOT: BotOnHost = {
	kiraId: `agent_${"a".repeat(32)}`,
	name: "Max",
	instructions: "",
	model: null,
	person: "Ada",
	again: null,
}

describe("the stand-in agent service", () => {
	it("makes a bot, speaks with it, holds a call for a yes and goes on once it is answered", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		try {
			await Effect.gen(function* () {
				const checkfu = yield* makeCheckfu({
					url: `http://localhost:${port}`,
					key: Redacted.make("made-up"),
				})
				const made = yield* checkfu.makeBot(BOT, "https://door.standin.example", "kbt_test")
				assert.match(made.agent, /^agent_/u)
				const session = yield* checkfu.startChat({
					kiraId: "chat_00000001",
					attempt: "kira-chat-chat_00000001",
					agent: made.agent,
					vault: made.vault,
					title: "Test",
					text: "ask: list the folder",
				})
				// it rests on its person's yes, with the call it wants named
				yield* Effect.sleep("1200 millis")
				const held = yield* checkfu.asks(session)
				assert.strictEqual(held.length, 1)
				assert.strictEqual(held[0]?.tool, "bash")
				yield* checkfu.confirm(session, held[0]?.id ?? "", true, null)
				yield* Effect.sleep("1500 millis")
				assert.deepStrictEqual(yield* checkfu.asks(session), [])
				const latest = yield* checkfu.latest(session)
				assert.strictEqual(latest?.turn, "ready")
				assert.include(latest?.said ?? "", "notes.txt")
			}).pipe(Effect.runPromise)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
		// the routes Kira's client used were read against the contract
		for (const route of ["POST /v1/agents", "POST /v1/sessions", "GET /v1/models"]) {
			assert.isTrue(
				[...matched].some((each) => each.startsWith(route.split(" ")[0] ?? "")),
				route,
			)
		}
	})

	it("makes, changes, runs and archives an automation, each reply one the contract reads", async () => {
		const server = await startStandin(0)
		const address = server.address()
		const port = typeof address === "object" && address !== null ? address.port : 0
		const call = async (method: string, path: string, body: unknown = {}) => {
			const answered = await fetch(`http://localhost:${port}${path}`, {
				method,
				headers: { "content-type": "application/json" },
				body: method === "GET" ? null : JSON.stringify(body),
			})
			const read: unknown = await answered.json()
			const id =
				typeof read === "object" && read !== null && "id" in read && typeof read.id === "string"
					? read.id
					: undefined
			return { status: answered.status, json: { id } }
		}
		try {
			const made = await call("POST", "/v1/automations", {
				name: "Morning",
				metadata: { kira_automation: "a1" },
			})
			assert.strictEqual(made.status, 200)
			const id = made.json.id ?? ""
			assert.strictEqual(
				(await call("POST", `/v1/automations/${id}`, { name: "Mornings" })).status,
				200,
			)
			const run = await call("POST", `/v1/automations/${id}/run_with_input`, { input: {} })
			assert.strictEqual(run.status, 200)
			const seen = await call("GET", `/v1/automation_runs/${run.json.id ?? ""}`)
			assert.strictEqual(seen.status, 200)
			assert.strictEqual((await call("POST", `/v1/automations/${id}/archive`)).status, 200)
			assert.strictEqual((await call("GET", "/v1/automations/nothing")).status, 404)
		} finally {
			server.close()
		}
		assert.deepStrictEqual(drifted, [])
	})
})
