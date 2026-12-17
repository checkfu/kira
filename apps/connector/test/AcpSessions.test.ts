import type { CodeEvent, SessionState } from "@kira/wire/MachineApi"
import { NodeServices } from "@effect/platform-node"
import { Effect } from "effect"
import type { Scope } from "effect/Scope"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "vitest"
import { makeAcp } from "../src/Acp.ts"
import { runAcpSession, type SessionKept } from "../src/AcpSessions.ts"

// The runner of one agent session, on a real fake agent over real pipes: how a
// session starts (a kept one picked back up, a refused one begun again), how
// the person's words queue, and what the person is told when the agent cannot.

const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))

type Options = Parameters<typeof runAcpSession>[0]

/** What the runner said, gathered: the feed's events in the order they were said, and the states. */
const world = (mode: string, kept: SessionKept | null = null, delay = 500) => {
	const events: Array<CodeEvent> = []
	const told: Array<SessionState> = []
	const written: Array<SessionKept> = []
	const logged: Array<string> = []
	const make = Effect.gen(function* () {
		const acp = yield* makeAcp
		const options: Options = {
			session: "code_t1",
			title: "T",
			command: `FAKE_ACP_MODE=${mode} FAKE_ACP_DELAY=${delay} bun ${FAKE}`,
			agentName: "fake",
			cwd: process.cwd(),
			prompt: null,
			kept,
			said: (batch) =>
				Effect.sync(() => {
					events.push(...batch)
				}),
			preview: () => Effect.void,
			previewClear: () => Effect.void,
			told: (state) =>
				Effect.sync(() => {
					told.push(state)
				}),
			keptRead: () => Effect.succeed(kept),
			keptWrite: (value) =>
				Effect.sync(() => {
					written.push(value)
				}),
			log: (line) =>
				Effect.sync(() => {
					logged.push(line)
				}),
			run: acp,
		}
		return options
	})
	return { events, told, written, logged, make }
}

/** Waits, on the real clock, until the thing is so. */
const until = (check: () => boolean, what: string, takes = 8000) =>
	Effect.gen(function* () {
		const began = Date.now()
		while (!check()) {
			if (Date.now() - began > takes) {
				return yield* Effect.die(new Error(`never came to be: ${what}`))
			}
			yield* Effect.sleep("20 millis")
		}
	})

const run = <A, E>(effect: Effect.Effect<A, E, Scope | ChildProcessSpawner>) =>
	Effect.runPromise(Effect.scoped(effect).pipe(Effect.provide(NodeServices.layer)))

describe("a session's runner", () => {
	it("says what the person says at once, and the turns go in order", async () => {
		const seen = world("slow", null, 600)
		const took = await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				const began = Date.now()
				yield* runner.say("one")
				yield* runner.say("two")
				const took = Date.now() - began
				yield* until(
					() => seen.events.filter((each) => each.type === "session.status_idle").length === 2,
					"both turns ended",
				)
				yield* runner.end()
				return took
			}),
		)
		// "sent" is the machine's word that it has the words, not that the turn is over
		assert.isBelow(took, 300)
		const said = seen.events
			.filter((each) => each.type === "user.message" || each.type === "agent.message")
			.map((each) => `${each.type}:${each.text}`)
		assert.deepStrictEqual(said, [
			"user.message:one",
			"agent.message:heard one",
			"user.message:two",
			"agent.message:heard two",
		])
		const seqs = seen.events.map((each) => each.seq)
		assert.deepStrictEqual(
			seqs,
			seqs.toSorted((a, b) => a - b),
		)
		assert.strictEqual(new Set(seqs).size, seqs.length)
	}, 60_000)

	it("an agent that wants its person signed in says so, and the runner fails with it", async () => {
		const seen = world("auth")
		const error = await run(seen.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpRefused")
		assert.include(error.message, "Not signed in")
		const died = seen.events.find((each) => each.type === "session.status_terminated")
		assert.isDefined(died)
		assert.include(died?.text ?? "", "Not signed in")
		assert.strictEqual(seen.told.at(-1), "ended")
	}, 60_000)

	it("an agent that dies while it opens a session says so", async () => {
		const seen = world("new-crash")
		const error = await run(seen.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpGone")
		const died = seen.events.find((each) => each.type === "session.status_terminated")
		assert.isDefined(died)
		assert.strictEqual(seen.told.at(-1), "ended")
	}, 60_000)

	it("an agent that gives no session id is a failure, not an empty id", async () => {
		const seen = world("new-empty")
		const error = await run(seen.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpRefused")
		assert.isDefined(seen.events.find((each) => each.type === "session.status_terminated"))
		assert.strictEqual(seen.told.at(-1), "ended")
	}, 60_000)

	it("a kept session the agent will not load is begun again", async () => {
		const kept: SessionKept = { sessionId: "old_session", loadSession: true, lastSeq: 7 }
		const seen = world("load-refuse", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* runner.say("hello")
				yield* until(
					() => seen.events.some((each) => each.type === "session.status_idle"),
					"the turn ended",
				)
				yield* runner.end()
			}),
		)
		// the feed went on from where the last run stopped
		assert.isAbove(seen.events[0]?.seq ?? 0, 7)
		assert.strictEqual(seen.written.at(-1)?.sessionId, "fake_session_1")
	}, 60_000)

	it("an ask that comes while the session loads is still said", async () => {
		const kept: SessionKept = { sessionId: "old_session", loadSession: true, lastSeq: null }
		const seen = world("load-ask", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* until(() => seen.events.some((each) => each.gate === "asked"), "the ask was said")
				yield* runner.end()
			}),
		)
		assert.include(seen.told, "waiting")
	}, 60_000)
})
