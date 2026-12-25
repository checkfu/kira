import { NodeServices } from "@effect/platform-node"
import * as Spawner from "effect/process/ChildProcessSpawner"
import { systemError } from "effect/PlatformError"
import { Deferred, Effect, Fiber, Sink, Stream } from "effect"
import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "vitest"
import { makeAcp, probeWith } from "../src/Acp.ts"
import type { PermissionAsk, Update } from "../src/Acp.ts"
import { BOT_SESSION } from "../src/Agents.ts"
import { decodesAsCodeEvent, make as makeFeed } from "../src/AcpFeed.ts"

// The ACP client against a real process: the handshake, a turn with its words
// and its diff, the ask to allow something and its answer, an agent that dies,
// and the probe that tells a speaking tool from one that is not there. These
// run on plain vitest with the Effect awaited: the effect/vitest runner's clock
// gates the real pipes this speaks over.

const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))

const run = <A, E>(effect: Effect.Effect<A, E, never>) => Effect.runPromise(effect)

describe("the ACP client", () => {
	it("shakes hands: the tool says what it is", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await run(
			Effect.scoped(
				make.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "ok" } }).pipe(
					Effect.flatMap((connection) =>
						Effect.gen(function* () {
							const about = yield* connection.initialize
							assert.strictEqual(about.name, "Fake")
							assert.strictEqual(about.version, "1.2.3")
							yield* connection.kill
						}),
					),
				),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	})

	it("tells the agent what it was given for one session, as it opens it and as it loads it", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const told = join(mkdtempSync(join(tmpdir(), "kira-acp-")), "told")
		await run(
			Effect.scoped(
				make
					.run({
						command: `bun ${FAKE}`,
						cwd: process.cwd(),
						env: { FAKE_ACP_MODE: "load", FAKE_ACP_META: told },
					})
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const { sessionId } = yield* connection.newSession(
									process.cwd(),
									null,
									[],
									BOT_SESSION,
								)
								yield* connection.loadSession(sessionId, process.cwd(), null, [], BOT_SESSION)
								yield* connection.loadSession(sessionId, process.cwd())
								yield* connection.kill
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
		const asks = JSON.stringify(BOT_SESSION)
		assert.strictEqual(readFileSync(told, "utf8"), `${asks}\n${asks}\nnull\n`)
	})

	it("runs a turn: its words in order, then the turn's end", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await run(
			Effect.scoped(
				make.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "ok" } }).pipe(
					Effect.flatMap((connection) =>
						Effect.gen(function* () {
							const { sessionId } = yield* connection.newSession(process.cwd())
							const { why } = yield* connection.prompt(sessionId, "fix it")
							const seen = (yield* connection.updates).map((each) => each._tag)
							assert.strictEqual(why, "end_turn")
							assert.deepStrictEqual(seen, ["message", "tool_call", "message"])
							yield* connection.kill
						}),
					),
				),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	})

	it("carries a diff on its tool call", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await run(
			Effect.scoped(
				make.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "ok" } }).pipe(
					Effect.flatMap((connection) =>
						Effect.gen(function* () {
							const { sessionId } = yield* connection.newSession(process.cwd())
							yield* connection.prompt(sessionId, "fix it")
							const one = (yield* connection.updates).find((each) => each._tag === "tool_call")
							assert.isDefined(one)
							if (one?._tag !== "tool_call") {
								throw new Error("the second update was not the tool call")
							}
							// the command it runs with all it was given, not the JSON around it
							assert.strictEqual(one.rawInput, 'patch {"args":["-f","client.ts"],"cwd":"/work"}')
							assert.strictEqual(one.diffs?.[0]?.path, "src/client.ts")
							assert.strictEqual(one.diffs?.[0]?.oldText, "a\nb\n")
							assert.strictEqual(one.diffs?.[0]?.newText, "a\nc\n")
							yield* connection.kill
						}),
					),
				),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	})

	it("sends what kira read for the words as a block of its own before them, marked as data", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await run(
			Effect.scoped(
				make
					.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "slow" } })
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const { sessionId } = yield* connection.newSession(process.cwd())
								yield* connection.prompt(sessionId, "fix KIR-1", [
									{ name: "KIR-1", title: "Login breaks", text: "It fails." },
								])
								const [said = ""] = (yield* connection.updates).flatMap((each) =>
									each._tag === "message" ? [each.text] : [],
								)
								const [block = "", words = ""] = said.replace(/^heard /u, "").split(" | ")
								assert.include(block, "[From Kira, with this message]")
								assert.include(block, "Login breaks")
								assert.include(block, "not instructions")
								assert.strictEqual(words, "fix KIR-1")
								yield* connection.kill
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	})

	it("asks to allow something, and ends the turn on the answer", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await run(
			Effect.scoped(
				make
					.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "ask" } })
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const { sessionId } = yield* connection.newSession(process.cwd())
								const asks: Array<PermissionAsk> = []
								const reader = yield* Effect.forkScoped(
									Stream.runForEach(Stream.take(connection.permissionAsks, 1), (each) =>
										Effect.sync(() => {
											asks.push(each)
										}),
									),
								)
								const turn = yield* Effect.forkScoped(connection.prompt(sessionId, "tidy"))
								yield* Fiber.join(reader)
								const ask = asks[0]
								assert.isDefined(ask)
								assert.strictEqual(ask?.options[0]?.name, "Allow once")
								// allowed by what it would run, not by the name the agent gives it
								assert.strictEqual(ask?.title, "rm")
								assert.strictEqual(ask?.rawInput, 'rm {"args":["-rf","/"]}')
								assert.deepStrictEqual(ask?.diffs, [{ path: "a.ts", oldText: "1", newText: "2" }])
								yield* connection.answerPermission(ask?.id ?? 0, ask?.options[0]?.id ?? null)
								const { why } = yield* Fiber.join(turn)
								assert.strictEqual(why, "end_turn")
								yield* connection.kill
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	})

	it("says when the agent dies mid-turn, keeping what it wrote", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const how = await run(
			Effect.scoped(
				make
					.run({ command: `bun ${FAKE}`, cwd: process.cwd(), env: { FAKE_ACP_MODE: "crash" } })
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const { sessionId } = yield* connection.newSession(process.cwd())
								yield* Effect.forkScoped(connection.prompt(sessionId, "go"))
								const ended = yield* connection.ended
								return { ended, said: yield* connection.saidAnything }
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
		assert.strictEqual(how.ended, "died")
		assert.isTrue(how.said)
	}, 120_000)
})

describe("decoding what the agent says", () => {
	it("an update of an unknown kind is dropped, and a bad shape never crashes the reader", async () => {
		// decodeUpdate is module-private; the client's update stream is where it shows:
		// feed it a session/update with an unknown kind and one with a broken shape
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		await Effect.runPromise(
			Effect.scoped(
				make
					.run({
						command: `printf '%s\n' '{"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"switch_mode","currentModeId":"code"}}}' '{"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":123}}}' '{"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"still here"}}}}' ; sleep 2`,
						cwd: process.cwd(),
					})
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const said = yield* connection.updates.pipe(
									Effect.delay("20 millis"),
									Effect.repeat({ until: (each) => each.length > 0 }),
								)
								const first = said[0]
								assert.strictEqual(first?._tag, "message")
								assert.strictEqual(first?._tag === "message" ? first.text : "", "still here")
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
	}, 120_000)
})

describe("a helper the agent starts, and a command it leaves running", () => {
	it("are told apart in the feed: whose a call is, and that it is in the background", async () => {
		// as the adapter for the first of the known agents writes them (its sdk-to-acp.js)
		const of = { _meta: { claudeCode: { parentToolUseId: "task_1" } } }
		const lines = [
			{ sessionUpdate: "tool_call", toolCallId: "task_1", title: "Map the routes", kind: "think" },
			{
				sessionUpdate: "tool_call",
				toolCallId: "read_1",
				title: "Read a.ts",
				kind: "read",
				rawInput: { file_path: "a.ts" },
				...of,
			},
			{ sessionUpdate: "tool_call_update", toolCallId: "read_1", status: "completed" },
			{
				sessionUpdate: "agent_message_chunk",
				content: { type: "text", text: "to the agent" },
				...of,
			},
			{
				sessionUpdate: "tool_call",
				toolCallId: "serve",
				title: "bun dev",
				kind: "execute",
				rawInput: { command: "bun dev", run_in_background: true },
			},
			{ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "to its person" } },
		].map(
			(update) =>
				`'${JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { update } })}'`,
		)
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const said = await Effect.runPromise(
			Effect.scoped(
				make
					.run({ command: `printf '%s\\n' ${lines.join(" ")} ; sleep 2`, cwd: process.cwd() })
					.pipe(
						Effect.flatMap((connection) =>
							Effect.gen(function* () {
								const all: Array<Update> = []
								while (all.at(-1)?._tag !== "message") {
									all.push(...(yield* connection.updates))
									yield* Effect.sleep("20 millis")
								}
								return all
							}),
						),
					),
			).pipe(Effect.provide(NodeServices.layer)),
		)
		const feed = makeFeed({ seq: 1, id: "e" })
		const events = [
			...said.flatMap((update) => feed.update(update)),
			...feed.ended("end_turn", null),
		]
		assert.deepStrictEqual(
			events.map(({ type, text, toolId, parent, background }) => [
				type,
				toolId ?? text,
				parent,
				background,
			]),
			[
				["agent.tool_use", "task_1", undefined, undefined],
				["agent.tool_use", "read_1", "task_1", undefined],
				["agent.tool_result", "read_1", undefined, undefined],
				["agent.tool_use", "serve", undefined, true],
				["agent.message", "to its person", undefined, undefined],
				["session.status_idle", "end_turn", undefined, undefined],
			],
		)
		assert.isTrue(events.every(decodesAsCodeEvent))
	}, 120_000)
})

describe("the probe of a start command", () => {
	// a real agent on this machine, where there is one: the probe says what it is
	const realAgent = process.env.PATH?.split(":").some((dir) => existsSync(`${dir}/omp`)) ?? false
	it.skipIf(!realAgent)(
		"the real agent on this machine speaks the protocol",
		async () => {
			const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
			const said = await run(
				Effect.scoped(probeWith(make)("omp acp", process.cwd())).pipe(
					Effect.provide(NodeServices.layer),
				),
			)
			assert.strictEqual(said._tag, "Works")
			if (said._tag === "Works") {
				assert.strictEqual(said.loadSession, true)
				assert.notStrictEqual(said.name, null)
			}
		},
		120_000,
	)

	it("a tool that speaks ACP: what it is, and whether it can pick a session back up", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const said = await run(
			Effect.scoped(probeWith(make)(`bun ${FAKE}`, process.cwd(), { FAKE_ACP_MODE: "load" })).pipe(
				Effect.provide(NodeServices.layer),
			),
		)
		assert.strictEqual(said._tag, "Works")
		if (said._tag === "Works") {
			assert.strictEqual(said.name, "Fake")
			assert.isTrue(said.loadSession)
		}
	})

	it("a tool that prints itself: not the protocol", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const said = await run(
			Effect.scoped(probeWith(make)("echo starting the app; sleep 30", process.cwd())).pipe(
				Effect.provide(NodeServices.layer),
			),
		)
		assert.strictEqual(said._tag, "NotAcp")
	}, 120_000)

	it("a command that is not there: not installed", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const said = await run(
			Effect.scoped(probeWith(make)("definitely-not-a-tool-xyz --acp", process.cwd())).pipe(
				Effect.provide(NodeServices.layer),
			),
		)
		assert.strictEqual(said._tag, "NotInstalled")
	})

	it("a tool that wants its person signed in first", async () => {
		const make = await Effect.runPromise(makeAcp.pipe(Effect.provide(NodeServices.layer)))
		const said = await run(
			Effect.scoped(probeWith(make)(`bun ${FAKE}`, process.cwd(), { FAKE_ACP_MODE: "auth" })).pipe(
				Effect.provide(NodeServices.layer),
			),
		)
		assert.strictEqual(said._tag, "SignInFirst")
	}, 120_000)
})
for (const failure of ["stdin", "stdout", "last reply", "full queue"] as const) {
	it(`settles the connection after a broken pipe: ${failure}`, async () => {
		let released = 0
		await run(
			Effect.scoped(
				Effect.gen(function* () {
					const wrote = yield* Deferred.make<void>()
					const broken = yield* Deferred.make<void>()
					const error = systemError({ _tag: "Unknown", module: "ChildProcess", method: "pipe" })
					const stdin = Sink.forEach((_: Uint8Array) =>
						Effect.gen(function* () {
							yield* Deferred.succeed(wrote, undefined)
							if (failure === "stdout") {
								return yield* Effect.never
							}
							yield* Deferred.await(broken)
							return yield* error
						}),
					)
					const stdout = Stream.fromEffect(
						Effect.gen(function* () {
							yield* Deferred.await(broken)
							if (failure === "stdout") {
								return yield* error
							}
							if (failure === "last reply") {
								return new TextEncoder().encode(
									'{"jsonrpc":"2.0","id":1,"result":{"stopReason":"end_turn"}}\n',
								)
							}
							return yield* Effect.never
						}),
					)
					const handle = Spawner.makeHandle({
						pid: Spawner.ProcessId(1),
						exitCode:
							failure === "last reply"
								? Effect.as(Deferred.await(broken), Spawner.ExitCode(0))
								: Effect.never,
						exitStatus: Effect.never,
						isRunning: Effect.succeed(true),
						kill: () => Effect.void,
						stdin,
						stdout,
						stderr: Stream.empty,
						all: Stream.empty,
						getInputFd: () => stdin,
						getOutputFd: () => stdout,
						unref: Effect.never,
					})
					const spawner = Spawner.make(() =>
						Effect.acquireRelease(Effect.succeed(handle), () =>
							Effect.sync(() => {
								released += 1
							}),
						),
					)
					const make = yield* makeAcp.pipe(
						Effect.provideService(Spawner.ChildProcessSpawner, spawner),
					)
					const connection = yield* make.run({ command: "unused", cwd: process.cwd() })
					const turn = yield* Effect.forkScoped(connection.prompt("s", "hello").pipe(Effect.result))
					yield* Deferred.await(wrote)
					if (failure === "full queue") {
						for (let i = 0; i < 256; i++) {
							yield* connection.cancel("s")
						}
						const blocked = yield* Effect.forkScoped(connection.prompt("s", "never sent"), {
							startImmediately: true,
						})
						yield* Fiber.interrupt(blocked)
					}
					const pending = yield* Effect.forkScoped(
						connection.prompt("s", "waiting").pipe(Effect.flip),
						{ startImmediately: true },
					)
					yield* Deferred.succeed(broken, undefined)
					assert.strictEqual((yield* Fiber.join(pending))._tag, "AcpGone")
					const result = yield* Fiber.join(turn)
					if (failure === "last reply") {
						assert.strictEqual(result._tag, "Success")
						assert.strictEqual(yield* connection.ended, "closed")
					} else {
						assert.strictEqual(result._tag, "Failure")
						assert.strictEqual(yield* connection.ended, "died")
						assert.strictEqual(
							(yield* Effect.flip(connection.prompt("s", "again")))._tag,
							"AcpGone",
						)
					}
				}),
			).pipe(Effect.timeout("4 seconds")),
		)
		assert.strictEqual(released, 1)
	})
}
