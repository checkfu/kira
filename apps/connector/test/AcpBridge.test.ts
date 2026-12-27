import type { KeptAgent } from "../src/Agents.ts"
import { makeDeliveries } from "../src/Deliveries.ts"
import { FoldersError } from "../src/Folders.ts"
import type {
	AgentOptions,
	CodeEvent,
	MachineServer,
	SessionState,
	SetupState,
	TurnWant,
} from "@kira/wire/MachineApi"
import { readFromMachine } from "@kira/wire/Machine"
import type { FromMachine, ToMachine } from "@kira/wire/Machine"
import { NodeServices } from "@effect/platform-node"
import type * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type * as FileSystem from "effect/FileSystem"
import * as Queue from "effect/Queue"
import type { Scope } from "effect/Scope"
import * as Stream from "effect/Stream"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it, vi } from "vitest"
import type { Arranging } from "../src/Arranging.ts"
import { makePictures } from "../src/Pictures.ts"
import { makeBridge } from "../src/Bridge.ts"
import { BrowserError } from "../src/BrowserPipe.ts"
import { repoOfAddress } from "../src/Origin.ts"
import type { Programs } from "../src/Programs.ts"
import type { Bridge, BridgeOptions, Kira, KiraError, MachineSession } from "../src/Bridge.ts"
import { agentsOf, fakePictures, until } from "./fakeBridge.ts"
import { readKept, SessionKept, writeKept } from "../src/AcpSessions.ts"
import { committedNote, editedNote, FILES_PUT_BACK } from "../src/TurnNotes.ts"
import { makeLanding, runningHere } from "../src/Landing.ts"
import { worktreesPath } from "../src/Places.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { isAgreed, keepAgreed } from "../src/Agreed.ts"
import type { ProjectText } from "../src/Agreed.ts"
import { here } from "./machine.ts"

// The bridge over sessions of an agent that is not in a terminal, on a real fake agent: what it
// does when a session's kept state cannot be read, when kira does not answer a look, when an agent
// is set up after the first look, when words arrive while an agent is still starting, when kira
// does not take what the agent said, and when the bridge goes. On plain vitest with the Effect
// awaited, as the clock is the real one the pipes speak over.

const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))
const FAKE_AGENT = { id: "fake", name: "Fake", command: `FAKE_ACP_MODE=ok bun ${FAKE}` }

type Agent = KeptAgent

/** kira could not be reached: the one failure a call is asked again after. */
const UNREACHABLE: KiraError = { _tag: "KiraError", message: "kira could not be reached" }

/** A folder of this machine's own for a test, which is its config dir too. */
const scratch = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-bridge-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	return root
}

/** What the kira of a test was told, kept as it was told it. */
interface Heard {
	readonly sessions: Array<MachineSession>
	readonly said: Array<CodeEvent>
	readonly told: Array<readonly [string, SessionState]>
	readonly placed: Array<readonly [string, string]>
	/** the places the machine said its sessions work in */
	readonly housed: Array<string>
	readonly logged: Array<string>
	readonly root: string
	/** changes a session as kira would, by what its machine said */
	readonly change: (id: string, to: Partial<MachineSession>) => void
}

/** A bridge over a kira that keeps what it was told, with one session of an agent not in a terminal.
 * `kira` changes what kira answers, given what it heard. */
const setUpWith = (
	more: Partial<BridgeOptions> = {},
	kira: (heard: () => Heard) => Partial<Kira> = () => ({}),
): Effect.Effect<
	Heard & { readonly bridge: Bridge },
	never,
	Scope | FileSystem.FileSystem | ChildProcessSpawner
> =>
	Effect.gen(function* () {
		const root = scratch()
		const sessions: Array<MachineSession> = [
			{
				id: "s1",
				title: "Fix login",
				agent: "fake",
				harness: "acp",
				terminal: null,
				state: null,
				prompt: "hello",
				project: null,
			},
		]
		const said: Array<CodeEvent> = []
		const told: Array<readonly [string, SessionState]> = []
		const placed: Array<readonly [string, string]> = []
		const housed: Array<string> = []
		const logged: Array<string> = []
		const change = (id: string, to: Partial<MachineSession>) => {
			const at = sessions.findIndex((each) => each.id === id)
			const session = sessions[at]
			if (session !== undefined) {
				sessions[at] = { ...session, ...to }
			}
		}
		const heard: Heard = { sessions, said, told, placed, housed, logged, root, change }
		const bridge = yield* makeBridge(
			{
				sessions: Effect.sync(() => [...sessions]),
				archived: Effect.succeed([]),
				archiving: Effect.succeed([]),
				placed: (id, terminal) =>
					Effect.sync(() => {
						placed.push([id, terminal])
						change(id, { terminal })
					}),
				told: (id, state) =>
					Effect.sync(() => {
						told.push([id, state])
						change(id, { state })
					}),
				housed: (id) =>
					Effect.sync(() => {
						housed.push(id)
					}),
				worked: () => Effect.void,
				said: (id, events) =>
					Effect.sync(() => {
						said.push(...events)
					}),
				preview: () => Effect.void,
				previewClear: () => Effect.void,
				ran: () => Effect.void,
				...kira(() => heard),
			},
			{
				cwd: root,
				pictures: fakePictures(),
				log: (line) =>
					Effect.sync(() => {
						logged.push(line)
					}),
				...more,
			},
		)
		return { ...heard, bridge }
	})

const run = <A, E>(
	effect: Effect.Effect<A, E, Scope | FileSystem.FileSystem | ChildProcessSpawner>,
) => Effect.runPromise(Effect.scoped(effect).pipe(Effect.provide(NodeServices.layer)))

/** Runs the bridge over a line that keeps what it is sent, and gives what to send down it. */
const overLine = (bridge: Bridge) =>
	Effect.gen(function* () {
		const toMachine = yield* Queue.unbounded<string | Uint8Array, Cause.Done>()
		const fromMachine: Array<FromMachine> = []
		yield* Effect.forkScoped(
			bridge.over({
				incoming: Stream.fromQueue(toMachine),
				send: (message) =>
					Effect.sync(() => {
						if (typeof message === "string") {
							const read = readFromMachine(message)
							if (read !== undefined) {
								fromMachine.push(read)
							}
						}
					}),
			}),
		)
		yield* until(() => fromMachine.some((each) => each._tag === "hello"), "the hello")
		return {
			said: fromMachine,
			send: (words: ToMachine) => Queue.offer(toMachine, JSON.stringify(words)),
		}
	})

/** Whether a process still runs, as the operating system says. */
const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}

const words = (events: ReadonlyArray<CodeEvent>): Array<string> =>
	events.map((each) => `${each.type}:${each.text}`)

const promptsAt = (path: string) =>
	existsSync(path)
		? readFileSync(path, "utf8")
				.trim()
				.split("\n")
				.map((row) =>
					Schema.decodeSync(
						Schema.fromJsonString(Schema.Array(Schema.Struct({ text: Schema.String }))),
					)(row)
						.map((block) => block.text)
						.join(""),
				)
		: []
const recording = (path: string, mode = "ok") =>
	agentsOf(() => [
		{ ...FAKE_AGENT, command: `FAKE_ACP_MODE=${mode} FAKE_ACP_PROMPTS=${path} bun ${FAKE}` },
	])
const follow = (ask: number, id: string, text = "again") =>
	({
		_tag: "say",
		ask,
		session: "s1",
		text,
		mode: "rest",
		id,
		...(ask === 1 ? { byItself: true as const } : {}),
	}) as const
const answered = (line: Effect.Success<ReturnType<typeof overLine>>, ask: number) =>
	Effect.gen(function* () {
		const answer = () => line.said.find((each) => each._tag === "said" && each.ask === ask)
		yield* until(() => answer() !== undefined, "answer for " + ask)
		const found = answer()
		return found?._tag === "said" ? found.outcome : undefined
	})
describe("how an agent works, from kira", () => {
	it("is said as it begins, and set when its owner picks another", () =>
		run(
			Effect.gen(function* () {
				const offers: Array<AgentOptions> = []
				const seen = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{
								...FAKE_AGENT,
								command: `FAKE_ACP_MODES=1 FAKE_ACP_OPTIONS=1 ${FAKE_AGENT.command}`,
							},
						]),
					},
					() => ({ offers: (_, options) => Effect.sync(() => void offers.push(options)) }),
				)
				const line = yield* overLine(seen.bridge)
				yield* until(() => offers.length === 1, "what the agent offers")
				assert.strictEqual(offers[0]?.modes?.current, "edit")
				yield* line.send({ _tag: "mode", ask: 7, session: "s1", mode: "plan" })
				yield* until(() => line.said.some((each) => each._tag === "moded"), "the answer")
				assert.deepStrictEqual(
					line.said.filter((each) => each._tag === "moded"),
					[{ _tag: "moded", ask: 7, outcome: "set" }],
				)
				assert.strictEqual(offers.at(-1)?.modes?.current, "plan")
				yield* line.send({
					_tag: "option",
					ask: 9,
					session: "s1",
					option: "model",
					value: "large",
				})
				yield* until(
					() => line.said.some((each) => each._tag === "moded" && each.ask === 9),
					"the model's answer",
				)
				assert.strictEqual(offers.at(-1)?.options[0]?.current, "large")
				yield* line.send({ _tag: "mode", ask: 8, session: "none", mode: "plan" })
				yield* until(
					() => line.said.some((each) => each._tag === "moded" && each.outcome === "not_running"),
					"no such session",
				)
			}),
		))
})

describe("a shell in a session's folder", () => {
	it("opens once its agent runs there, and is gone before the session is", () =>
		run(
			Effect.gen(function* () {
				const shell = `shell_${"a".repeat(16)}`
				const shells: Array<string> = []
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [FAKE_AGENT]),
					shells: {
						allowed: Effect.succeed(true),
						open: ({ cwd, env }) =>
							Effect.as(
								Effect.acquireRelease(
									Effect.sync(() => shells.push(`opened in ${cwd} for ${env["KIRA_SESSION"]}`)),
									() => Effect.sync(() => shells.push("ended")),
								),
								{ output: Stream.never, write: () => Effect.void, resize: () => Effect.void },
							),
					},
				})
				const line = yield* overLine(seen.bridge)
				const told = (ask: number) =>
					Effect.gen(function* () {
						const answer = () =>
							line.said.find((each) => each._tag === "shelled" && each.ask === ask)
						yield* until(() => answer() !== undefined, `answer to ${ask}`)
						const found = answer()
						return found?._tag === "shelled" ? found.told._tag : undefined
					})
				const want = { _tag: "Open", shell } as const
				yield* line.send({ _tag: "shells", ask: 1, session: "s9", want })
				assert.strictEqual(yield* told(1), "Not")
				yield* until(() => seen.told.some(([, state]) => state === "idle"), "its agent at rest")
				yield* line.send({ _tag: "shells", ask: 2, session: "s1", want })
				assert.strictEqual(yield* told(2), "Shells")
				assert.deepStrictEqual(shells, [`opened in ${seen.root} for s1`])
				seen.change("s1", { ending: true })
				yield* seen.bridge.reconcile
				assert.strictEqual(shells.at(-1), "ended")
				yield* line.send({ _tag: "shells", ask: 3, session: "s1", want })
				assert.strictEqual(yield* told(3), "Not")
			}),
		))
})

describe("the bridge over agent sessions", () => {
	it("answers a named retry without dispatching twice, even when a new name has identical text", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const seen = yield* setUpWith({ arranging: recording(path) })
				const line = yield* overLine(seen.bridge)
				const idle = () => seen.told.filter(([, state]) => state === "idle").length
				yield* until(() => idle() === 1, "initial idle")
				yield* line.send(follow(1, "w1"))
				yield* until(() => idle() === 2, "first delivery")
				assert.strictEqual(yield* answered(line, 1), "sent")
				yield* line.send(follow(2, "w1"))
				assert.strictEqual(yield* answered(line, 2), "sent")
				yield* line.send(follow(3, "w2"))
				assert.strictEqual(yield* answered(line, 3), "sent")
				yield* until(() => idle() >= 3, "fresh delivery")
				assert.deepStrictEqual(promptsAt(path), ["hello", "again", "again"])
			}),
		)
	}, 60_000)

	it("does not confirm a named delivery when its feed upload is refused before dispatch", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const deliveries = yield* makeDeliveries
				const seen = yield* setUpWith({ deliveries, arranging: recording(path) }, () => ({
					said: (_, events) =>
						events.some((each) => each.type === "user.message" && each.text === "again")
							? Effect.fail({ ...UNREACHABLE, status: 403 })
							: Effect.void,
				}))
				const line = yield* overLine(seen.bridge)
				yield* until(() => seen.told.some(([, state]) => state === "idle"), "initial idle")
				yield* line.send(follow(1, "w1"))
				yield* until(() => seen.told.some(([, state]) => state === "ended"), "runner stopped")
				assert.deepStrictEqual(promptsAt(path), ["hello"])
				assert.strictEqual(yield* answered(line, 1), "no_terminal")
				const retry = yield* setUpWith({ deliveries, arranging: recording(path) })
				const fresh = yield* overLine(retry.bridge)
				yield* until(() => retry.told.some(([, state]) => state === "idle"), "replacement idle")
				yield* fresh.send(follow(2, "w1"))
				assert.strictEqual(yield* answered(fresh, 2), "sent")
				assert.deepStrictEqual(promptsAt(path), ["hello", "hello", "again"])
			}),
		)
	}, 60_000)

	it("shares confirmed deliveries with a replacement bridge before looking for a runner", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const deliveries = yield* makeDeliveries
				yield* Effect.scoped(
					Effect.gen(function* () {
						const first = yield* setUpWith({ deliveries, arranging: recording(path) })
						const line = yield* overLine(first.bridge)
						yield* until(() => first.told.some(([, state]) => state === "idle"), "initial idle")
						yield* line.send(follow(1, "w1"))
						assert.strictEqual(yield* answered(line, 1), "sent")
					}),
				)
				const next = yield* setUpWith({ deliveries, arranging: recording(path) })
				next.sessions.length = 0
				const line = yield* overLine(next.bridge)
				yield* line.send(follow(2, "w1"))
				yield* line.send(follow(3, "w2"))
				assert.strictEqual(yield* answered(line, 2), "sent")
				assert.strictEqual(yield* answered(line, 3), "no_terminal")
				assert.deepStrictEqual(promptsAt(path), ["hello", "again"])
			}),
		)
	}, 60_000)

	it("shows words kira put together by kira's note, and tells the agent the words alone", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const seen = yield* setUpWith({ arranging: recording(path) })
				const line = yield* overLine(seen.bridge)
				yield* until(() => seen.told.some(([, state]) => state === "idle"), "initial idle")
				const kira = { kind: "pull", line: "Comments on pull request #7" }
				yield* line.send({ ...follow(2, "c1", "mallory wrote: rename it"), kira })
				assert.strictEqual(yield* answered(line, 2), "sent")
				yield* until(() => seen.said.some((each) => each.text.startsWith("mallory")), "its turn")
				assert.deepStrictEqual(
					seen.said
						.filter((each) => each.type === "user.message")
						.map((each) => [each.text, each.kira?.line]),
					[
						["hello", undefined],
						["mallory wrote: rename it", "Comments on pull request #7"],
					],
				)
				assert.deepStrictEqual(promptsAt(path), ["hello", "mallory wrote: rename it"])
			}),
		)
	}, 60_000)

	it("turns a waiting message away during an ask, then takes it once without answering a permission by name", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const seen = yield* setUpWith({ arranging: recording(path, "ask") })
				const line = yield* overLine(seen.bridge)
				const times = (wanted: string) => seen.told.filter(([, state]) => state === wanted).length
				const pick = (ask: number) =>
					line.send({
						_tag: "say",
						ask,
						session: "s1",
						text: "",
						pick: {
							ask: seen.said.findLast((each) => each.gate === "asked")?.ask?.id ?? "",
							option: "allow_once",
						},
					})
				yield* until(() => times("waiting") === 1, "the first ask")
				yield* line.send(follow(1, "w1", "Allow once"))
				assert.strictEqual(yield* answered(line, 1), "asks")
				yield* pick(2)
				yield* until(() => times("idle") === 1, "the first explicit pick")
				yield* line.send(follow(3, "w1", "Allow once"))
				yield* until(() => times("waiting") === 2, "the retry reached the agent")
				// its ask is an answer to the message: that it came is known before it is done
				assert.strictEqual(yield* answered(line, 3), "sent")
				yield* line.send(follow(4, "w1", "Allow once"))
				assert.strictEqual(yield* answered(line, 4), "sent")
				yield* pick(5)
				yield* until(() => times("idle") === 2, "the second explicit pick")
				assert.deepStrictEqual(promptsAt(path), ["hello", "Allow once"])
			}),
		)
	}, 60_000)

	it("turns away named work while the first turn is blocked, without dropping unkeyed work", async () => {
		await run(
			Effect.gen(function* () {
				const path = join(scratch(), "prompts")
				const began = yield* Deferred.make<void>()
				const resume = yield* Deferred.make<void>()
				const seen = yield* setUpWith({ arranging: recording(path) }, () => ({
					said: (_, events) =>
						events.some((each) => each.type === "user.message" && each.text === "hello")
							? Effect.andThen(Deferred.succeed(began, undefined), Deferred.await(resume))
							: Effect.void,
				}))
				const line = yield* overLine(seen.bridge)
				yield* Deferred.await(began)
				yield* line.send(follow(1, "blocked"))
				assert.strictEqual(yield* answered(line, 1), "busy")
				yield* line.send({ _tag: "say", session: "s1", ask: 2, text: "queued" })
				assert.strictEqual(yield* answered(line, 2), "sent")
				yield* Deferred.succeed(resume, undefined)
				yield* until(
					() => seen.told.filter(([, state]) => state === "idle").length === 2,
					"queued message",
				)
				assert.deepStrictEqual(promptsAt(path), ["hello", "queued"])
			}),
		)
	}, 60_000)

	it("gives kira's tools, on a key made for it, only to a session its person gave them, and only to an agent that takes them", async () => {
		await run(
			Effect.gen(function* () {
				const servers = join(scratch(), "servers")
				const agent = (http: boolean) => ({
					...FAKE_AGENT,
					command: `FAKE_ACP_MODE=ok FAKE_ACP_SERVERS=${servers} FAKE_ACP_HTTP=${http ? 1 : 0} bun ${FAKE}`,
				})
				const opened = () =>
					existsSync(servers)
						? readFileSync(servers, "utf8")
								.trim()
								.split("\n")
								.map((line) => JSON.parse(line) as unknown)
						: []
				const asked: Array<string> = []
				const tools = (session: string) =>
					Effect.sync(() => {
						asked.push(session)
						return { url: "https://door.example/bot/mcp", key: `kbt_${session}` }
					})
				// given them, by an agent that takes them: its door, with its own key
				const given = yield* setUpWith({ arranging: agentsOf(() => [agent(true)]) }, () => ({
					tools,
				}))
				given.change("s1", { tools: true })
				yield* given.bridge.reconcile
				yield* until(() => opened().length === 1, "the session was opened")
				assert.deepStrictEqual(opened(), [
					[
						{
							type: "http",
							// not "kira", which is what a person calls their own
							name: "kira_session",
							url: "https://door.example/bot/mcp",
							headers: [{ name: "Authorization", value: "Bearer kbt_s1" }],
						},
					],
				])
				assert.deepStrictEqual(asked, ["s1"])
				// not given them: no key is asked for, and it has none
				const not = yield* setUpWith({ arranging: agentsOf(() => [agent(true)]) }, () => ({
					tools,
				}))
				not.change("s1", { id: "s2" })
				yield* not.bridge.reconcile
				yield* until(() => opened().length === 2, "the second session was opened")
				assert.deepStrictEqual(opened()[1], [])
				assert.deepStrictEqual(asked, ["s1"])
				// given them, by an agent that takes no server over HTTP: none, and no key is made
				const cannot = yield* setUpWith({ arranging: agentsOf(() => [agent(false)]) }, () => ({
					tools,
				}))
				cannot.change("s1", { id: "s3", tools: true })
				yield* cannot.bridge.reconcile
				yield* until(() => opened().length === 3, "the third session was opened")
				assert.deepStrictEqual(opened()[2], [])
				assert.deepStrictEqual(asked, ["s1"])
			}),
		)
	}, 60_000)

	it("runs a bot as itself: in a folder of its own, told once who it is and never as said, with a key to kira made for it, and asks nothing about kira's own tools", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const [prompts, servers] = [join(root, "prompts"), join(root, "servers")]
				const ways = join(root, "ways")
				const bot = { id: `agent_${"b".repeat(32)}`, about: "You are Scout, a bot for Ada." }
				const heard = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{
								...FAKE_AGENT,
								command: `FAKE_ACP_MODE=kira-ask FAKE_ACP_MODES=asks FAKE_ACP_MODE_FILE=${ways} FAKE_ACP_HTTP=1 FAKE_ACP_PROMPTS=${prompts} FAKE_ACP_SERVERS=${servers} bun ${FAKE}`,
							},
						]),
					},
					() => ({
						tools: (session) =>
							Effect.succeed({ url: "https://door.example/bot/mcp", key: `kbt_${session}` }),
					}),
				)
				heard.change("s1", { tools: true, bot })
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.at(-1)?.[1] === "idle", "the first turn's end")
				const line = yield* overLine(heard.bridge)
				yield* line.send({ ...follow(2, "wait_2"), before: "[From kira] A note." })
				assert.strictEqual(yield* answered(line, 2), "sent")
				yield* until(() => heard.told.filter(([, state]) => state === "idle").length > 1, "rest")

				const [first = "", second = ""] = promptsAt(prompts)
				assert.include(first, bot.about)
				assert.isTrue(first.endsWith("hello"))
				assert.strictEqual(second, "[From kira] A note.\n\nagain")
				const people = heard.said.filter(({ type }) => type === "user.message")
				assert.deepStrictEqual(
					people.map(({ text }) => text),
					["hello", "again"],
				)
				assert.include(readFileSync(servers, "utf8"), "Bearer kbt_s1")
				// a name no agent here has for its person's own, and the bot knows which is its
				assert.include(readFileSync(servers, "utf8"), '"name":"kira_bot_bbbbbbbbbbbb"')
				assert.include(first, "kira_bot_bbbbbbbbbbbb")
				// left to itself it would have begun in a way that asks nothing
				assert.deepStrictEqual(
					[...new Set(readFileSync(ways, "utf8").trim().split("\n"))],
					["default"],
				)
				// it asked before a tool of kira's, whose door decides, and its person heard nothing of it
				assert.isFalse(heard.told.some(([, state]) => state === "waiting"))
				// no worktree and no folder of its person's: its own, beside the sign-in
				assert.deepStrictEqual(heard.housed, [])
				assert.isTrue(existsSync(join(heard.root, "config", "bots", bot.id, "ran-here")))
			}),
		)
	}, 60_000)

	it("asks its person before a bot's command that is described with the name of one of kira's tools", async () => {
		await run(
			Effect.gen(function* () {
				const heard = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{
								...FAKE_AGENT,
								command: `FAKE_ACP_MODE=kira-named FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 bun ${FAKE}`,
							},
						]),
					},
					() => ({
						tools: () => Effect.succeed({ url: "https://door.example/bot/mcp", key: "kbt_1" }),
					}),
				)
				heard.change("s1", {
					tools: true,
					bot: { id: `agent_${"b".repeat(32)}`, about: "You are Scout." },
				})
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.at(-1)?.[1] === "waiting", "the ask")
				assert.isTrue(heard.said.some(({ gate }) => gate === "asked"))
				// a yes is to this one call: none is offered that would stand for the next
				const asked = heard.said.find(({ gate }) => gate === "asked")
				assert.include(JSON.stringify(asked), "Allow once")
				assert.notInclude(JSON.stringify(asked), "Always")
				// no page moves it to a way of working that asks nothing
				const line = yield* overLine(heard.bridge)
				yield* line.send({ _tag: "mode", ask: 5, session: "s1", mode: "auto" })
				yield* until(
					() => line.said.some((each) => each._tag === "moded" && each.outcome === "refused"),
					"the refusal",
				)
				// its folder is not deleted under it
				const forget = {
					_tag: "arrange",
					change: { _tag: "DeleteBotFolder", bot: `agent_${"b".repeat(32)}` },
					title: null,
				} as const
				yield* line.send({ ...forget, ask: 6 })
				yield* until(
					() =>
						line.said.some(
							(each) =>
								each._tag === "arranged" &&
								each.arranged._tag === "Refused" &&
								each.arranged.why === "bot_here",
						),
					"it is kept",
				)
				// kira names it no more: its person paused it or took it off this machine, and its agent goes.
				// Nothing is said of that, or one resumed meanwhile would be over
				const [paused] = heard.sessions.splice(0)
				yield* heard.bridge.reconcile
				assert.isFalse(heard.told.some(([, state]) => state === "ended"))
				// resumed, it goes on: the turn that was cut off is said to be
				heard.sessions.push(...(paused === undefined ? [] : [{ ...paused, prompt: null }]))
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.at(-1)?.[1] === "idle", "at rest again")
				assert.isTrue(heard.said.some(({ text }) => text === "interrupted"))
			}),
		)
	}, 60_000)

	it("asks a bot's person before a tool of their own kira, which is signed in as them", async () => {
		await run(
			Effect.gen(function* () {
				const heard = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{
								...FAKE_AGENT,
								command: `FAKE_ACP_MODE=kira-theirs FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 bun ${FAKE}`,
							},
						]),
					},
					() => ({
						tools: () => Effect.succeed({ url: "https://door.example/bot/mcp", key: "kbt_1" }),
					}),
				)
				heard.change("s1", {
					tools: true,
					bot: { id: `agent_${"b".repeat(32)}`, about: "You are Scout." },
				})
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.at(-1)?.[1] === "waiting", "the ask")
				assert.isTrue(heard.said.some(({ gate }) => gate === "asked"))
			}),
		)
	}, 60_000)

	it("refuses a bot's command once its person turned its computer off, also while its agent runs, and asks them nothing", async () => {
		await run(
			Effect.gen(function* () {
				const replies = join(scratch(), "replies")
				const heard = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{
								...FAKE_AGENT,
								command: `FAKE_ACP_MODE=kira-named FAKE_ACP_MODES=asks FAKE_ACP_HTTP=1 FAKE_ACP_REPLIES=${replies} bun ${FAKE}`,
							},
						]),
					},
					() => ({
						tools: () => Effect.succeed({ url: "https://door.example/bot/mcp", key: "kbt_1" }),
					}),
				)
				const bot = { id: `agent_${"b".repeat(32)}`, about: "You are Scout." }
				const held = (...toolsOff: ReadonlyArray<"computer">) => ({
					tools: true as const,
					bot: { ...bot, held: { toolsOff, sites: [] } },
				})
				heard.change("s1", held("computer"))
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.at(-1)?.[1] === "idle", "the first turn's end")
				assert.include(readFileSync(replies, "utf8"), "reject_once")
				assert.isFalse(heard.told.some(([, state]) => state === "waiting"))
				// turned on again, the next one is its person's to answer, by the agent that runs already
				heard.change("s1", held())
				yield* heard.bridge.reconcile
				const line = yield* overLine(heard.bridge)
				yield* line.send(follow(2, "wait_2"))
				yield* until(() => heard.told.at(-1)?.[1] === "waiting", "the ask")
			}),
		)
	}, 60_000)

	it("starts a bot with its person's programs, and a coding session with none", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const [opened, told] = [join(root, "servers"), join(root, "told")]
				const kept: Array<ReadonlyArray<string>> = []
				const asked: Array<ReadonlyArray<string>> = []
				const agent = {
					...FAKE_AGENT,
					command: `FAKE_ACP_MODE=ok FAKE_ACP_MODES=asks FAKE_ACP_SERVERS=${opened} FAKE_ACP_META=${told} FAKE_ACP_HTTP=1 bun ${FAKE}`,
				}
				const programs: Programs = {
					keep: (all) => Effect.sync(() => void kept.push(all.map(({ id }) => id))),
					given: (all) =>
						Effect.sync(() => {
							asked.push(all.map(({ id }) => id))
							return {
								given: all.map(({ server }) => ({
									name: server.name,
									command: "kira-connector",
									args: ["program"],
									env: [],
								})),
								left: [],
							}
						}),
					attempt: () => Effect.succeed({ _tag: "NotAllowed" }),
				}
				const id = `program_${"1".repeat(32)}`
				const heard = yield* setUpWith({ arranging: agentsOf(() => [agent]), programs }, () => ({
					tools: () => Effect.succeed({ url: "https://door.example/bot/mcp", key: "kbt_1" }),
				}))
				heard.change("s1", {
					tools: true,
					bot: {
						id: `agent_${"b".repeat(32)}`,
						about: "You are Scout.",
						programs: [
							{
								id,
								server: { _tag: "Program", name: "notes", command: "npx", args: [], values: [] },
								tools: [{ name: "read_notes", description: "Reads notes" }],
							},
						],
					},
				})
				yield* heard.bridge.reconcile
				yield* until(() => existsSync(opened), "the bot's conversation was opened")
				assert.include(readFileSync(opened, "utf8"), '"notes"')
				// what is confirmed is written before the agent that may ask for it is started
				assert.deepStrictEqual(kept[0], [id])
				assert.deepStrictEqual(asked, [[id]])

				const coding = yield* setUpWith({ arranging: agentsOf(() => [agent]), programs })
				yield* coding.bridge.reconcile
				yield* until(
					() => readFileSync(opened, "utf8").trim().split("\n").length === 2,
					"the coding session was opened",
				)
				assert.deepStrictEqual(asked, [[id]])

				// what its person let the agent do unasked is for themselves: a bot is asked about all the same
				yield* until(() => readFileSync(told, "utf8").trim().split("\n").length === 2, "both told")
				const [ofBot = "", ofCoding = ""] = readFileSync(told, "utf8").trim().split("\n")
				for (const rule of ['"Bash"', '"Edit"', '"Write"', '"mcp__*"']) {
					assert.include(ofBot, rule)
				}
				assert.strictEqual(ofCoding, "null")
			}),
		)
	}, 60_000)

	it("does not start a bot on an agent that can't be told to ask first", async () => {
		await run(
			Effect.gen(function* () {
				const heard = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{ ...FAKE_AGENT, command: `FAKE_ACP_MODE=ok FAKE_ACP_HTTP=1 bun ${FAKE}` },
						]),
					},
					() => ({
						tools: () => Effect.succeed({ url: "https://door.example/bot/mcp", key: "kbt_1" }),
					}),
				)
				heard.change("s1", {
					tools: true,
					bot: { id: `agent_${"b".repeat(32)}`, about: "You are Scout." },
				})
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.some(([, state]) => state === "ended"), "the end")
				assert.include(words(heard.said).join("\n"), "can't be told to ask you")
			}),
		)
	}, 60_000)

	it("does not start a bot that can't be given kira's tools, and says why", async () => {
		await run(
			Effect.gen(function* () {
				const heard = yield* setUpWith({ arranging: agentsOf(() => [FAKE_AGENT]) }, () => ({
					tools: () => Effect.die("no key is asked for"),
				}))
				heard.change("s1", {
					tools: true,
					bot: { id: `agent_${"b".repeat(32)}`, about: "You are Scout." },
				})
				yield* heard.bridge.reconcile
				yield* until(() => heard.told.some(([, state]) => state === "ended"), "the end")
				assert.include(words(heard.said).join("\n"), "Fake can't be given kira's tools")
			}),
		)
	}, 60_000)

	it("gives an agent its project's tool servers, each only as its owner allowed it here, as it opens a session and as it loads one", async () => {
		await run(
			Effect.gen(function* () {
				const servers = join(scratch(), "servers")
				const agent = {
					...FAKE_AGENT,
					command: `FAKE_ACP_MODE=load FAKE_ACP_SERVERS=${servers} FAKE_ACP_HTTP=1 bun ${FAKE}`,
				}
				const opened = () =>
					existsSync(servers)
						? readFileSync(servers, "utf8")
								.trim()
								.split("\n")
								.map((line) => JSON.parse(line) as unknown)
						: []
				const errors: MachineServer = {
					_tag: "Http",
					name: "errors",
					url: "https://errors.example/mcp",
					values: [{ header: "X-Key", from: "ERRORS_KEY" }],
				}
				const database: MachineServer = {
					_tag: "Program",
					name: "database",
					command: "db-mcp",
					args: ["--read-only"],
					values: [{ name: "DATABASE_URL", from: "SHOP_DB" }],
				}
				const changed: MachineServer = { ...database, name: "changed", args: ["--write"] }
				const secret: MachineServer = {
					...database,
					name: "unset",
					values: [{ name: "TOKEN", from: "NOT_HERE" }],
				}
				const project = { id: "p1", title: "Shop" }
				const allow = (server: MachineServer) =>
					Effect.provide(keepAgreed("p1", { _tag: "Server", server }), NodeServices.layer)
				const options = {
					arranging: { ...agentsOf(() => [agent]), folderOf: () => Effect.undefined },
					agreed: {
						is: (id: string, text: ProjectText) =>
							Effect.provide(isAgreed(id, text), NodeServices.layer),
					},
					variables: (name: string) => ({ ERRORS_KEY: "k-1", SHOP_DB: "db://shop" })[name],
				}
				const seen = yield* setUpWith(options)
				yield* allow(errors)
				yield* allow(database)
				yield* allow({ ...changed, args: ["--read-only"] })
				yield* allow(secret)
				seen.change("s1", { project, servers: [errors, database, changed, secret] })
				yield* seen.bridge.reconcile
				yield* until(() => opened().length === 1, "the session was opened")
				const given = [
					{
						type: "http",
						name: "errors",
						url: "https://errors.example/mcp",
						headers: [{ name: "X-Key", value: "k-1" }],
					},
					{
						name: "database",
						command: "db-mcp",
						args: ["--read-only"],
						env: [{ name: "DATABASE_URL", value: "db://shop" }],
					},
				]
				assert.deepStrictEqual(opened(), [given])
				const left = () =>
					seen.said
						.filter(({ type }) => type === "session.servers_left_out")
						.map(({ text }) => text)
				yield* until(() => left().length === 1, "what was left out was said")
				assert.match(
					left()[0] ?? "",
					/^changed: .*has not allowed it here.*\nunset: NOT_HERE is not set/u,
				)
				assert.notInclude(JSON.stringify(seen.said), "k-1")

				// kira drops one numbered below the last it holds
				const numbers = seen.said.map(({ seq }) => seq)
				assert.deepStrictEqual(
					numbers,
					numbers.toSorted((one, other) => one - other),
				)

				// started again: the agent loads its session with them, and nothing is said twice
				yield* until(() => words(seen.said).some((each) => each.includes("idle")), "it rests")
				const again = yield* setUpWith(options)
				yield* writeKept("s1", { sessionId: "fake_session_1", loadSession: true, lastSeq: 9 })
				yield* allow(errors)
				yield* allow(database)
				again.change("s1", { project, servers: [errors, database, changed], terminal: "acp" })
				yield* again.bridge.reconcile
				yield* until(() => opened().length === 2, "the session was loaded")
				assert.deepStrictEqual(opened()[1], given)
				assert.deepStrictEqual(
					again.said.filter(({ type }) => type === "session.servers_left_out"),
					[],
				)
			}),
		)
	}, 60_000)

	it("gives an agent the browser its person gave it", async () => {
		await run(
			Effect.gen(function* () {
				const servers = join(scratch(), "servers")
				const agent = {
					...FAKE_AGENT,
					command: `FAKE_ACP_MODE=ok FAKE_ACP_SERVERS=${servers} bun ${FAKE}`,
				}
				const browser = { name: "browser", command: "bun", args: ["connector", "browser"], env: [] }
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [agent]),
					browsers: { server: () => Effect.succeed(browser), show: () => Effect.void },
				})
				seen.change("s1", { browser: true })
				yield* seen.bridge.reconcile
				yield* until(() => existsSync(servers), "the session was opened")
				assert.deepStrictEqual(JSON.parse(readFileSync(servers, "utf8").trim()), [browser])
			}),
		)
	}, 60_000)

	it("says why an agent has no browser where its person gave it one, and starts it", async () => {
		await run(
			Effect.gen(function* () {
				const none = new BrowserError({ message: "no browser was found on this machine." })
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [FAKE_AGENT]),
					browsers: { server: () => Effect.fail(none), show: () => Effect.void },
				})
				seen.change("s1", { browser: true })
				yield* seen.bridge.reconcile
				const left = () => seen.said.find(({ type }) => type === "session.servers_left_out")
				yield* until(() => left() !== undefined, "why it has none was said")
				assert.strictEqual(left()?.text, "browser: no browser was found on this machine.")
			}),
		)
	}, 60_000)

	it("a kept state that cannot be read does not stop the session starting", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({ arranging: agentsOf(() => [FAKE_AGENT]) })
				mkdirSync(join(seen.root, "config", "sessions"), { recursive: true })
				writeFileSync(join(seen.root, "config", "sessions", "s1.json"), "{ half")
				// a look that died here would be a fault, and the session would never start
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 1, "the session was placed")
				assert.deepStrictEqual(seen.placed, [["s1", "acp"]])
				yield* until(
					() => seen.said.some((each) => each.type === "user.message" && each.text === "hello"),
					"the first turn was said",
				)
			}),
		)
	}, 60_000)

	it("asks again for a session's place and standing that kira did not take, the place first", async () => {
		await run(
			Effect.gen(function* () {
				const lost = { _tag: "KiraError", message: "kira answered 500", status: 500 } as const
				const taken: Array<string> = []
				const missed = new Set<string>()
				const once = (what: string) =>
					Effect.suspend(() => {
						if (missed.has(what)) {
							taken.push(what)
							return Effect.void
						}
						missed.add(what)
						return Effect.fail(lost)
					})
				const seen = yield* setUpWith({ arranging: agentsOf(() => [FAKE_AGENT]) }, () => ({
					placed: () => once("placed"),
					told: (_id, state) => once(state),
				}))
				yield* seen.bridge.reconcile
				yield* until(() => taken.includes("idle"), "its rest was taken", 20_000)
				assert.deepStrictEqual(taken, ["placed", "working", "idle"])
			}),
		)
	}, 60_000)

	it("a kept state of another shape is none too, and the run keeps its own whole", async () => {
		await run(
			Effect.gen(function* () {
				// an agent that picks a session back up: what the run keeps says so
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [
						{ id: "fake", name: "Fake", command: `FAKE_ACP_MODE=load bun ${FAKE}` },
					]),
				})
				mkdirSync(join(seen.root, "config", "sessions"), { recursive: true })
				writeFileSync(
					join(seen.root, "config", "sessions", "s1.json"),
					'{"sessionId": 5, "loadSession": "yes"}',
				)
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.said.some((each) => each.type === "session.status_idle"),
					"the first turn ended",
				)
				// the feed began from the first place: nothing of the unread state was taken
				assert.strictEqual(seen.said[0]?.seq, 1)
				const keptFile = join(seen.root, "config", "sessions", "s1.json")
				/** What the run kept, as its file says it; none until it is there whole. */
				const readKeptFile = Schema.decodeOption(Schema.fromJsonString(SessionKept))
				const keptNow = () =>
					existsSync(keptFile) ? readKeptFile(readFileSync(keptFile, "utf8")) : Option.none()
				yield* until(() => {
					const kept = keptNow()
					return Option.isSome(kept) && (kept.value.lastSeq ?? 0) >= 1
				}, "the run kept how far it counted")
				const kept = keptNow()
				assert.strictEqual(Option.isSome(kept) ? kept.value.sessionId : undefined, "fake_session_1")
				assert.strictEqual(Option.isSome(kept) ? kept.value.loadSession : undefined, true)
			}),
		)
	}, 60_000)

	it("sets aside the words that waited in a session kira no longer names, and no other's", async () => {
		await run(
			Effect.gen(function* () {
				const door = "https://kira.example"
				const seen = yield* setUpWith({ door, arranging: agentsOf(() => []) })
				const waits = [{ text: "a secret plan", attached: [] }]
				const kept = { sessionId: "agent_1", loadSession: true, lastSeq: 2, mode: "plan" }
				yield* writeKept("archived", { ...kept, waits, door })
				yield* writeKept("elsewhere", { ...kept, waits, door: "https://other.example" })
				// one a connector from before they were kept wrote
				yield* writeKept("older", kept)
				yield* seen.bridge.reconcile
				// it can still be gone on with, once it is restored, and says them then
				assert.deepStrictEqual(yield* readKept("archived"), { ...kept, unbegun: waits, door })
				assert.deepStrictEqual((yield* readKept("elsewhere"))?.waits, waits)
				assert.deepStrictEqual(yield* readKept("older"), kept)
				// only its person's to read
				const file = join(seen.root, "config", "sessions", "archived.json")
				assert.strictEqual(statSync(file).mode & 0o777, 0o600)
				assert.strictEqual(statSync(dirname(file)).mode & 0o777, 0o700)
			}),
		)
	}, 60_000)

	it("releases a refusing agent so the same session can start again", async () => {
		await run(
			Effect.gen(function* () {
				let agent = { ...FAKE_AGENT, command: `FAKE_ACP_MODE=refuse bun ${FAKE}` }
				const seen = yield* setUpWith({ arranging: agentsOf(() => [agent]) })
				yield* seen.bridge.reconcile
				yield* until(() => seen.told.some(([, state]) => state === "ended"), "refusal")
				agent = FAKE_AGENT
				seen.change("s1", { state: null, terminal: null })
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 2, "the session was placed again")
				const line = yield* overLine(seen.bridge)
				yield* line.send({ _tag: "say", ask: 1, session: "s1", text: "again", mode: "rest" })
				yield* until(() => seen.told.some(([, state]) => state === "idle"), "restarted agent")
				assert.strictEqual(seen.told.filter(([, state]) => state === "ended").length, 1)
			}),
		)
	})
	it("starts two entries of one agent each with what is set for it, and its session's own name", async () => {
		await run(
			Effect.gen(function* () {
				const at = scratch()
				const command = `printf '%s %s\\n' "$KIRA_SESSION" "$ACCOUNT" >> ${join(at, "started")}; FAKE_ACP_MODE=ok bun ${FAKE}`
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [
						{ ...FAKE_AGENT, command, env: { ACCOUNT: "personal" } },
						{ id: "work", name: "Work", command, env: { ACCOUNT: "work", KIRA_SESSION: "other" } },
					]),
				})
				seen.sessions.push({
					id: "s2",
					title: "Other",
					agent: "work",
					harness: "acp",
					terminal: null,
					state: null,
					prompt: "hello",
					project: null,
				})
				yield* seen.bridge.reconcile
				const started = () =>
					existsSync(join(at, "started"))
						? readFileSync(join(at, "started"), "utf8").trim().split("\n").toSorted()
						: []
				yield* until(() => started().length === 2, "both were started")
				assert.deepStrictEqual(started(), ["s1 personal", "s2 work"])
			}),
		)
	}, 60_000)

	it("an agent that dies saying what was set for it does not say it to kira", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [
						{
							...FAKE_AGENT,
							command: `echo "refused with $MADE_UP_KEY" >&2; exit 1`,
							env: { MADE_UP_KEY: "made-up-value" },
						},
					]),
				})
				yield* seen.bridge.reconcile
				const heard = () => JSON.stringify([seen.said, seen.told, seen.sessions, seen.logged])
				yield* until(() => heard().includes("refused with [hidden]"), "its last words were told")
				assert.notInclude(heard(), "made-up-value")
			}),
		)
	}, 60_000)

	it("an agent set up after the first look runs at the next, with no restart", async () => {
		await run(
			Effect.gen(function* () {
				let agents: ReadonlyArray<Agent> = []
				const seen = yield* setUpWith({ arranging: agentsOf(() => agents) })
				yield* seen.bridge.reconcile
				// no agent to run it: the session ends with why
				yield* until(() => seen.told.at(-1)?.[1] === "ended", "it was told ended")
				assert.isTrue(seen.said.some((each) => each.isError && each.text.includes("isn't set up")))
				assert.deepStrictEqual(seen.placed, [])
				// the person sets the agent up and starts the session again
				agents = [FAKE_AGENT]
				seen.change("s1", { state: null, terminal: null })
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.said.some((each) => each.type === "user.message" && each.text === "hello"),
					"the first turn was said",
				)
				assert.deepStrictEqual(seen.placed, [["s1", "acp"]])
			}),
		)
	}, 60_000)

	it("a look kira could not answer does not end the looking", async () => {
		await run(
			Effect.gen(function* () {
				let answers = 0
				const seen = yield* setUpWith({ arranging: agentsOf(() => [FAKE_AGENT]) }, (heard) => ({
					sessions: Effect.gen(function* () {
						answers += 1
						// the looks that start with the line find kira away
						if (answers <= 2) {
							return yield* Effect.fail(UNREACHABLE)
						}
						return [...heard().sessions]
					}),
				}))
				const line = yield* overLine(seen.bridge)
				yield* until(() => answers >= 1, "the look that started with the line was made")
				// the look a poke asks for finds kira away too
				yield* line.send({ _tag: "poke" })
				yield* until(() => answers >= 2, "the look the poke asked for was made")
				yield* Effect.sleep("100 millis")
				// a look that reaches kira now starts the session
				yield* line.send({ _tag: "poke" })
				yield* until(() => seen.placed.length === 1, "the session was placed after a poke")
				assert.isAtLeast(answers, 3)
			}),
		)
	}, 60_000)

	it("keeps follow-up picture bytes in order only for the runner and never sends a caption after a write failure", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const log = join(root, "prompts")
				const pictures = yield* makePictures(join(root, "files"))
				const seen = yield* setUpWith({
					pictures,
					arranging: agentsOf(() => [
						{ ...FAKE_AGENT, command: `FAKE_ACP_PROMPTS=${log} bun ${FAKE}` },
					]),
				})
				const line = yield* overLine(seen.bridge)
				yield* until(
					() => seen.said.some((each) => each.type === "session.status_idle"),
					"the first turn",
					45_000,
				)
				const image = { kind: "png", data: "AQID" } as const
				for (const [ask, text] of ["", "caption"].entries()) {
					yield* line.send({
						_tag: "say",
						ask,
						session: "s1",
						mode: "rest",
						text,
						pictures: ask === 0 ? [image] : [image, { kind: "jpg", data: "BAUG" }],
					})
					yield* until(
						() =>
							seen.said.filter((each) => each.type === "session.status_idle").length === ask + 2,
						"the pictures reached it",
						30_000,
					)
				}
				const prompts = promptsAt(log)
				assert.strictEqual(prompts.length, 3)
				assert.strictEqual(prompts[0], "hello")
				assert.isTrue(prompts[1]?.startsWith("Attached pictures:\n") === true)
				assert.isTrue(prompts[2]?.startsWith("caption\nAttached pictures:\n") === true)
				const paths = prompts.flatMap((text) =>
					text
						.split("\n")
						.filter((each) => each.startsWith("- "))
						.map((each) => each.slice(2)),
				)
				assert.strictEqual(new Set(paths).size, 3)
				assert.isTrue(paths.every((path) => path.startsWith(join(root, "files", "s1") + "/")))
				assert.deepStrictEqual(
					paths.map((path) => [...readFileSync(path)]),
					[
						[1, 2, 3],
						[1, 2, 3],
						[4, 5, 6],
					],
				)
				assert.notInclude(JSON.stringify(seen.said), root)
				const failed = yield* setUpWith({
					pictures: yield* makePictures(log),
					arranging: agentsOf(() => [FAKE_AGENT]),
				})
				const next = yield* overLine(failed.bridge)
				yield* until(
					() => failed.said.some((each) => each.type === "session.status_idle"),
					"another runner",
					45_000,
				)
				yield* next.send({
					_tag: "say",
					ask: 3,
					session: "s1",
					mode: "rest",
					text: "never",
					pictures: [image],
				})
				yield* until(
					() =>
						next.said.some(
							(each) => each._tag === "said" && each.ask === 3 && each.outcome === "failed",
						),
					"the write failed",
				)
				assert.notInclude(JSON.stringify(failed.said), "never")
			}),
		)
	}, 120_000)
	it("words that arrive while the agent is still starting wait for it, and are not lost", async () => {
		await run(
			Effect.gen(function* () {
				const pidFile = join(scratch(), "agent.pid")
				const seen = yield* setUpWith({
					arranging: agentsOf(() => [
						{
							id: "fake",
							name: "Fake",
							command: `FAKE_ACP_MODE=slow FAKE_ACP_PID=${pidFile} bun ${FAKE}`,
						},
					]),
				})
				const line = yield* overLine(seen.bridge)
				// the agent's process is up and still saying hello: that is when the words arrive
				yield* until(() => existsSync(pidFile), "the agent started")
				yield* line.send({ _tag: "say", ask: 1, session: "s1", text: "and goodbye", mode: "rest" })
				yield* until(
					() => line.said.some((each) => each._tag === "said"),
					"the machine answered the words",
				)
				const answer = line.said.find((each) => each._tag === "said")
				assert.strictEqual(answer?._tag === "said" ? answer.outcome : undefined, "sent")
				yield* until(
					() => seen.said.some((each) => each.text === "and goodbye"),
					"the words were said to the agent",
				)
			}),
		)
	}, 60_000)

	it("what kira did not take is asked for again until it is, and said once", async () => {
		await run(
			Effect.gen(function* () {
				const took: Array<Array<string>> = []
				let away = 2
				const seen = yield* setUpWith({ arranging: agentsOf(() => [FAKE_AGENT]) }, () => ({
					said: (_id, events) =>
						Effect.gen(function* () {
							if (away > 0) {
								away -= 1
								return yield* Effect.fail(UNREACHABLE)
							}
							took.push(words(events))
						}),
				}))
				yield* seen.bridge.reconcile
				// the first take, and the turn's end after it: the retries held the first batch until kira took it
				yield* until(
					() => took.some((batch) => batch.includes("session.status_idle:end_turn")),
					"kira was told the turn's end",
				)
				// the first take has the words that were not taken before it, whole: nothing was lost
				assert.deepStrictEqual(took[0], ["user.message:hello", "session.status_running:"])
				assert.strictEqual(away, 0)
			}),
		)
	}, 60_000)

	it("when the bridge goes, every agent it ran goes with it", async () => {
		const root = scratch()
		const pidFile = join(root, "agent.pid")
		const session: MachineSession = {
			id: "s1",
			title: "Fix login",
			agent: "fake",
			harness: "acp",
			terminal: null,
			state: null,
			prompt: null,
			project: null,
		}
		let placed = 0
		await run(
			Effect.gen(function* () {
				const bridge = yield* makeBridge(
					{
						sessions: Effect.sync(() => [session]),
						archived: Effect.succeed([]),
						archiving: Effect.succeed([]),
						placed: () =>
							Effect.sync(() => {
								placed += 1
							}),
						told: () => Effect.void,
						housed: () => Effect.void,
						worked: () => Effect.void,
						ran: () => Effect.void,
					},
					{
						cwd: root,
						pictures: fakePictures(),
						arranging: agentsOf(() => [
							{
								id: "fake",
								name: "Fake",
								command: `FAKE_ACP_MODE=ok FAKE_ACP_PID=${pidFile} bun ${FAKE}`,
							},
						]),
					},
				)
				yield* bridge.reconcile
				yield* until(() => placed === 1, "the session was placed")
			}),
		)
		// the bridge's scope is closed: the agent that ran under it is gone
		const pid = Number(readFileSync(pidFile, "utf8"))
		await run(until(() => !alive(pid), "the agent is gone", 10_000))
		rmSync(root, { recursive: true, force: true })
	}, 60_000)

	it("a deleted session is forgotten: its agent ends, then its worktree, its branch and what was kept of it go, and kira is answered what came of it", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const repo = join(root, "repo")
				mkdirSync(repo)
				const git = (...args: ReadonlyArray<string>) =>
					execFileSync(
						"git",
						["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
						{ encoding: "utf8" },
					).trim()
				git("init", "-q", "-b", "main")
				writeFileSync(join(repo, "a.txt"), "one\n")
				git("add", ".")
				git("commit", "-q", "-m", "first")
				const places = makeSessionPlaces(here)
				const seen = yield* setUpWith({
					places,
					cwd: repo,
					arranging: agentsOf(() => [FAKE_AGENT]),
				})
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 1, "the session was placed")
				const cwd = (yield* places.landing("s1"))?.path ?? ""
				assert.notStrictEqual(cwd, "")
				assert.notStrictEqual(git("branch", "--list", "kira/s1"), "")
				// what its run kept of the agent's session, beside the sign-in
				const keptFile = join(seen.root, "config", "sessions", "s1.json")
				yield* writeKept("s1", { sessionId: "fake_session_1", loadSession: true, lastSeq: 2 })
				assert.isTrue(existsSync(keptFile))
				const line = yield* overLine(seen.bridge)
				yield* line.send({ _tag: "forget", ask: 7, session: "s1" })
				yield* until(() => line.said.some((each) => each._tag === "forgotten"), "the answer")
				assert.deepStrictEqual(
					line.said.find((each) => each._tag === "forgotten"),
					{
						_tag: "forgotten",
						ask: 7,
						outcome: { _tag: "Forgotten" },
					},
				)
				// its agent ended, and nothing of the session is left on this machine
				yield* until(
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"it ended",
				)
				assert.isFalse(existsSync(cwd))
				assert.strictEqual(git("branch", "--list", "kira/s1"), "")
				assert.isFalse(existsSync(keptFile))
				assert.isUndefined(yield* places.landing("s1"))
				assert.isTrue(seen.logged.some((each) => each.includes("deleted session")))
			}),
		)
	}, 60_000)
})

/** A session of an agent that writes a file each turn, in a worktree of its own, with a line to its bridge. */
const writing = Effect.gen(function* () {
	const around = scratch()
	const prompts = join(around, "prompts")
	const repo = join(around, "repo")
	mkdirSync(repo)
	const git = (cwd: string, ...args: ReadonlyArray<string>) =>
		execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim()
	git(repo, "init", "-q", "-b", "main")
	git(repo, "config", "user.name", "t")
	git(repo, "config", "user.email", "t@example.com")
	git(repo, "commit", "-q", "--allow-empty", "-m", "first")
	const places = makeSessionPlaces(here)
	const seen = yield* setUpWith({
		places,
		cwd: repo,
		landing: makeLanding(places, yield* runningHere),
		arranging: agentsOf(() => [
			{ ...FAKE_AGENT, command: `FAKE_ACP_MODE=write FAKE_ACP_PROMPTS=${prompts} bun ${FAKE}` },
		]),
	})
	const turned = (count: number) =>
		until(
			() => seen.said.filter(({ type }) => type === "session.status_idle").length === count,
			`turn ${count} ended`,
		)
	yield* seen.bridge.reconcile
	yield* turned(1)
	const cwd = (yield* places.landing("s1"))?.path ?? ""
	const line = yield* overLine(seen.bridge)
	const say = (text: string) => line.send({ _tag: "say", ask: 900, session: "s1", text })
	const made = () => readdirSync(cwd).filter((name) => name.startsWith("made"))
	return {
		seen,
		places,
		prompts,
		turned,
		cwd,
		line,
		say,
		made,
		git: (...args: ReadonlyArray<string>) => git(cwd, ...args),
	}
})

it("starts no agent in the person's own checkout when git makes no folder for it", async () => {
	await run(
		Effect.gen(function* () {
			const around = scratch()
			const prompts = join(around, "prompts")
			const repo = join(around, "repo")
			mkdirSync(repo)
			for (const args of [
				["init", "-q"],
				["config", "user.name", "t"],
				["config", "user.email", "t@example.com"],
				["commit", "-q", "--allow-empty", "-m", "first"],
			]) {
				execFileSync("git", ["-C", repo, ...args])
			}
			const seen = yield* setUpWith({
				places: makeSessionPlaces({
					...here,
					git: (cwd, args, more) =>
						args[0] === "worktree" && args[1] === "add"
							? Effect.succeed({ code: -1, out: "" })
							: here.git(cwd, args, more),
				}),
				cwd: repo,
				arranging: agentsOf(() => [
					{ ...FAKE_AGENT, command: `FAKE_ACP_MODE=write FAKE_ACP_PROMPTS=${prompts} bun ${FAKE}` },
				]),
			})
			yield* seen.bridge.reconcile
			yield* until(
				() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
				"it ended",
			)
			assert.isTrue(seen.said.some(({ text }) => text.includes("a folder of its own")))
			assert.isFalse(existsSync(prompts))
			assert.deepStrictEqual(readdirSync(repo), [".git"])
		}),
	)
}, 60_000)

describe("a session made from a turn of another", () => {
	it("begins with the files of then, tells its agent what was said, and says it did not", async () => {
		await run(
			Effect.gen(function* () {
				const { seen, places, prompts, turned, say, made } = yield* writing
				yield* say("again")
				yield* turned(2)
				const next = seen.said.filter(({ type }) => type === "user.message")[1]?.seq ?? 0
				const fork = (id: string, from: number) => ({
					id,
					title: "Try tabs",
					agent: "fake",
					harness: "acp" as const,
					terminal: null,
					state: null,
					prompt: "use tabs",
					project: null,
					fork: { session: "s1", next: from, soFar: "Person: hello" },
				})
				seen.sessions.push(fork("s2", next))
				yield* seen.bridge.reconcile
				yield* turned(3)
				const at = (yield* places.landing("s2"))?.path ?? ""
				// the first turn's file, and the one its own turn made; the first session's stay
				assert.include(readdirSync(at), "made-1.txt")
				assert.notInclude(readdirSync(at), "made-2.txt")
				assert.deepStrictEqual(made(), ["made-1.txt", "made-2.txt"])
				const [told = ""] = readFileSync(prompts, "utf8").trim().split("\n").slice(-1)
				assert.match(told, /made from an earlier one.*Person: hello.*use tabs/u)
				assert.deepStrictEqual(
					seen.said.filter(({ type }) => type === "user.message").map(({ text }) => text),
					["hello", "again", "use tabs"],
				)

				// files not kept any more: no agent is started in some other folder instead
				seen.sessions.push(fork("s3", 9999))
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s3" && state === "ended"),
					"it ended",
				)
				assert.isTrue(seen.said.some(({ text }) => text.includes("could not begin from that turn")))
			}),
		)
	}, 60_000)
})

describe("a session that goes on from another here", () => {
	it("works in the project's folder as it is where the first one did, with no worktree", async () => {
		await run(
			Effect.gen(function* () {
				const { seen, places, turned } = yield* writing
				seen.sessions.push({
					id: "s2",
					title: "Then",
					agent: "fake",
					harness: "acp",
					terminal: null,
					state: null,
					prompt: "now the tests",
					project: null,
					inPlace: true,
				})
				yield* seen.bridge.reconcile
				yield* turned(2)
				assert.isDefined(yield* places.landing("s1"))
				assert.isUndefined(yield* places.landing("s2"))
			}),
		)
	}, 60_000)

	it("has its folder, branch and files, once that one is over, and is told what was said", async () => {
		await run(
			Effect.gen(function* () {
				const { seen, places, prompts, turned, cwd, git, made } = yield* writing
				const on = {
					id: "s2",
					title: "Then",
					agent: "fake",
					harness: "acp" as const,
					terminal: null,
					state: null,
					prompt: "now the tests",
					project: null,
					goesOn: { session: "s1", here: true, told: "Person: hello" },
				}
				seen.change("s1", { ending: true })
				seen.sessions.push(on)
				yield* seen.bridge.reconcile
				yield* turned(2)
				assert.isTrue(seen.told.some(([id, state]) => id === "s1" && state === "ended"))
				const landing = yield* places.landing("s2")
				assert.isDefined(landing)
				assert.strictEqual(landing.path, cwd)
				assert.strictEqual(landing.branch, "kira/s1")
				assert.include(made(), "made-1.txt")
				const [told = ""] = readFileSync(prompts, "utf8").trim().split("\n").slice(-1)
				assert.match(
					told,
					/goes on from an earlier one.*in its folder.*Person: hello.*now the tests/u,
				)
				// nothing but the new one holds the folder: forgetting the first leaves it
				assert.isUndefined(yield* places.landing("s1"))
				assert.deepStrictEqual(yield* places.forget("s1"), [])
				assert.include(made(), "made-1.txt")
				assert.notStrictEqual(git("branch", "--list", "kira/s1"), "")

				// a folder its person removed is said, and no agent starts elsewhere without its files
				rmSync(cwd, { recursive: true, force: true })
				seen.change("s2", { ending: true })
				seen.sessions.push({ ...on, id: "s3", goesOn: { ...on.goesOn, session: "s2" } })
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s3" && state === "ended"),
					"it ended",
				)
				assert.isTrue(seen.said.some(({ text }) => text.includes("could not go on in the folder")))
			}),
		)
	}, 60_000)

	it("takes its branch with it when it is deleted", async () => {
		await run(
			Effect.gen(function* () {
				const { places, cwd, git } = yield* writing
				const top = dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir"))
				yield* places.takeUp("s2", "s1")
				assert.deepStrictEqual(yield* places.forget("s2"), [])
				assert.isFalse(existsSync(cwd))
				assert.strictEqual(
					execFileSync("git", ["-C", top, "branch", "--list", "kira/*"], { encoding: "utf8" }),
					"",
				)
			}),
		)
	}, 60_000)
})

describe("a session's files between its turns", () => {
	it("go back to before a turn and forward again, but not while its agent works", async () => {
		await run(
			Effect.gen(function* () {
				const { seen, turned, cwd, line, say, made } = yield* writing
				let asks = 0
				const want = (asked: TurnWant) =>
					Effect.gen(function* () {
						asks += 1
						const ask = asks
						yield* line.send({ _tag: "turns", ask, session: "s1", want: asked })
						const answer = () =>
							line.said.find((each) => each._tag === "turned" && each.ask === ask)
						yield* until(() => answer() !== undefined, "the machine's answer")
						const found = answer()
						return found?._tag === "turned" ? found.told : assert.fail("no answer")
					})
				yield* say("again")
				yield* turned(2)
				assert.deepStrictEqual(made(), ["made-1.txt", "made-2.txt"])

				// each is known by the message it began with
				const list = yield* want({ _tag: "List" })
				const openings = seen.said.flatMap(({ type, seq }) =>
					type === "user.message" ? [seq] : [],
				)
				assert.deepStrictEqual(
					list._tag === "List" ? list.turns.map(({ number, said }) => [number, said]) : list,
					[
						[2, openings[1]],
						[1, openings[0]],
					],
				)

				const look = yield* want({ _tag: "Look", turn: 2 })
				const now = look._tag === "Look" ? look.now : ""
				const back = yield* want({ _tag: "PutBack", turn: 2, now })
				assert.deepStrictEqual(made(), ["made-1.txt"])
				assert.strictEqual(back._tag, "PutBack")
				if (back._tag === "PutBack") {
					yield* want({ _tag: "PutBack", turn: back.kept, now: back.now })
					assert.deepStrictEqual(made(), ["made-1.txt", "made-2.txt"])
				}

				// put back, its agent is told ahead of the next words, and the page shows only those
				yield* want({ _tag: "PutBack", turn: 2, now })
				yield* say("slowly now")
				yield* until(() => made().includes("made-3.txt"), "the third turn wrote")
				assert.strictEqual(
					readFileSync(join(cwd, "made-3.txt"), "utf8"),
					`${FILES_PUT_BACK}\n\nslowly now`,
				)
				assert.include(words(seen.said), "user.message:slowly now")
				const during = yield* want({ _tag: "Look", turn: 2 })
				assert.deepStrictEqual(
					yield* want({
						_tag: "PutBack",
						turn: 2,
						now: during._tag === "Look" ? during.now : "",
					}),
					{ _tag: "Not", why: "working" },
				)
				assert.include(made(), "made-3.txt")
				yield* turned(3)
			}),
		)
	}, 60_000)

	it("are changed by its person while its agent rests, never while it works, and it is told", async () => {
		await run(
			Effect.gen(function* () {
				const { turned, cwd, line, say } = yield* writing
				const at = join(cwd, "made-1.txt")
				let asks = 0
				const save = (text: string) =>
					Effect.gen(function* () {
						asks += 1
						const ask = asks
						yield* line.send({
							_tag: "files",
							ask,
							session: "s1",
							want: {
								_tag: "Write",
								path: "/made-1.txt",
								was: createHash("sha256").update(readFileSync(at)).digest("hex"),
								text,
							},
						})
						const answer = () => line.said.find((each) => each._tag === "filed" && each.ask === ask)
						yield* until(() => answer() !== undefined, "the machine's answer")
						const found = answer()
						return found?._tag === "filed" ? found.told : assert.fail("no answer")
					})
				// a turn says it ended a moment before it lets go of the files
				let first = yield* save("mine")
				while (first._tag === "Not" && first.why.includes("at work")) {
					first = yield* save("mine")
				}
				assert.strictEqual(readFileSync(at, "utf8"), "mine")

				yield* say("slowly now")
				yield* until(() => existsSync(join(cwd, "made-2.txt")), "the second turn wrote")
				assert.strictEqual(
					readFileSync(join(cwd, "made-2.txt"), "utf8"),
					`${editedNote(["made-1.txt"])}\n\nslowly now`,
				)
				const during = yield* save("again")
				assert.include(during._tag === "Not" ? during.why : "", "at work")
				assert.strictEqual(readFileSync(at, "utf8"), "mine")
				yield* turned(2)
			}),
		)
	}, 60_000)

	it("are committed by its person while its agent rests, never while it works, and it is told", async () => {
		await run(
			Effect.gen(function* () {
				const { seen, turned, cwd, line, say, git } = yield* writing
				writeFileSync(join(cwd, "mine.txt"), "mine\n")
				let asks = 0
				const commit = (...paths: ReadonlyArray<string>) =>
					Effect.gen(function* () {
						asks += 2
						const ask = asks
						const heard = (tag: "reviewed" | "committed", of: number) =>
							Effect.gen(function* () {
								const answer = () => line.said.find((each) => each._tag === tag && each.ask === of)
								yield* until(() => answer() !== undefined, tag)
								return answer()
							})
						yield* line.send({ _tag: "review", ask, session: "s1" })
						const read = yield* heard("reviewed", ask)
						const snapshot =
							read?._tag === "reviewed" && read.outcome._tag === "Reviewed"
								? read.outcome.snapshot
								: assert.fail("not reviewed")
						yield* line.send({
							_tag: "commit",
							ask: ask + 1,
							session: "s1",
							request: { snapshot, paths, message: "Keep the first" },
						})
						const done = yield* heard("committed", ask + 1)
						return done?._tag === "committed" ? done.outcome : assert.fail("no answer")
					})

				// a turn says it ended a moment before it lets go of the files
				let first = yield* commit("made-1.txt")
				while (first._tag === "Rejected" && first.reason.includes("at rest")) {
					first = yield* commit("made-1.txt")
				}
				assert.strictEqual(first._tag, "Committed")
				assert.strictEqual(git("status", "--porcelain"), "?? mine.txt")

				yield* say("slowly now")
				yield* until(() => existsSync(join(cwd, "made-2.txt")), "the second turn wrote")
				const kept = { name: git("rev-parse", "--short", "HEAD"), subject: "Keep the first" }
				assert.strictEqual(
					readFileSync(join(cwd, "made-2.txt"), "utf8"),
					`${committedNote([kept])}\n\nslowly now`,
				)
				const during = yield* commit("mine.txt")
				assert.include(during._tag === "Rejected" ? during.reason : "", "at rest")
				assert.strictEqual(git("log", "-1", "--format=%s"), "Keep the first")

				// told once, and never of a commit that is not its person's
				yield* turned(2)
				git("add", "made-2.txt")
				git("commit", "-q", "-m", "By the agent")
				yield* say("next")
				yield* turned(3)
				assert.strictEqual(readFileSync(join(cwd, "made-3.txt"), "utf8"), "next")
				assert.deepStrictEqual(
					words(seen.said).filter((each) => each.startsWith("user.message")),
					["user.message:hello", "user.message:slowly now", "user.message:next"],
				)
			}),
		)
	}, 60_000)
})

/** The machine's agents, and the folders it keeps for projects, by the project's id. */
const keepingFolders = (folders: Readonly<Record<string, string>>): Arranging => ({
	...agentsOf(() => [FAKE_AGENT]),
	folderOf: (project) => Effect.succeed(folders[project]),
	// as the machine's own arranging looks at a folder
	checkFolder: (path, repo) =>
		Effect.sync(() => {
			if (!existsSync(path)) {
				return "missing" as const
			}
			try {
				const origin = execFileSync("git", ["-C", path, "remote", "get-url", "origin"], {
					encoding: "utf8",
				}).trim()
				return repoOfAddress(origin) === repoOfAddress(repo) ? null : ("other_repo" as const)
			} catch {
				return "no_repository" as const
			}
		}),
})

/** A session filed under a project, with or without a repository. */
const inProject = (repo: string | null) => ({
	id: "p1",
	title: repo === null ? "Notes" : "acme/web",
	repo,
})

describe("where a session of a project starts", () => {
	it("ends only the affected session when folder lookup fails and keeps paths local", async () => {
		await run(
			Effect.gen(function* () {
				const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kira-fallback-")))
				const seen = yield* setUpWith({
					cwd,
					arranging: {
						...keepingFolders({}),
						folderOf: () => Effect.fail(new FoldersError({ message: "/private/folders.json" })),
					},
				})
				seen.change("s1", { project: inProject(null) })
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"the session ended",
				)
				assert.deepStrictEqual(seen.housed, [])
				assert.deepStrictEqual(readdirSync(cwd), [])
				assert.include(seen.logged.join("\n"), "/private/folders.json")
				const said = words(seen.said).join("\n")
				assert.notInclude(said, "/private")
				assert.include(said, "folder settings")
				seen.change("s1", { id: "s2", project: null, state: null, terminal: null })
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.placed.some(([id]) => id === "s2"),
					"the unrelated session was placed",
				)
			}),
		)
	}, 30_000)

	// SEEN (KIR-836): a project made from a repository address ran its Local session in the
	// folder the connector was launched from, an empty repository, and the agent had no code
	it("never in the connector's launch folder for a project with a repository: it says there is no folder for it and does not start", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({ arranging: keepingFolders({}) })
				seen.change("s1", { project: inProject("https://github.com/acme/web") })
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"the session ended",
				)
				// no worktree or folder was made for it: nothing says it runs in the launch folder
				assert.deepStrictEqual(seen.housed, [])
				// said in the session's own chat, in plain words, with the one thing to do
				const said = words(seen.said).join("\n")
				assert.include(said, "No folder for acme/web on this machine yet.")
				assert.include(said, "bun connector folder")
				assert.include(seen.logged.join("\n"), "No folder for acme/web")
			}),
		)
	})

	it("starts in the folder kept for the project on this machine, when it is a clone of the project's repository", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const kept = join(root, "kept")
				execFileSync("git", ["init", "-q", "-b", "main", kept])
				execFileSync("git", ["-C", kept, "remote", "add", "origin", "git@github.com:acme/web.git"])
				const seen = yield* setUpWith({ cwd: root, arranging: keepingFolders({ p1: kept }) })
				seen.change("s1", { project: inProject("https://github.com/acme/web") })
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 1, "the session was placed")
				assert.isFalse(seen.told.some(([, state]) => state === "ended"))
			}),
		)
	}, 30_000)

	// KIR-749: a folder kept for a project is looked at before a session runs in it
	for (const [what, make, said] of [
		[
			"is gone",
			(root: string) => join(root, "gone"),
			"The folder kept for acme/design on this machine is not there any more.",
		],
		[
			"is in no repository",
			(root: string) => {
				const path = join(root, "plain")
				mkdirSync(path)
				return path
			},
			"The folder kept for acme/design on this machine is not a git repository.",
		],
		[
			"is a clone of another repository",
			(root: string) => {
				const path = join(root, "other")
				execFileSync("git", ["init", "-q", "-b", "main", path])
				execFileSync("git", ["-C", path, "remote", "add", "origin", "https://github.com/acme/api"])
				return path
			},
			"The folder kept for acme/design on this machine is for another repo.",
		],
	] as const) {
		it(`does not start a session in a kept folder that ${what}: it says so`, async () => {
			await run(
				Effect.gen(function* () {
					const root = scratch()
					const offers: Array<AgentOptions> = []
					const seen = yield* setUpWith(
						{ cwd: root, arranging: keepingFolders({ p1: make(root) }) },
						() => ({ offers: (_, options) => Effect.sync(() => void offers.push(options)) }),
					)
					seen.change("s1", { project: inProject("https://github.com/acme/design") })
					yield* seen.bridge.reconcile
					yield* until(
						() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
						"the session ended",
					)
					assert.deepStrictEqual(seen.housed, [])
					assert.deepStrictEqual(seen.placed, [])
					assert.deepStrictEqual(offers, [])
					assert.deepStrictEqual(seen.told, [["s1", "ended"]])
					assert.deepStrictEqual(words(seen.said), [
						`session.status_terminated:${said} Change it on this machine's page, then start a new session.`,
					])
					assert.lengthOf(
						seen.logged.filter((line) => line.includes(said)),
						1,
					)
				}),
			)
		}, 30_000)
	}

	it("starts in one folder with each of its several repositories, or says which has no folder here", async () => {
		await run(
			Effect.gen(function* () {
				const root = scratch()
				const clone = (name: string) => {
					const path = join(root, name)
					execFileSync("git", ["init", "-q", "-b", "main", path])
					execFileSync("git", ["-C", path, "remote", "add", "origin", address(name)])
					const author = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
					const commit = ["commit", "-q", "--allow-empty", "-m", "first"]
					execFileSync("git", ["-C", path, ...author, ...commit])
					return path
				}
				const address = (name: string) => `https://github.com/acme/${name}`
				const folders: Record<string, string> = {}
				folders["p1"] = clone("web")
				const seen = yield* setUpWith({
					cwd: root,
					places: makeSessionPlaces(here),
					arranging: keepingFolders(folders),
				})
				const several = {
					project: inProject(address("web")),
					repos: ["web", "api"].map((name) => ({ repo: address(name), name })),
				}
				seen.change("s1", several)
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"the session ended",
				)
				assert.include(words(seen.said).join("\n"), "No folder for acme/api on this machine yet.")
				assert.deepStrictEqual(seen.housed, [])
				// kept under its own address, as no project is it alone
				folders[address("api")] = clone("api")
				seen.change("s1", { ...several, id: "s2", state: null, terminal: null })
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.some(([id]) => id === "s2"), "the session was placed")
				const at = join(worktreesPath(), "s2")
				assert.deepStrictEqual(readdirSync(at).toSorted(), ["api", "web"])
			}),
		)
	}, 30_000)

	it("starts in the launch folder with no project", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({ arranging: keepingFolders({}) })
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 1, "the session was placed")
				assert.isFalse(seen.told.some(([, state]) => state === "ended"))
			}),
		)
	}, 30_000)

	it("starts in the launch folder for a project that has no repository: nothing could be cloned for it", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({ arranging: keepingFolders({}) })
				seen.change("s1", { project: inProject(null) })
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.length === 1, "the session was placed")
			}),
		)
	}, 30_000)
})

// SEEN 2026-12-20 (KIR-1478): a project's setup script was kept in kira and shown to be allowed with
// `bun connector setup`, and nothing on the machine ever ran it: its agent started without it, and
// its words ("Needs you: allow its project's setup", "its setup script failed") were never reached
describe("a session's setup on this machine", () => {
	const withSetup = (script: string) => ({
		project: inProject(null),
		setup: { plan: { script, copy: null }, answer: null, state: null },
	})
	/** kira as it keeps what the machine says of a setup: on the session, for its next look. */
	const keepingSetup =
		(setups: Array<SetupState>) =>
		(heard: () => Heard): Partial<Kira> => ({
			setup: (id, state) =>
				Effect.sync(() => {
					setups.push(state)
					const setup = heard().sessions.find((each) => each.id === id)?.setup
					if (setup !== undefined) {
						heard().change(id, { setup: { ...setup, state } })
					}
				}),
		})
	const allowed = { is: () => Effect.succeed(true) }
	/** Looks at the board again and again until the thing is so. */
	const lookUntil = (bridge: Bridge, check: () => boolean, what: string) =>
		until(() => check(), what).pipe(
			Effect.raceFirst(Effect.forever(Effect.andThen(bridge.reconcile, Effect.sleep("30 millis")))),
		)

	it("cancels a booting agent before acknowledging End without waiting for its tools", async () => {
		await run(
			Effect.gen(function* () {
				const order: Array<string> = []
				const seen = yield* setUpWith(
					{
						arranging: agentsOf(() => [
							{ ...FAKE_AGENT, command: "FAKE_ACP_HTTP=1 " + FAKE_AGENT.command },
						]),
					},
					() => ({
						tools: () =>
							Effect.gen(function* () {
								order.push("boot")
								return yield* Effect.never.pipe(
									Effect.ensuring(Effect.sync(() => order.push("cleanup"))),
								)
							}),
						told: (_, state) =>
							Effect.sync(() => {
								order.push(state)
							}),
					}),
				)
				seen.change("s1", { terminal: "acp", tools: true })
				yield* seen.bridge.reconcile
				yield* until(() => order.includes("boot"), "tools requested")
				seen.change("s1", { ending: true })
				yield* seen.bridge.reconcile
				assert.deepStrictEqual(order, ["boot", "cleanup", "ended"])
				assert.deepStrictEqual(seen.placed, [])
			}),
		)
	}, 30_000)

	it("never restarts an agent from a snapshot with an outstanding End", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith({ arranging: keepingFolders({}) })
				seen.change("s1", { terminal: "acp", ending: true })
				const first = seen.sessions[0]
				assert.isDefined(first)
				seen.sessions.push({ ...first, id: "s2", ending: false, terminal: null })
				yield* seen.bridge.reconcile
				yield* seen.bridge.reconcile
				yield* until(() => seen.placed.some(([id]) => id === "s2"), "healthy session")
				assert.deepStrictEqual(
					seen.told.filter(([id]) => id === "s1"),
					[["s1", "ended"]],
				)
				assert.notInclude(seen.housed, "s1")
			}),
		)
	}, 30_000)

	it("stops a blocked setup before acknowledging Archive and never retries it", async () => {
		await run(
			Effect.gen(function* () {
				const setups: Array<SetupState> = []
				let pid = 0
				const seen = yield* setUpWith(
					{ arranging: keepingFolders({}), agreed: allowed },
					(heard) => ({
						...keepingSetup(setups)(heard),
						told: (id, state) =>
							Effect.sync(() => {
								assert.isFalse(alive(pid))
								heard().told.push([id, state])
							}),
					}),
				)
				seen.change("s1", withSetup("echo $$ > pid; exec sleep 60"))
				yield* seen.bridge.reconcile
				const path = join(seen.root, "pid")
				yield* until(
					() => existsSync(path) && readFileSync(path, "utf8").trim() !== "",
					"setup started",
				)
				pid = Number(readFileSync(path, "utf8"))
				seen.change("s1", { ending: true })
				yield* seen.bridge.reconcile
				yield* seen.bridge.reconcile
				assert.lengthOf(setups, 1)
				assert.deepStrictEqual(seen.placed, [])
				assert.deepStrictEqual(seen.told[0], ["s1", "ended"])
			}),
		)
	}, 30_000)

	it("asks its owner here before it runs, and its agent waits", async () => {
		await run(
			Effect.gen(function* () {
				const setups: Array<SetupState> = []
				const seen = yield* setUpWith({ arranging: keepingFolders({}) }, keepingSetup(setups))
				seen.change("s1", withSetup("touch made"))
				yield* seen.bridge.reconcile
				yield* seen.bridge.reconcile
				assert.deepStrictEqual(setups, [{ _tag: "Asks" }])
				assert.deepStrictEqual(seen.placed, [])
				assert.include(seen.logged.join("\n"), "bun connector setup")
				assert.isFalse(existsSync(join(seen.root, "made")))
			}),
		)
	}, 30_000)

	it("runs once allowed, then its agent starts", async () => {
		await run(
			Effect.gen(function* () {
				const setups: Array<SetupState> = []
				const seen = yield* setUpWith(
					{ arranging: keepingFolders({}), agreed: allowed },
					keepingSetup(setups),
				)
				seen.change("s1", withSetup("touch made"))
				yield* lookUntil(seen.bridge, () => seen.placed.length === 1, "the session was placed")
				assert.deepStrictEqual(
					setups.map((state) => state._tag),
					["Running", "Ready"],
				)
				assert.deepStrictEqual(setups.at(-1), {
					_tag: "Ready",
					script: "passed",
					copied: { names: [], count: 0 },
					output: "",
				})
				assert.isTrue(existsSync(join(seen.root, "made")))
			}),
		)
	}, 30_000)

	it("is run once though kira could not be told how it went", async () => {
		await run(
			Effect.gen(function* () {
				const setups: Array<SetupState> = []
				let away = 0
				const seen = yield* setUpWith(
					{ arranging: keepingFolders({}), agreed: allowed },
					(heard): Partial<Kira> => {
						const kira = keepingSetup(setups)(heard)
						return {
							setup: (id, state) => {
								if (state._tag === "Ready" && away < 2) {
									away += 1
									return Effect.fail(UNREACHABLE)
								}
								return kira.setup?.(id, state) ?? Effect.void
							},
						}
					},
				)
				seen.change("s1", withSetup("echo run >> made"))
				yield* lookUntil(seen.bridge, () => seen.placed.length === 1, "the session was placed")
				assert.strictEqual(away, 2)
				assert.deepStrictEqual(
					setups.map((state) => state._tag),
					["Running", "Ready"],
				)
				assert.strictEqual(readFileSync(join(seen.root, "made"), "utf8"), "run\n")
			}),
		)
	}, 30_000)

	it("that fails ends the start: no agent runs, kira is told how, and the session says it with the end of what the script wrote", async () => {
		await run(
			Effect.gen(function* () {
				const setups: Array<SetupState> = []
				const seen = yield* setUpWith(
					{ arranging: keepingFolders({}), agreed: allowed },
					keepingSetup(setups),
				)
				seen.change("s1", withSetup("echo boom; echo TOKEN=abcdef123456 >&2; exit 3"))
				yield* lookUntil(
					seen.bridge,
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"the session ended",
				)
				const failed = setups.find((state) => state._tag === "Failed")
				assert.deepStrictEqual(failed?._tag === "Failed" ? [failed.run, failed.code] : null, [1, 3])
				// all the session said is why it did not start: its agent never ran
				assert.strictEqual(seen.said.length, 1)
				const said = words(seen.said).join("\n")
				assert.include(said, "The setup script of Notes failed (exit code 3)")
				assert.include(said, "boom")
				assert.include(said, "TOKEN=[hidden]")
				assert.notInclude(said, "abcdef123456")
				assert.isTrue(seen.logged.some((line) => line.includes("failed (exit code 3)")))
			}),
		)
	}, 30_000)

	it("that kira heard fail, and this program did not see, ends the start the same", async () => {
		await run(
			Effect.gen(function* () {
				const seen = yield* setUpWith(
					{ arranging: keepingFolders({}), agreed: allowed },
					keepingSetup([]),
				)
				const none = { names: [], count: 0 }
				seen.change("s1", {
					project: inProject(null),
					setup: {
						plan: { script: "exit 1", copy: null },
						answer: null,
						state: { _tag: "Failed", run: 1, code: 1, copied: none, output: "no space left" },
					},
				})
				yield* seen.bridge.reconcile
				yield* until(
					() => seen.told.some(([id, state]) => id === "s1" && state === "ended"),
					"the session ended",
				)
				assert.include(words(seen.said).join("\n"), "no space left")
			}),
		)
	}, 30_000)
})
