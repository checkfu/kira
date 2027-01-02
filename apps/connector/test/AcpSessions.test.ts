import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import { kiraOf } from "../src/Line.ts"
import { FEED_TYPES, make } from "../src/AcpFeed.ts"
import type { AgentOptions, CodeEvent, PlanLimit, SessionState } from "@kira/wire/MachineApi"
import { NodeServices } from "@effect/platform-node"
import * as Clock from "effect/Clock"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { systemError } from "effect/PlatformError"
import * as FileSystem from "effect/FileSystem"
import type { Scope } from "effect/Scope"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	statSync,
	realpathSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it, vi } from "vitest"
import { makeDeliveries } from "../src/Deliveries.ts"
import { makeAcp } from "../src/Acp.ts"
import { BOT_SESSION } from "../src/Agents.ts"
import { forgetKept, readKept, runAcpSession, writeKept, uploadFeed } from "../src/AcpSessions.ts"
import type { SessionKept } from "../src/AcpSessions.ts"

const NEVER_READ =
	"The agent never read this: the conversation was ended or archived while it waited."

// The runner of one agent session, on a real fake agent over real pipes: how a
// session starts (a kept one picked back up, a refused one begun again), how
// the person's words queue, and what the person is told when the agent cannot.

const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))

type Options = Parameters<typeof runAcpSession>[0]

/** What the runner said, gathered: the feed's events in the order they were said, and the states. */
const world = (
	mode: string,
	kept: SessionKept | null = null,
	delay = 500,
	command = `FAKE_ACP_MODE=${mode} FAKE_ACP_DELAY=${delay} bun ${FAKE}`,
) => {
	const events: Array<CodeEvent> = []
	const previews: Array<string | null> = []
	const told: Array<SessionState> = []
	const written: Array<SessionKept> = []
	const offers: Array<AgentOptions> = []
	const limits: Array<ReadonlyArray<PlanLimit>> = []
	const logged: Array<string> = []
	const make = Effect.gen(function* () {
		const acp = yield* makeAcp
		const options: Options = {
			session: "code_t1",
			title: "T",
			command,
			agentName: "fake",
			cwd: process.cwd(),
			prompt: null,
			kept,
			said: (batch) =>
				Effect.sync(() => {
					events.push(...batch)
				}),
			preview: (text) =>
				Effect.sync(() => {
					previews.push(text)
				}),
			previewClear: () =>
				Effect.sync(() => {
					previews.push(null)
				}),
			turnBegins: () => Effect.succeed([]),
			told: (state) =>
				Effect.sync(() => {
					told.push(state)
				}),
			offers: (options) =>
				Effect.sync(() => {
					offers.push(options)
				}),
			limits: (said) =>
				Effect.sync(() => {
					limits.push(said)
				}),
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
	return { events, previews, told, written, offers, limits, logged, make }
}

/** Waits, on the real clock, until the thing is so. */
const until = (check: () => boolean, what: string, takes = 8000) =>
	Effect.gen(function* () {
		const clock = yield* Clock.Clock
		const began = clock.currentTimeMillisUnsafe()
		while (!check()) {
			if (clock.currentTimeMillisUnsafe() - began > takes) {
				return yield* Effect.die(new Error(`never came to be: ${what}`))
			}
			yield* Effect.sleep("20 millis")
		}
	})

const run = <A, E>(
	effect: Effect.Effect<A, E, Scope | ChildProcessSpawner | FileSystem.FileSystem>,
) => Effect.runPromise(Effect.scoped(effect).pipe(Effect.provide(NodeServices.layer)))

describe("a session's files, kept as a turn begins", () => {
	it("a Stop meanwhile ends the turn, and its agent is never asked", () =>
		run(
			Effect.gen(function* () {
				const prompts = join(mkdtempSync(join(tmpdir(), "kira-prompts-")), "prompts")
				const seen = world("ok", null, 500, `FAKE_ACP_PROMPTS=${prompts} bun ${FAKE}`)
				const began: Array<number> = []
				const stop = yield* Deferred.make<Effect.Effect<void>>()
				const runner = yield* runAcpSession({
					...(yield* seen.make),
					turnBegins: (said) =>
						Effect.gen(function* () {
							began.push(said)
							if (began.length === 1) {
								yield* Effect.flatten(Deferred.await(stop))
							}
							return []
						}),
				})
				yield* Deferred.succeed(stop, runner.stop)
				const ends = () => seen.events.filter(({ type }) => type === FEED_TYPES.idle)
				yield* runner.say("first")
				yield* until(() => ends().length === 1, "the stopped turn's end")
				assert.strictEqual(ends()[0]?.text, "cancelled")
				yield* runner.say("second")
				yield* until(() => ends().length === 2, "the next turn's end")
				assert.deepStrictEqual(
					began,
					seen.events.flatMap(({ type, seq }) => (type === FEED_TYPES.userMessage ? [seq] : [])),
				)
				const asked = readFileSync(prompts, "utf8")
				assert.notInclude(asked, "first")
				assert.include(asked, "second")
			}),
		))
})

describe("an agent that goes on after it was asked to stop", () => {
	it(
		"is said to be at work again, until its turn ends",
		() =>
			run(
				Effect.gen(function* () {
					const seen = world("slow", null, 6000)
					const runner = yield* runAcpSession(yield* seen.make)
					yield* runner.say("a long one")
					yield* until(() => seen.told.at(-1) === "working", "the turn")
					const before = seen.told.length
					yield* runner.stop
					yield* until(() => seen.told.length > before, "said again")
					assert.deepStrictEqual(seen.told.slice(before), ["working"])
					yield* until(() => seen.told.at(-1) === "idle", "the turn's end")
					assert.deepStrictEqual(seen.told.slice(before), ["working", "idle"])
				}),
			),
		30_000,
	)
})

describe("what an agent's turn used", () => {
	const using = (how: "within" | "beside", mode = "ok") =>
		world(mode, null, 500, `FAKE_ACP_USAGE=${how} FAKE_ACP_MODE=${mode} bun ${FAKE}`)
	const ends = (events: ReadonlyArray<CodeEvent>) =>
		events.filter((each) => each.type === FEED_TYPES.idle)

	for (const how of ["within", "beside"] as const) {
		it(`is counted once by kind, whichever way it counts what came from the cache (${how})`, () =>
			run(
				Effect.gen(function* () {
					const seen = using(how)
					const runner = yield* runAcpSession(yield* seen.make)
					yield* runner.say("go")
					yield* until(() => ends(seen.events).length === 1, "the turn's end")
					yield* runner.say("again")
					yield* until(() => ends(seen.events).length === 2, "the next turn's end")
					const spent = { input: 70, output: 30, cached: 900, model: "big" }
					assert.deepStrictEqual(
						ends(seen.events).map(({ tokens, spent: by, context }) => ({ tokens, by, context })),
						[
							{ tokens: 1000, by: spent, context: { used: 40_000, size: 200_000 } },
							{ tokens: 1000, by: spent, context: { used: 80_000, size: 200_000 } },
						],
					)
					// and what is used of its plan: asked once at the start; a limit it says nothing of is none
					assert.deepStrictEqual(seen.limits, [
						[
							{
								name: "5-hour limit",
								percent: 62,
								resets: Date.parse("2026-12-24T21:00:00Z"),
								reached: false,
							},
							{ name: "Credits", percent: 25, resets: null, reached: false },
						],
					])
				}),
			))
	}

	it("is nothing for an agent that says nothing of it: no number is made up", () =>
		run(
			Effect.gen(function* () {
				const seen = world("ok")
				const runner = yield* runAcpSession(yield* seen.make)
				yield* runner.say("go")
				yield* until(() => ends(seen.events).length === 1, "the turn's end")
				const [end] = ends(seen.events)
				assert.strictEqual(end?.tokens, 0)
				assert.isUndefined(end?.spent)
				assert.isUndefined(end?.context)
				assert.deepStrictEqual(seen.limits, [])
			}),
		))

	it("says until when its plan has nothing left, where its agent says so", () =>
		run(
			Effect.gen(function* () {
				const seen = using("within", "used-up-until")
				const runner = yield* runAcpSession(yield* seen.make)
				yield* runner.say("go")
				yield* until(() => ends(seen.events).length === 1, "the turn's end")
				const refused = seen.events.find((each) => each.type === FEED_TYPES.error)
				assert.deepStrictEqual(
					[refused?.kind, refused?.resets],
					["plan_limit", Date.parse("2026-12-24T21:00:00Z")],
				)
			}),
		))

	it("says when its plan has nothing left, and goes on once it has", () =>
		run(
			Effect.gen(function* () {
				const seen = using("within", "used-up")
				const runner = yield* runAcpSession(yield* seen.make)
				yield* runner.say("go")
				yield* until(() => ends(seen.events).length === 1, "the turn's end")
				const refused = seen.events.find((each) => each.type === FEED_TYPES.error)
				assert.deepStrictEqual(
					[refused?.kind, refused?.text],
					["plan_limit", "You have reached your limit. It begins again at 9 PM."],
				)
				// it names an hour in its words alone: no time is read out of those
				assert.isUndefined(refused?.resets)
				assert.isTrue(seen.limits.at(-1)?.[0]?.reached)
				assert.strictEqual(seen.told.at(-1), "idle")
				yield* runner.say("go now")
				yield* until(() => ends(seen.events).length === 2, "the turn after")
				assert.strictEqual(ends(seen.events).at(-1)?.tokens, 1000)
			}),
		))
})

describe("how an agent works", () => {
	const modesOf = (options: AgentOptions | undefined) => options?.modes?.current ?? null
	/** An agent that has ways of working, and where it writes each one it is asked for. */
	const withModes = (mode: string, kept: SessionKept | null = null, ways = "1") => {
		const asked = join(realpathSync(mkdtempSync(join(tmpdir(), "kira-modes-"))), "asked")
		writeFileSync(asked, "")
		return {
			...world(
				mode,
				kept,
				500,
				`FAKE_ACP_MODES=${ways} FAKE_ACP_MODE_FILE=${asked} FAKE_ACP_MODE=${mode} bun ${FAKE}`,
			),
			asked: () => readFileSync(asked, "utf8").split("\n").filter(Boolean),
		}
	}

	it("is what its person picks, by the agent's own name, and is said back", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("ok")
				const runner = yield* runAcpSession(yield* seen.make)
				assert.deepStrictEqual(yield* runner.options, {
					modes: {
						current: "edit",
						offered: [
							{ id: "edit", name: "Accept edits" },
							{ id: "plan", name: "Plan", description: "Reads and proposes" },
						],
					},
					options: [],
					commands: [],
				})
				assert.strictEqual(yield* runner.setMode("plan"), "set")
				assert.deepStrictEqual(seen.asked(), ["plan"])
				assert.deepStrictEqual(seen.offers.map(modesOf), ["plan"])
				// one it does not have is the agent's to refuse, and nothing is said to have changed
				assert.strictEqual(yield* runner.setMode("nope"), "refused")
				assert.strictEqual(modesOf(yield* runner.options), "plan")
				assert.strictEqual(seen.written.at(-1)?.mode, "plan")
			}),
		))

	it("is put back when the agent is started again: one that was planning still plans", () =>
		run(
			Effect.gen(function* () {
				const kept = { sessionId: "old", loadSession: true, lastSeq: 4, mode: "plan" }
				const seen = withModes("load", kept)
				const runner = yield* runAcpSession(yield* seen.make)
				assert.deepStrictEqual(seen.asked(), ["plan"])
				assert.strictEqual(modesOf(yield* runner.options), "plan")
			}),
		))

	const PLANNING = { sessionId: "old", loadSession: true, lastSeq: 4, mode: "plan" }

	it("is put back, and kept, though the agent says no ways of working as it loads the session", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("load", PLANNING, "new")
				yield* runAcpSession(yield* seen.make)
				assert.deepStrictEqual(seen.asked(), ["plan"])
				assert.strictEqual(seen.written.at(-1)?.mode, "plan")
			}),
		))

	it("ends the session when the agent can no longer work so, and forgets nothing", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("load", PLANNING, "edit")
				yield* Effect.flip(runAcpSession(yield* seen.make))
				assert.deepStrictEqual(seen.asked(), ["plan"])
				// tried again, it is still one that plans
				assert.deepStrictEqual(
					seen.written.map((each) => each.mode),
					["plan"],
				)
			}),
		))

	it("is how the session that started it works, from its first word", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("ok")
				const runner = yield* runAcpSession({
					...(yield* seen.make),
					begins: { mode: "plan", set: {} },
				})
				assert.deepStrictEqual(seen.asked(), ["plan"])
				assert.strictEqual(modesOf(yield* runner.options), "plan")
				assert.strictEqual(seen.written.at(-1)?.mode, "plan")
			}),
		))

	it("is still so when an earlier try kept only that it failed", () =>
		run(
			Effect.gen(function* () {
				const kept = { sessionId: null, loadSession: false, lastSeq: 1 }
				const seen = withModes("ok", kept)
				yield* runAcpSession({ ...(yield* seen.make), begins: { mode: "plan", set: {} } })
				assert.deepStrictEqual(seen.asked(), ["plan"])
			}),
		))

	it("starts nothing where the agent can't work as the session that started it does", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("ok")
				yield* Effect.flip(
					runAcpSession({ ...(yield* seen.make), begins: { mode: "nope", set: {} } }),
				)
				// why is said, and nothing is kept of a session to go on with
				assert.deepStrictEqual(seen.told, ["ended"])
				assert.isNull(seen.written.at(-1)?.sessionId)
			}),
		))

	it("is said when the agent changes it by itself", () =>
		run(
			Effect.gen(function* () {
				const seen = withModes("leaves-plan")
				const runner = yield* runAcpSession(yield* seen.make)
				yield* runner.setMode("plan")
				yield* runner.say("go on")
				yield* until(() => seen.offers.length === 2, "the change being said")
				assert.deepStrictEqual(seen.offers.map(modesOf), ["plan", "edit"])
				assert.strictEqual(seen.written.at(-1)?.mode, "edit")
			}),
		))

	it("is no choice of an agent that offers none", () =>
		run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* world("ok").make)
				assert.deepStrictEqual(yield* runner.options, {
					modes: null,
					options: [],
					commands: [],
				})
			}),
		))
})

describe("the commands an agent takes", () => {
	it.each([
		["a new session", null],
		["one loaded again", { sessionId: "old", loadSession: true, lastSeq: 4 }],
	])("are said to kira as the agent lists them, in %s", (_name, kept) =>
		run(
			Effect.gen(function* () {
				const seen = world("ok", kept, 500, `FAKE_ACP_COMMANDS=1 FAKE_ACP_MODE=ok bun ${FAKE}`)
				yield* runAcpSession(yield* seen.make)
				yield* until(() => seen.offers.length > 0, "the commands being said")
				assert.deepStrictEqual(seen.offers.at(-1)?.commands, [
					{ name: "compact", description: "Shorten the conversation so far" },
					{ name: "team:review", description: "Review the changes", hint: "[what to look at]" },
				])
			}),
		),
	)
})

describe("what an agent lets its person set", () => {
	const standing = (options: AgentOptions | undefined) =>
		(options?.options ?? []).map((each) => `${each.kind}:${each.current}`)
	const settable = (mode: string, kept: SessionKept | null = null, has = "1") => {
		const asked = join(realpathSync(mkdtempSync(join(tmpdir(), "kira-options-"))), "asked")
		writeFileSync(asked, "")
		return {
			...world(
				mode,
				kept,
				500,
				`FAKE_ACP_OPTIONS=${has} FAKE_ACP_MODE_FILE=${asked} FAKE_ACP_MODE=${mode} bun ${FAKE}`,
			),
			asked: () => readFileSync(asked, "utf8").split("\n").filter(Boolean),
		}
	}
	const SET = {
		sessionId: "old",
		loadSession: true,
		lastSeq: 4,
		set: { effort: "high", model: "large" },
	}

	it("is its model and how hard it thinks, by its own names, and what it takes no choice of is left out", () =>
		run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* settable("ok").make)
				assert.deepStrictEqual((yield* runner.options).options, [
					{
						id: "model",
						name: "Model",
						kind: "model",
						current: "small",
						choices: [
							{ id: "small", name: "Small 5" },
							{ id: "large", name: "Large 5" },
						],
					},
					{
						id: "effort",
						name: "Reasoning effort",
						kind: "effort",
						current: "low",
						choices: [{ id: "low", name: "Low" }],
					},
				])
			}),
		))

	it("is set by its person, said back whole, and refused where the agent has no such value", () =>
		run(
			Effect.gen(function* () {
				const seen = settable("ok")
				const runner = yield* runAcpSession(yield* seen.make)
				assert.strictEqual(yield* runner.setOption("effort", "high"), "refused")
				assert.deepStrictEqual(seen.offers, [])
				assert.strictEqual(yield* runner.setOption("model", "large"), "set")
				assert.strictEqual(yield* runner.setOption("effort", "high"), "set")
				assert.deepStrictEqual(seen.offers.map(standing), [
					["model:large", "effort:low"],
					["model:large", "effort:high"],
				])
				// picking the smaller model moved how hard it thinks too, and that is what is kept
				yield* runner.setOption("model", "small")
				assert.deepStrictEqual(seen.written.at(-1)?.set, { model: "small", effort: "low" })
			}),
		))

	it("holds again when the agent is started again, the model before what hangs on it", () =>
		run(
			Effect.gen(function* () {
				const seen = settable("load", SET)
				const runner = yield* runAcpSession(yield* seen.make)
				assert.deepStrictEqual(seen.asked(), ["model=large", "effort=high"])
				assert.deepStrictEqual(standing(yield* runner.options), ["model:large", "effort:high"])
			}),
		))

	it("still works where the agent no longer has the model it was set to", () =>
		run(
			Effect.gen(function* () {
				const seen = settable("load", SET, "one")
				const runner = yield* runAcpSession(yield* seen.make)
				assert.deepStrictEqual(standing(yield* runner.options), ["model:small", "effort:low"])
			}),
		))

	it("is what the session that started it is set to, or it does not start", () =>
		run(
			Effect.gen(function* () {
				const seen = settable("ok")
				const begins = { set: { effort: "high", model: "large" } }
				const runner = yield* runAcpSession({ ...(yield* seen.make), begins })
				assert.deepStrictEqual(standing(yield* runner.options), ["model:large", "effort:high"])
				yield* Effect.flip(runAcpSession({ ...(yield* settable("ok", null, "one").make), begins }))
			}),
		))

	it("is said when the agent moves it by itself", () =>
		run(
			Effect.gen(function* () {
				const seen = settable("falls-back")
				const runner = yield* runAcpSession(yield* seen.make)
				yield* runner.setOption("model", "large")
				yield* runner.say("go on")
				yield* until(() => seen.offers.length === 2, "the change being said")
				assert.deepStrictEqual(standing(seen.offers.at(-1)), ["model:small", "effort:low"])
				assert.deepStrictEqual(seen.written.at(-1)?.set, { model: "small" })
			}),
		))
})

describe("what a run keeps of a session", () => {
	it("keeps complete private checkpoints through failed writes, cancellation and replacement", () =>
		run(
			Effect.gen(function* () {
				const files = yield* FileSystem.FileSystem
				const root = yield* files.makeTempDirectoryScoped()
				vi.stubEnv("KIRA_CONFIG_DIR", root)
				const old = { sessionId: "old", loadSession: true, lastSeq: 1 }
				const next = { ...old, lastSeq: 2 }
				const dir = join(root, "sessions")
				yield* writeKept("id", old)
				const save = (overrides: Partial<FileSystem.FileSystem>) =>
					writeKept("id", next).pipe(
						Effect.provideService(FileSystem.FileSystem, { ...files, ...overrides }),
					)
				const refused = () =>
					Effect.fail(
						systemError({
							_tag: "PermissionDenied",
							module: "FileSystem",
							method: "writeFileString",
						}),
					)
				for (const failure of [{ writeFileString: refused }, { rename: refused }]) {
					yield* Effect.flip(save(failure))
					assert.deepStrictEqual(yield* readKept("id"), old)
					assert.deepStrictEqual(readdirSync(dir), ["id.json"])
				}
				for (const cancel of [true, false]) {
					const paused = yield* Deferred.make<void>()
					const resume = yield* Deferred.make<void>()
					const writer = yield* Effect.forkScoped(
						save({
							rename: (from, to) =>
								Effect.gen(function* () {
									yield* Deferred.succeed(paused, undefined)
									yield* Deferred.await(resume)
									yield* files.rename(from, to)
								}),
						}),
					)
					yield* Deferred.await(paused)
					assert.deepStrictEqual(yield* readKept("id"), old)
					if (cancel) {
						yield* Fiber.interrupt(writer)
					} else {
						yield* Deferred.succeed(resume, undefined)
						yield* Fiber.join(writer)
					}
					assert.deepStrictEqual(yield* readKept("id"), cancel ? old : next)
					assert.deepStrictEqual(readdirSync(dir), ["id.json"])
				}
				assert.strictEqual(statSync(join(dir, "id.json")).mode & 0o777, 0o600)
				yield* forgetKept("id")
				assert.isNull(yield* readKept("id"))
			}),
		))
	it("is read whole, and a file that cannot be read is none, never a fault", () =>
		run(
			Effect.gen(function* () {
				const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-kept-")))
				vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
				const kept: SessionKept = { sessionId: "agent_s1", loadSession: true, lastSeq: 7 }
				// none yet
				assert.isNull(yield* readKept("code_t1"))
				yield* writeKept("code_t1", kept)
				assert.deepStrictEqual(yield* readKept("code_t1"), kept)
				assert.strictEqual(
					readFileSync(join(root, "config", "sessions", "code_t1.json"), "utf8"),
					`${JSON.stringify(kept)}\n`,
				)
				// half-written, as a run cut off may leave it
				writeFileSync(join(root, "config", "sessions", "code_t2.json"), "{ half")
				assert.isNull(yield* readKept("code_t2"))
				// of another shape, from an older build
				writeFileSync(
					join(root, "config", "sessions", "code_t2.json"),
					'{"sessionId": 5, "loadSession": "yes"}',
				)
				assert.isNull(yield* readKept("code_t2"))
			}),
		))
})

describe("a session's runner", () => {
	it("masks each preview across chunks and clears the completed reply", async () => {
		const seen = world("preview")
		const expected = [
			"Working.",
			" token=[hidden] next ",
			"[hidden] next password=",
			"[hidden] next Bearer ",
			"[hidden] next https://",
			"[hidden]@host/path done",
		]
		await run(
			Effect.gen(function* () {
				const files = yield* FileSystem.FileSystem
				const cwd = yield* files.makeTempDirectoryScoped()
				const runner = yield* runAcpSession({ ...(yield* seen.make), cwd })
				yield* runner.say("go")
				for (let i = 0; i < expected.length; i += 1) {
					yield* until(() => seen.previews.length > i, `preview ${i}`)
					yield* files.writeFileString(join(cwd, `seen-${i}`), "")
				}
				yield* until(() => seen.previews.includes(null), "preview cleared")
				yield* runner.end
			}),
		)
		assert.deepStrictEqual(seen.previews, [
			...expected.map((_, index) => expected.slice(0, index + 1).join("")),
			null,
		])
		assert.deepStrictEqual(
			seen.events.filter((event) => event.type === "agent.message").map((event) => event.text),
			[expected.join("")],
		)
	}, 60_000)

	// SEEN: an agent's last words were missing from its answer, and began its next one
	it("says all of a turn's words in that turn, however close its end came", async () => {
		const seen = world("burst")
		const ends = () => seen.events.filter((event) => event.type === "session.status_idle").length
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* seen.make)
				for (const turn of [1, 2, 3]) {
					yield* runner.say(`turn ${turn}`)
					yield* until(() => ends() === turn && seen.told.at(-1) === "idle", `turn ${turn}'s end`)
				}
				yield* runner.end
			}),
		)
		assert.deepStrictEqual(
			seen.events.flatMap((event) =>
				event.type === "user.message" || event.type === "agent.message" ? [event.text] : [],
			),
			[
				"turn 1",
				"one two three four five",
				"turn 2",
				"one two three four five",
				"turn 3",
				"one two three four five",
			],
		)
	}, 60_000)

	it("says what the person says at once, and the turns go in order", async () => {
		const seen = world("slow", null, 600)
		const took = await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				const clock = yield* Clock.Clock
				const began = clock.currentTimeMillisUnsafe()
				yield* runner.say("one")
				yield* runner.say("two")
				const took = clock.currentTimeMillisUnsafe() - began
				yield* until(
					() => seen.events.filter((each) => each.type === "session.status_idle").length === 2,
					"both turns ended",
				)
				yield* runner.end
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

	it("tells the agent what kira read for the first words and for later ones, and says it under each", async () => {
		const seen = world("slow", null, 100)
		const options = await run(seen.make)
		const first = { name: "KIR-1", title: "Login breaks", text: "It fails." }
		const later = { name: "doc_a", title: "Plan", text: "Friday." }
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({
					...options,
					prompt: "start KIR-1",
					attached: [first],
				})
				yield* runner.say("then doc_a", [later])
				yield* runner.say("and nothing")
				yield* until(
					() => seen.events.filter((each) => each.type === "session.status_idle").length === 3,
					"every turn ended",
				)
				yield* runner.end
			}),
		)
		const opening = seen.events.filter((each) => each.type === "user.message")
		assert.deepStrictEqual(
			opening.map((each) => [each.text, (each.attached ?? []).map((item) => item.name)]),
			[
				["start KIR-1", ["KIR-1"]],
				["then doc_a", ["doc_a"]],
				["and nothing", []],
			],
		)
		// the agent was sent each block ahead of the words, and the text of it is not in the feed
		const heard = seen.events
			.filter((each) => each.type === "agent.message")
			.map((each) => each.text)
		assert.include(heard[0], "It fails.")
		assert.include(heard[1], "Friday.")
		assert.notInclude(heard[2] ?? "", "[From Kira")
		assert.notInclude(JSON.stringify(opening), "It fails.")
	}, 60_000)

	it("an agent that wants its person signed in says so, and the runner fails with it", async () => {
		const seen = world("auth")
		const error = await run(seen.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpRefused")
		assert.include(error.message, "Not signed in")
		const died = seen.events.find((each) => each.type === "session.status_terminated")
		assert.isDefined(died)
		assert.include(died?.text ?? "", "Not signed in")
		assert.include(died?.text ?? "", "Sign in to fake on this machine, then start a new session.")
		assert.strictEqual(seen.told.at(-1), "ended")
	}, 60_000)

	it("releases a live agent after its prompt refusal and publishes one final status", async () => {
		const seen = world("refuse")
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* runner.say("hello")
				yield* until(() => seen.told.includes("ended"), "refusal")
				yield* runner.end
				assert.strictEqual(yield* runner.exited.pipe(Effect.timeout("2 seconds")), "died")
			}),
		)
		assert.deepStrictEqual(seen.told, ["idle", "working", "ended"])
		assert.strictEqual(
			seen.events.filter((each) => each.type === "session.status_terminated").length,
			1,
		)
		assert.include(seen.events.at(-1)?.text ?? "", "Prompt refused")
		assert.isTrue(seen.events.some((each) => each.text.includes("before refusal")))
	})
	// KIR-754: an agent whose command is not on the machine says so, with the one thing to do
	it("an agent whose command is not found says it is not installed, and what to do", async () => {
		const seen = world("missing", null, 500, "kira-no-such-agent-command")
		const error = await run(seen.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpGone")
		const died = seen.events.find((each) => each.type === "session.status_terminated")
		assert.strictEqual(
			died?.text,
			"fake is not installed on this machine: its command was not found. Install it, then start a new session.",
		)
		assert.strictEqual(seen.told.at(-1), "ended")
	}, 60_000)

	// KIR-754: an agent that goes away in the middle of a turn says it stopped and how, never in the protocol's frames
	it("an agent that dies in the middle of a turn says it stopped, with its exit", async () => {
		const seen = world("crash")
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* runner.say("hello")
				yield* until(
					() => seen.events.some((each) => each.type === "session.status_terminated"),
					"the death was said",
				)
			}),
		)
		const died = seen.events.find((each) => each.type === "session.status_terminated")
		assert.strictEqual(died?.text, "The agent stopped (exit 1).")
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

	it("a session picked back up says it is ready for its person, with nothing asked of it", async () => {
		const seen = world("load", { sessionId: "old_session", loadSession: true, lastSeq: 7 })
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* seen.make)
				yield* until(() => seen.told.length > 0, "how it stands was said")
				yield* runner.end
			}),
		)
		assert.strictEqual(seen.told[0], "idle")
	}, 60_000)

	// SEEN: a turn cut by the connector's own end went on "Working" for ever once it was back
	it("a turn cut off as the connector stopped is said to be over when it is back, once", async () => {
		const cut = world("load", null, 500, `FAKE_ACP_MODE=ask bun ${FAKE}`)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* cut.make)
				yield* runner.say("go")
				yield* until(() => cut.told.includes("waiting"), "it asked")
			}),
		)
		const kept = cut.written.at(-1)
		assert.isTrue(kept?.turning)
		const back = world("load", { ...(kept ?? assert.fail("nothing kept")), loadSession: true })
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* back.make)
				yield* until(() => back.told.includes("idle"), "it is ready")
				yield* runner.end
			}),
		)
		assert.deepStrictEqual(
			back.events.map((event) => [event.type, event.text]),
			[["session.status_idle", "interrupted"]],
		)
		assert.isFalse(back.written.at(-1)?.turning)
	}, 60_000)

	// SEEN: seven lines of an answer were read, the connector was stopped or killed, and once it was back
	// the turn said "Stopped" with none of them
	it("what the agent had written of a reply is said once the connector is back, and once only", async () => {
		const cut = world("slow", null, 60_000)
		let killed: SessionKept | undefined
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* cut.make)
				yield* runner.say("a long one")
				// as a connector that is killed leaves it: nothing is written as it ends
				yield* until(() => cut.written.at(-1)?.reply !== undefined, "the reply is written down")
				killed = cut.written.at(-1)
			}),
		)
		const kept = killed ?? assert.fail("nothing kept")
		assert.strictEqual(kept.reply, "heard a long one")
		const startedAgain = async (from: SessionKept, lastSeq?: number) => {
			const back = world("load", { ...from, loadSession: true })
			await run(
				Effect.gen(function* () {
					const runner = yield* runAcpSession({
						...(yield* back.make),
						...(lastSeq === undefined ? {} : { lastSeq }),
					})
					yield* until(() => back.told.includes("idle"), "it is ready")
					yield* runner.end
				}),
			)
			return back
		}
		const back = await startedAgain(kept)
		assert.deepStrictEqual(
			back.events.map((event) => [event.type, event.text]),
			[
				["agent.message", "heard a long one"],
				["session.status_idle", "interrupted"],
			],
		)
		// said, it is not kept for another time
		assert.isUndefined(back.written.at(-1)?.reply)
		// kira heard more than was written down: the reply is there already
		const heard = await startedAgain(kept, (kept.lastSeq ?? 0) + 1)
		assert.deepStrictEqual(
			heard.events.map(({ text }) => text),
			["interrupted"],
		)
	}, 60_000)

	// SEEN: a bot's chat archived at work read "Stopped after 0s" with none of what it had been saying
	it("what the agent had written is said as its session is ended, and not again when it is taken up", async () => {
		const ended = world("slow", null, 60_000)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* ended.make)
				yield* runner.say("a long one")
				yield* until(() => ended.previews.length > 0, "it writes")
				yield* runner.say("one that waits")
				yield* runner.end
				yield* runner.exited
			}),
		)
		assert.deepStrictEqual(
			ended.events
				.filter(({ type }) => type !== "session.status_running")
				.map((event) => [event.type, event.text]),
			[
				["user.message", "a long one"],
				["agent.message", "heard a long one"],
				["session.status_idle", "interrupted"],
				// what waited is said after that end, with an end of its own
				["user.message", "one that waits"],
				["session.error", NEVER_READ],
				["session.status_idle", "interrupted"],
			],
		)
		const kept = ended.written.at(-1) ?? assert.fail("nothing kept")
		assert.isFalse(kept.turning)
		assert.isUndefined(kept.reply)
		assert.isUndefined(kept.waits)
		assert.isUndefined(kept.unbegun)
	}, 60_000)

	it("what kira takes no more is kept, and said when its session is taken up again", async () => {
		const ended = world("slow", null, 60_000)
		let away = false
		await run(
			Effect.gen(function* () {
				const options = yield* ended.make
				const runner = yield* runAcpSession({
					...options,
					said: (events) =>
						away ? Effect.fail({ message: "it is not here now" }) : options.said(events),
				})
				yield* runner.say("a long one")
				yield* until(() => ended.previews.length > 0, "it writes")
				yield* runner.say("one that waits", [
					{ name: "KIR-7", title: "The plan", text: "Its words" },
				])
				away = true
				yield* runner.end
				yield* runner.exited
			}),
		)
		const kept = ended.written.at(-1) ?? assert.fail("nothing kept")
		assert.isTrue(kept.turning)
		assert.strictEqual(kept.reply, "heard a long one")
		assert.isUndefined(kept.waits)
		assert.deepStrictEqual(
			kept.unbegun?.map(({ text }) => text),
			["one that waits"],
		)
		const back = world("load", { ...kept, loadSession: true })
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* back.make)
				yield* until(() => back.told.includes("idle"), "it is ready")
				yield* runner.end
			}),
		)
		// said once, never begun on, and kept no more
		assert.deepStrictEqual(
			back.events
				.filter(({ type }) => type !== "agent.message")
				.map((event) => [event.type, event.text]),
			[
				["session.status_idle", "interrupted"],
				["user.message", "one that waits"],
				["session.error", NEVER_READ],
				["session.status_idle", "interrupted"],
			],
		)
		assert.deepStrictEqual(
			back.events.find(({ type }) => type === "user.message")?.attached?.map(({ name }) => name),
			["KIR-7"],
		)
		assert.isUndefined(back.written.at(-1)?.unbegun)
	}, 60_000)

	// SEEN: put away while its computer was offline, a chat took the end of its turn, and lost what waited
	it("words kira takes no turn on are said not to have begun, and wait on where it takes not that", async () => {
		const putAway = async (takes: boolean) => {
			const seen = world("load")
			await run(
				Effect.gen(function* () {
					const options = yield* seen.make
					const runner = yield* runAcpSession({
						...options,
						said: (events) =>
							events.some(({ text }) => text === "the second") &&
							(!takes || events.some(({ type }) => type === "session.status_running"))
								? Effect.fail({ message: "it was put away" })
								: options.said(events),
					})
					yield* runner.say("the first")
					yield* runner.say("the second")
					yield* runner.exited
				}),
			)
			const kept = seen.written.at(-1)
			return [
				seen.events
					.slice(seen.events.findIndex(({ text }) => text === "the second"))
					.map(({ text }) => text),
				kept?.waits?.map(({ text }) => text),
				kept?.unbegun,
			]
		}
		assert.deepStrictEqual(await putAway(true), [
			["the second", NEVER_READ, "interrupted"],
			undefined,
			undefined,
		])
		assert.deepStrictEqual((await putAway(false)).slice(1), [["the second"], undefined])
	}, 60_000)

	it("words kira keeps and sends again are not kept here too, nor said not to have begun", async () => {
		const seen = world("load")
		await run(
			Effect.gen(function* () {
				const options = yield* seen.make
				const runner = yield* runAcpSession({
					...options,
					said: (events) =>
						events.some(({ type }) => type === "session.status_running")
							? Effect.fail({ message: "it was signed out" })
							: options.said(events),
				})
				yield* runner.say("kept by kira", [], [], {
					id: "one",
					dispatch: Effect.succeed(true),
					refuse: () => Effect.void,
					confirm: Effect.void,
					ended: Effect.void,
					answer: Effect.succeed("no_terminal"),
				})
				yield* runner.exited
			}),
		)
		assert.isFalse(seen.events.some(({ text }) => text === "kept by kira"))
		const kept = seen.written.at(-1)
		assert.isUndefined(kept?.waits)
		assert.isUndefined(kept?.unbegun)
	}, 60_000)

	it("what the agent had written is said too where the agent can't be started again", async () => {
		const back = world(
			"load",
			{ sessionId: "old", loadSession: true, lastSeq: 7, turning: true, reply: "Half of it" },
			500,
			"",
		)
		const error = await run(back.make.pipe(Effect.flatMap(runAcpSession), Effect.flip))
		assert.strictEqual(error._tag, "AcpRefused")
		assert.deepStrictEqual(
			back.events.map(({ type, text }) => (type === "agent.message" ? text : type)),
			["Half of it", "session.status_terminated"],
		)
		assert.isUndefined(back.written.at(-1)?.reply)
	}, 60_000)

	// SEEN: its agent, started again, asked under the number it had asked under before, and a yes
	// pressed late on the old question ran the new command
	it("a yes to what it asked before it was started again is no yes to what it asks now", async () => {
		const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kira-old-yes-")))
		const command = `FAKE_ACP_MODE=load-works bun ${FAKE}`
		const askedBy = (seen: ReturnType<typeof world>) =>
			seen.events.find((event) => event.gate === "asked")?.ask?.id ?? assert.fail("nothing asked")
		const before = world("load-works", null, 500, command)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* before.make), cwd })
				yield* runner.say("Look at the day")
				yield* until(() => before.told.includes("waiting"), "it asked")
			}),
		)
		const kept = before.written.at(-1) ?? assert.fail("nothing kept")
		const now = world("load-works", kept, 500, command)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* now.make), cwd })
				yield* until(() => now.told.includes("idle"), "it is ready")
				yield* runner.say("Look once more")
				yield* until(() => now.told.includes("waiting"), "it asked again")
				assert.isFalse(yield* runner.pick(askedBy(before), "allow_once"))
				assert.isFalse(existsSync(join(cwd, "ran")))
				assert.isTrue(yield* runner.pick(askedBy(now), "allow_once"))
				yield* until(() => now.told.at(-1) === "idle", "it is done")
				yield* runner.end
			}),
		)
		assert.strictEqual(readFileSync(join(cwd, "ran"), "utf8"), "date +%A\n")
	}, 60_000)

	it("one a connector of v0.0.2 kept, which wrote down no turn, is over too where kira heard it was at work", async () => {
		const interrupted = async (wasAtWork: boolean) => {
			const back = world("load", { sessionId: "old_session", loadSession: true, lastSeq: 7 })
			await run(
				Effect.gen(function* () {
					const runner = yield* runAcpSession({ ...(yield* back.make), wasAtWork })
					yield* until(() => back.told.includes("idle"), "it is ready")
					yield* runner.end
				}),
			)
			return back.events.filter(({ text }) => text === "interrupted").length
		}
		assert.strictEqual(await interrupted(true), 1)
		assert.strictEqual(await interrupted(false), 0)
	}, 60_000)

	it("words that waited as the connector stopped, and were said to be sent, are sent once it is back", async () => {
		const cut = world("load", null, 500, `FAKE_ACP_MODE=ask bun ${FAKE}`)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* cut.make)
				yield* runner.say("go")
				yield* until(() => cut.told.includes("waiting"), "it asked")
				assert.isTrue(yield* runner.say("and then this"))
				// written down before it was answered for
				assert.deepStrictEqual(
					cut.written.at(-1)?.waits?.map(({ text }) => text),
					["and then this"],
				)
			}),
		)
		const kept = cut.written.at(-1) ?? assert.fail("nothing kept")
		const back = world("load", { ...kept, loadSession: true })
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession(yield* back.make)
				yield* until(() => back.told.includes("idle"), "the turn they began is over")
				yield* runner.end
			}),
		)
		// what was cut off is not begun again; what waited behind it is, once
		assert.deepStrictEqual(
			back.events
				.filter((event) => event.type === "user.message" || event.text === "interrupted")
				.map((event) => event.text),
			["interrupted", "and then this"],
		)
		assert.strictEqual(back.told[0], "working")
		assert.isUndefined(back.written.at(-1)?.waits)
	}, 60_000)

	it("the words a session was started with are sent though the connector stopped before its first turn", async () => {
		const cut = world("load")
		await run(
			Effect.gen(function* () {
				yield* runAcpSession({ ...(yield* cut.make), prompt: "the first words" })
			}),
		)
		// as it was first written down: the agent's session is known, and no turn has begun
		const kept = cut.written[0] ?? assert.fail("nothing kept")
		assert.isString(kept.sessionId)
		const back = world("load", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* back.make), prompt: "the first words" })
				yield* until(() => back.told.includes("idle"), "its first turn is over")
				yield* runner.end
			}),
		)
		assert.lengthOf(
			back.events.filter((event) => event.text === "the first words"),
			1,
		)
	}, 60_000)

	it("one whose agent can't be run at all is over, with why, and keeps what waited", async () => {
		const waits = [{ text: "and then this", attached: [] }]
		const kept: SessionKept = {
			sessionId: "old",
			loadSession: true,
			lastSeq: 4,
			turning: true,
			set: { model: "large" },
			waits,
		}
		const seen = world("load", kept)
		await run(
			Effect.gen(function* () {
				yield* Effect.flip(
					runAcpSession({ ...(yield* seen.make), cwd: join(tmpdir(), "kira-no-such-folder") }),
				)
			}),
		)
		// said once: left as it was, kira would have it started again at each look
		assert.deepStrictEqual(seen.told, ["ended"])
		assert.isTrue(seen.events.some(({ text }) => text.includes("could not be started")))
		assert.deepStrictEqual(seen.written.at(-1), {
			sessionId: "old",
			loadSession: true,
			set: { model: "large" },
			waits,
			lastSeq: 5,
		})
	}, 60_000)

	it("a kept session the agent will not load is begun again", async () => {
		const kept: SessionKept = { sessionId: "old_session", loadSession: true, lastSeq: 7 }
		const seen = world("load-refuse", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* seen.make), lastSeq: 10 })
				yield* runner.say("hello")
				yield* until(
					() => seen.events.some((each) => each.type === "session.status_idle"),
					"the turn ended",
				)
				yield* runner.end
			}),
		)
		// the feed went on from where the last run stopped
		assert.strictEqual(seen.events[0]?.seq, 11)
		assert.strictEqual(seen.written.at(-1)?.sessionId, "fake_session_1")
		// KIR-745: and the conversation says the agent started over, before anything else
		assert.strictEqual(seen.events[0]?.type, "session.started_over")
	}, 60_000)

	it("a conversation had before is opened with all that was said in it, once, and goes on from there", async () => {
		const asked = { conversation: "one" }
		const first = world("load-history")
		const kinds = (events: ReadonlyArray<CodeEvent>) =>
			events.map(({ type, text }) => (text === "" ? type : `${type}: ${text}`))
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* first.make), ...asked })
				assert.deepStrictEqual(kinds(first.events), [
					"user.message: Fix the login",
					"session.status_running",
					"agent.message: Looking.",
					"agent.tool_use: Read login.ts",
					"agent.tool_result",
					"agent.message: Fixed.",
					"session.status_idle: end_turn",
					"user.message: Now the tests",
					"session.status_running",
					"agent.message: Done.",
					"session.status_idle: end_turn",
					"session.from_before",
				])
				assert.deepStrictEqual(
					first.events.map(({ seq }) => seq),
					first.events.map((_, at) => at + 1),
				)
				assert.strictEqual(first.written.at(-1)?.sessionId, "one")
				yield* runner.say("And the docs")
				yield* until(
					() => first.events.filter(({ type }) => type === "session.status_idle").length === 3,
					"the next turn ended",
				)
				yield* runner.end
			}),
		)
		// started again with what was kept, nothing of it is said a second time
		const again = world("load-history", first.written.at(-1) ?? null)
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* again.make), ...asked })
				assert.isFalse(again.events.some(({ type }) => type === "session.from_before"))
				yield* runner.end
			}),
		)
		// cut off before anything was kept: said again from the first place, which kira has already
		const cut = world("load-history")
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({ ...(yield* cut.make), ...asked, lastSeq: 5 })
				assert.strictEqual(cut.events[0]?.seq, 1)
				assert.strictEqual(cut.written.at(-1)?.lastSeq, 12)
				yield* runner.end
			}),
		)
	}, 60_000)

	it("a bot's session reads none of its person's settings, begun, loaded after a restart or opened again", async () => {
		const told = join(mkdtempSync(join(tmpdir(), "kira-bot-session-")), "told")
		const command = `FAKE_ACP_MODE=load FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 FAKE_ACP_META=${told} bun ${FAKE}`
		const kept: SessionKept = {
			sessionId: "old_session",
			loadSession: true,
			lastSeq: 7,
			mode: "default",
		}
		const begun = world("load", null, 500, command)
		const loaded = world("load", kept, 500, command)
		const opened = world("load", null, 500, command)
		const bot = {
			about: "You are Scout.",
			tools: Effect.succeed({
				name: "kira_bot",
				url: "https://door.example/bot/mcp",
				key: "kbt_1",
			}),
		}
		await run(
			Effect.gen(function* () {
				for (const options of [
					{ ...(yield* begun.make), ...bot },
					{ ...(yield* loaded.make), ...bot },
					{ ...(yield* opened.make), ...bot, conversation: "one" },
				]) {
					const runner = yield* runAcpSession(options)
					yield* runner.end
				}
			}),
		)
		const each = JSON.stringify(BOT_SESSION)
		assert.deepStrictEqual(readFileSync(told, "utf8").trim().split("\n"), [each, each, each])

		// one that may pass over those words opens no session at all
		const old = world("load", null, 500, `FAKE_ACP_VERSION=0.4.1 ${command}`)
		await run(
			Effect.gen(function* () {
				const exit = yield* Effect.exit(runAcpSession({ ...(yield* old.make), ...bot }))
				assert.strictEqual(exit._tag, "Failure")
			}),
		)
		assert.include(old.events.at(-1)?.text ?? "", "too old to run a bot")
		assert.strictEqual(readFileSync(told, "utf8").trim().split("\n").length, 3)
	}, 60_000)

	it("a bot whose agent begins in another way than asking first is told nothing before it is put back", async () => {
		const said = join(mkdtempSync(join(tmpdir(), "kira-bot-asks-first-")), "said")
		// the ways it is asked for and the words it is given, in one file, in the order they came
		const command = `FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 FAKE_ACP_MODE_FILE=${said} FAKE_ACP_PROMPTS=${said} bun ${FAKE}`
		const seen = world("ok", null, 500, command)
		const turns = () => seen.events.filter(({ type }) => type === "session.status_idle").length
		await run(
			Effect.gen(function* () {
				const runner = yield* runAcpSession({
					...(yield* seen.make),
					about: "You are Scout.",
					prompt: "Begin",
					tools: Effect.succeed({
						name: "kira_bot",
						url: "https://door.example/bot/mcp",
						key: "kbt_1",
					}),
				})
				yield* until(() => turns() === 1, "its first turn was over")
				yield* runner.say("Go on")
				yield* until(() => turns() === 2, "its second turn was over")
				yield* runner.end
			}),
		)
		// once as it opens, and once ahead of each turn
		assert.deepStrictEqual(
			readFileSync(said, "utf8")
				.trim()
				.split("\n")
				.map((line) => (line.startsWith("[") ? "words" : line)),
			["default", "default", "words", "default", "words"],
		)
	}, 60_000)

	it("a conversation the agent will not open ends the session, and no other is begun in its place", async () => {
		const seen = world("load-refuse")
		await run(
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					Effect.flatMap(seen.make, (options) =>
						runAcpSession({ ...options, conversation: "one" }),
					),
				)
				assert.strictEqual(exit._tag, "Failure")
			}),
		)
		assert.deepStrictEqual(seen.told, ["ended"])
		assert.match(seen.events.at(-1)?.text ?? "", /could not open that conversation again/u)
	}, 60_000)

	it("says why it ended after a conversation from before, past what kira has of it", async () => {
		const seen = world("load-history")
		await run(
			Effect.flip(
				Effect.flatMap(seen.make, (options) =>
					runAcpSession({
						...options,
						conversation: "one",
						begins: { mode: "nope", set: {} },
					}),
				),
			),
		)
		assert.strictEqual(seen.events.at(-1)?.type, "session.status_terminated")
		// kira lets go of what comes at a place it has already
		assert.deepStrictEqual(
			seen.events.map(({ seq }) => seq),
			seen.events.map((_, at) => at + 1),
		)
	}, 60_000)

	const twoAsks = Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const path = join(yield* files.makeTempDirectoryScoped(), "answers")
		const seen = world(
			"two-asks",
			null,
			500,
			`FAKE_ACP_MODE=two-asks FAKE_ACP_REPLIES=${path} bun ${FAKE}`,
		)
		const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
		yield* runner.say("start")
		const cards = () => seen.events.filter((event) => event.gate === "asked")
		yield* until(() => cards().length === 2, "both asks")
		const ids = cards().map((event) => event.ask?.id ?? "")
		return { seen, runner, ids, replies: () => readFileSync(path, "utf8").trim().split("\n") }
	})
	for (const reverse of [false, true]) {
		it(`keeps both approvals addressable in ${reverse ? "reverse" : "arrival"} order`, async () => {
			await run(
				Effect.gen(function* () {
					const { seen, runner, ids, replies } = yield* twoAsks
					assert.notStrictEqual(ids[0], ids[1])
					const first = reverse ? 1 : 0
					const second = 1 - first
					const answer = (which: number) =>
						runner.pick(ids[which] ?? "", which === 0 ? "allow_once" : "reject_once")
					assert.strictEqual(yield* runner.say("Allow once"), false)
					assert.isFalse(yield* runner.pick("stale", null))
					assert.isFalse(yield* runner.pick(ids[first] ?? "", "unavailable"))
					assert.isFalse(seen.events.some((event) => event.type === "user.tool_confirmation"))
					assert.isTrue(yield* answer(first))
					assert.isFalse(yield* answer(first))
					assert.strictEqual(seen.told.at(-1), "waiting")
					const deliver = yield* makeDeliveries
					assert.strictEqual(
						yield* deliver("s", "id", (attempt) =>
							Effect.map(runner.say("Allow once", [], [], attempt), (result) =>
								result === "asks" ? "asks" : "failed",
							),
						),
						"asks",
					)
					yield* answer(second)
					yield* until(() => seen.told.at(-1) === "idle", "both replies received")
					yield* answer(second)
					assert.deepStrictEqual(
						seen.events
							.filter((event) => event.type === "user.tool_confirmation")
							.map((event) => [event.toolId, event.gate]),
						[first, second].map((index) => [`call_${index}`, index === 0 ? "allowed" : "denied"]),
					)
					const expected = ['[1,"allow_once"]', '["1","reject_once"]']
					assert.deepStrictEqual(replies(), reverse ? expected.toReversed() : expected)
					assert.lengthOf(
						seen.events.filter((event) => event.text === "end_turn"),
						1,
					)
					yield* runner.end
				}),
			)
		}, 60_000)
	}
	for (const end of [false, true]) {
		it(`clears both approvals on ${end ? "End" : "Stop"} and ignores late picks`, async () => {
			await run(
				Effect.gen(function* () {
					const { seen, runner, ids, replies } = yield* twoAsks
					yield* end ? runner.end : runner.stop
					yield* runner.pick(ids[0] ?? "", "allow_once")
					assert.deepStrictEqual(
						seen.events
							.filter((event) => event.type === "user.tool_confirmation")
							.map((event) => [event.toolId, event.gate]),
						[
							["call_0", "denied"],
							["call_1", "denied"],
						],
					)
					if (!end) {
						yield* until(() => seen.told.at(-1) === "idle", "cancelled")
						assert.deepStrictEqual(replies(), ['[1,"cancelled"]', '["1","cancelled"]'])
						assert.isTrue(yield* runner.say("next"))
						yield* until(
							() => seen.told.filter((state) => state === "idle").length === 2,
							"next prompt finished",
						)
						yield* runner.end
					}
				}),
			)
		}, 60_000)
	}
	it("a message is known to have come once the agent is at work on it, long before it is done", async () => {
		const seen = world("slow", null, 20_000)
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* until(() => seen.told.at(-1) === "idle", "ready")
				const deliver = yield* makeDeliveries
				const came = yield* deliver("s", "id", (attempt) =>
					Effect.andThen(runner.say("a long one", [], [], attempt), attempt.answer),
				).pipe(Effect.timeout("3 seconds"))
				assert.strictEqual(came, "sent")
				yield* runner.end
			}),
		)
	}, 60_000)
	it("words are not given to the agent while what is kept of the session can't be written, and are said to be so", async () => {
		const prompts = join(mkdtempSync(join(tmpdir(), "kira-prompts-")), "prompts")
		const seen = world("ok", null, 500, `FAKE_ACP_PROMPTS=${prompts} bun ${FAKE}`)
		let writes = Number.POSITIVE_INFINITY
		await run(
			Effect.gen(function* () {
				const made = yield* seen.make
				const runner = yield* runAcpSession({
					...made,
					keptWrite: (kept) =>
						Effect.suspend(() => {
							writes -= 1
							return writes < 0
								? Effect.fail(
										systemError({
											_tag: "Unknown",
											module: "FileSystem",
											method: "writeFile",
											cause: Object.assign(new Error("no space left"), { code: "ENOSPC" }),
										}),
									)
								: made.keptWrite(kept)
						}),
				})
				yield* until(() => seen.told.at(-1) === "idle", "ready")
				const deliver = yield* makeDeliveries
				const named = deliver("s", "say_1", (attempt) =>
					Effect.gen(function* () {
						const came = yield* runner.say("named", [], [], attempt)
						return typeof came === "object" ? came : yield* attempt.answer
					}),
				)
				const full = {
					_tag: "NotGiven",
					why: "Its machine's disk is full, so this was not given to the agent. Free some space there, then send it again.",
				} as const
				const said = () => seen.events.filter(({ type }) => type === FEED_TYPES.userMessage)
				writes = 0
				assert.deepStrictEqual(yield* named, full)
				assert.deepStrictEqual(yield* runner.say("unnamed"), full)
				assert.lengthOf(said(), 0)
				// full only once the words were shown: that is said under them
				writes = 2
				assert.deepStrictEqual(yield* named, full)
				assert.lengthOf(said(), 1)
				yield* until(() => seen.events.some(({ text }) => text === full.why), "said under them")
				yield* until(() => seen.told.at(-1) === "idle", "at rest")
				assert.isFalse(existsSync(prompts))
				// there is room again: the same message goes, once
				writes = Number.POSITIVE_INFINITY
				assert.strictEqual(yield* named, "sent")
				yield* until(() => existsSync(prompts), "the agent was asked")
				assert.include(readFileSync(prompts, "utf8"), "named")
				yield* runner.end
			}),
		)
	}, 60_000)

	it("a message taken before the connector was started again is answered for, and begins no second turn", async () => {
		const first = world("ok")
		await run(
			Effect.gen(function* () {
				const runner = yield* first.make.pipe(Effect.flatMap(runAcpSession))
				yield* until(() => first.told.at(-1) === "idle", "ready")
				const deliver = yield* makeDeliveries
				yield* deliver("s", "say_1", (attempt) =>
					Effect.andThen(runner.say("once", [], [], attempt), attempt.answer),
				)
				yield* until(() => first.events.some(({ text }) => text === "end_turn"), "its turn")
			}),
		)
		const kept = first.written.at(-1) ?? null
		assert.deepStrictEqual(
			kept?.begun?.map(({ id }) => id),
			["say_1"],
		)

		const again = world("load", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* again.make.pipe(Effect.flatMap(runAcpSession))
				yield* until(() => again.told.at(-1) === "idle", "ready again")
				// nothing it held in memory is left
				const deliver = yield* makeDeliveries
				const say = (id: string, text: string) =>
					deliver("s", id, (attempt) =>
						Effect.andThen(runner.say(text, [], [], attempt), attempt.answer),
					)
				assert.strictEqual(yield* say("say_1", "once"), "sent")
				assert.strictEqual(yield* say("say_2", "and this"), "sent")
				yield* runner.end
			}),
		)
		assert.deepStrictEqual(
			again.events.filter(({ type }) => type === "user.message").map(({ text }) => text),
			["and this"],
		)
		assert.deepStrictEqual(
			again.written.at(-1)?.begun?.map(({ id }) => id),
			["say_1", "say_2"],
		)
	}, 60_000)
	it("an ask that comes while the session loads is still said", async () => {
		const kept: SessionKept = { sessionId: "old_session", loadSession: true, lastSeq: null }
		const seen = world("load-ask", kept)
		await run(
			Effect.gen(function* () {
				const runner = yield* seen.make.pipe(Effect.flatMap(runAcpSession))
				yield* until(() => seen.events.some((each) => each.gate === "asked"), "the ask was said")
				yield* runner.end
			}),
		)
		assert.include(seen.told, "waiting")
		// it loaded: nothing says the agent started over
		assert.isFalse(seen.events.some((each) => each.type === "session.started_over"))
	}, 60_000)
})
it("stops at a refused upload without checkpointing the refused turn", async () => {
	const seen = world("ok")
	let calls = 0
	await run(
		Effect.gen(function* () {
			const options = yield* seen.make
			const runner = yield* runAcpSession({
				...options,
				said: () =>
					Effect.suspend(() => {
						calls += 1
						return Effect.fail({ message: "kira answered 403" })
					}),
			})
			yield* runner.say("hello")
			assert.strictEqual(yield* runner.exited.pipe(Effect.timeout("2 seconds")), "died")
		}),
	)
	// the turn, then that it never began
	assert.strictEqual(calls, 2)
	assert.strictEqual(seen.written.at(-1)?.lastSeq, 0)
	assert.include(seen.logged.join(" "), "403")
	assert.deepStrictEqual(seen.told, ["idle", "ended"])
})

it("sends ordered chunks through the machine client and checkpoints only the accepted prefix", async () => {
	const door = "https://door.example"
	const session = 's"🎉'
	const sizes: Array<number> = []
	const client = kiraOf(
		{
			door,
			current: Effect.succeed({
				door,
				client: "test",
				access: "test",
				refresh: null,
				expires: 1000,
			}),
		},
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.sync(() => {
					if (request.body._tag !== "Uint8Array") {
						throw new Error("Expected a JSON body")
					}
					sizes.push(request.body.body.byteLength)
					return HttpClientResponse.fromWeb(request, Response.json({}))
				}),
			),
		),
	)
	const feed = make({ id: session, seq: 1 })
	const events = Array.from({ length: 501 }, () => feed.running())
	const big = { ...feed.running(), text: "🎉".repeat(600_000) }
	const all = [...events, big, { ...big, seq: 503 }, { ...big, seq: 504, text: big.text.repeat(2) }]
	const acknowledged: Array<number> = []
	const result = await Effect.runPromise(
		Effect.flip(
			uploadFeed(
				session,
				all,
				(chunk) => client.said?.(session, chunk) ?? Effect.die("missing feed"),
				(seq) =>
					Effect.sync(() => {
						acknowledged.push(seq)
					}),
			),
		),
	)
	assert.include(result.message, "504")
	assert.deepStrictEqual(acknowledged, [500, 502, 503])
	assert.strictEqual(sizes.length, 3)
	for (const size of sizes) {
		assert.isAtMost(size, 4_000_000)
	}
})

it("keeps only the acknowledged prefix when a later chunk is refused", async () => {
	for (const count of [499, 500, 501]) {
		const feed = make({ seq: 1, id: "s" })
		const sizes: Array<number> = []
		const saved: Array<number> = []
		const sent = await Effect.runPromise(
			Effect.result(
				uploadFeed(
					"s",
					Array.from({ length: count }, () => feed.running()),
					(chunk) =>
						Effect.suspend(() => {
							sizes.push(chunk.length)
							return sizes.length === 2 ? Effect.fail({ message: "refused" }) : Effect.void
						}),
					(seq) =>
						Effect.sync(() => {
							saved.push(seq)
						}),
				),
			),
		)
		assert.deepStrictEqual(sizes, count === 501 ? [500, 1] : [count])
		assert.deepStrictEqual(saved, [Math.min(count, 500)])
		assert.strictEqual(sent._tag, count === 501 ? "Failure" : "Success")
	}
})
