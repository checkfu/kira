import { NodeServices } from "@effect/platform-node"
import { Effect, Fiber, Stream } from "effect"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, it } from "vitest"
import { assert } from "vitest"
import { makeAcp } from "../src/Acp.ts"
import { make as makeFeed } from "../src/AcpFeed.ts"

// The thin slice, end to end: a real child process speaking the protocol, the
// client speaking with it, the feed mapping, and the events a session's page
// will store. The chat view reads these as it reads a hosted session's; that
// last step is proven where the view lives (apps/app, same event lists).

const HERE = dirname(fileURLToPath(import.meta.url))
const FAKE = join(HERE, "fakeAgent.ts")

describe("a session on a fake agent, end to end", () => {
	it("the turn becomes the feed's events, each in its own place", async () => {
		const acp = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const events = await Effect.runPromise(
			Effect.scoped(
				acp.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "ok" } }).pipe(
					Effect.flatMap((connection) =>
						Effect.gen(function* () {
							const about = yield* connection.initialize
							assert.strictEqual(about.name, "Fake")
							const feed = makeFeed({ seq: 1, id: "code_x" })
							const sessionId = yield* connection.newSession(process.cwd())
							const said = [feed.userSaid("fix it"), feed.running()]
							// the fake says three things in its turn: the reader stops with them
							const reader = yield* Effect.forkScoped(
								Stream.runForEach(Stream.take(connection.updates, 3), (update) =>
									Effect.sync(() => {
										for (const event of feed.update(update)) {
											said.push(event)
										}
									}),
								),
							)
							const why = yield* connection.prompt(sessionId, "fix it")
							yield* Fiber.join(reader)
							said.push(...feed.ended(why, 0))
							yield* connection.kill
							return said
						}),
					),
				),
			).pipe(Effect.provide(NodeServices.layer)),
		)
		// one turn, said once: the person's words, the agent's one reply over its
		// chunks, the call and its result, and the turn's end
		const types = events.map((each) => each.type)
		assert.deepStrictEqual(types, [
			"user.message",
			"session.status_running",
			"agent.message",
			"agent.tool_use",
			"agent.tool_result",
			"agent.message",
			"session.status_idle",
		])
		// every event in a place of its own, counted in order
		const seqs = events.map((each) => each.seq)
		assert.deepStrictEqual(seqs, [1, 2, 3, 4, 5, 6, 7])
		assert.strictEqual(new Set(events.map((each) => each.id)).size, events.length)
		// the diff rode on the call
		const call = events.find((each) => each.type === "agent.tool_use")
		assert.strictEqual(call?.change?.path, "src/client.ts")
	}, 120000)
})
