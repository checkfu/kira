import { NodeServices } from "@effect/platform-node"
import { afterAll, describe, expect, it } from "@effect/vitest"
import { packView, readFromMachine, unpackView } from "@kira/wire/Machine"
import type { ToMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { execFileSync } from "node:child_process"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { makeBridge } from "../src/Bridge.ts"
import { SESSION_LABEL } from "../src/Starting.ts"
import type { MachineSession } from "../src/Bridge.ts"
import { makeCheckpoints } from "../src/Checkpoints.ts"
import { connectCore } from "../src/Core.ts"
import { makePlaces } from "../src/Places.ts"
import { git, here } from "./machine.ts"
import type { Places } from "../src/Places.ts"
import type {
	CarryOutcome,
	FilePatch,
	RunState,
	SessionPlace,
	SessionWork,
	TurnTold,
} from "@kira/wire/MachineApi"
import { installed, ownCore } from "./ownCore.ts"

// these run against herdr-core itself, under a session of their own
const stopCore = installed ? ownCore() : () => {}
afterAll(stopCore)

const utf8 = new TextEncoder()
const text = new TextDecoder()
let made = 0
const fresh = () => `code_test_${process.pid}_${++made}`

/** How often a place was said, and the status kira refuses one with, if it does. */
interface Asked {
	housed: number
	worked: number
	shown: number
	refuses: number | null
}

/** The folder a session's terminal is in. */
const cwdOf = (
	id: string,
	terminals: ReadonlyArray<{ readonly cwd?: string; readonly labels?: Record<string, string> }>,
) => terminals.find((each) => each.labels?.[SESSION_LABEL] === id)?.cwd

/** A bridge over the real core, a board that keeps what it was told, and a line held by the test. */
const setUp = (
	waiting: ReadonlyArray<string>,
	shell: ReadonlyArray<string> = ["sh"],
	cwd: string = tmpdir(),
	/** The folders this machine keeps, by project id; every waiting session is filed under "p1". */
	folders?: Record<string, string>,
	/** Gives each session a worktree of its own; left out, each works in its folder. */
	places?: Places,
	/** How often a going terminal is read for what it showed; left out, as often as the bridge does. */
	shownEvery?: number,
) =>
	Effect.gen(function* () {
		const core = yield* connectCore()
		const sessions: Array<MachineSession> = waiting.map((id) => ({
			id,
			title: "A session",
			harness: "shell",
			terminal: null,
			...(folders === undefined ? {} : { project: { id: "p1", title: "Billing" } }),
		}))
		/** The archived sessions that still have a worktree here. */
		const archived: Array<string> = []
		/** What the bridge said it did. */
		const logged: Array<string> = []
		/** Why each session that could not start was said not to have. */
		const whys = new Map<string, string>()
		/** Where each session was last said to work. */
		const housed = new Map<string, SessionPlace>()
		const asked: Asked = { housed: 0, worked: 0, shown: 0, refuses: null }
		/** What each session's terminal was last said to have shown. */
		const shown = new Map<string, string>()
		/** What each session's work was last said to have changed. */
		const worked = new Map<string, SessionWork>()
		/** What was said of the runs. */
		const ran: Array<RunState> = []
		/** What was said came of carrying sessions on. */
		const carried: Array<CarryOutcome> = []
		const bridge = yield* makeBridge(
			core,
			{
				sessions: Effect.sync(() => [...sessions]),
				archived: Effect.sync(() => [...archived]),
				told: (id, state, why) =>
					Effect.sync(() => {
						if (why !== undefined) {
							whys.set(id, why)
						}
						const at = sessions.findIndex((each) => each.id === id)
						const session = sessions[at]
						if (session !== undefined) {
							sessions[at] = { ...session, state }
						}
					}),
				extra: () => Effect.void,
				carried: (id, _, outcome) =>
					Effect.sync(() => {
						carried.push(outcome)
						const at = sessions.findIndex((each) => each.id === id)
						const session = sessions[at]
						if (session !== undefined) {
							const { carry: __, ...rest } = session
							sessions[at] =
								outcome._tag === "Started"
									? { ...rest, terminal: outcome.terminal, state: null }
									: rest
						}
						return true
					}),
				ran: (session, id, state) =>
					Effect.sync(() => {
						ran.push(state)
						const at = sessions.findIndex((each) => each.id === session)
						const found = sessions[at]
						if (found?.run?.id === id) {
							sessions[at] = { ...found, run: { ...found.run, state } }
						}
					}),
				setup: () => Effect.void,
				housed: (id, place) =>
					Effect.suspend(() => {
						asked.housed += 1
						if (asked.refuses !== null) {
							return Effect.fail({
								_tag: "KiraError" as const,
								message: `kira answered ${asked.refuses}`,
								status: asked.refuses,
							})
						}
						housed.set(id, place)
						return Effect.void
					}),
				worked: (id, work) =>
					Effect.suspend(() => {
						asked.worked += 1
						if (asked.refuses !== null) {
							return Effect.fail({
								_tag: "KiraError" as const,
								message: `kira answered ${asked.refuses}`,
								status: asked.refuses,
							})
						}
						worked.set(id, work)
						return Effect.void
					}),
				shown: (id, said) =>
					Effect.suspend(() => {
						asked.shown += 1
						if (asked.refuses !== null) {
							return Effect.fail({
								_tag: "KiraError" as const,
								message: `kira answered ${asked.refuses}`,
								status: asked.refuses,
							})
						}
						shown.set(id, said)
						return Effect.void
					}),
				placed: (id, terminal) =>
					Effect.sync(() => {
						const at = sessions.findIndex((each) => each.id === id)
						const session = sessions[at]
						if (session !== undefined) {
							sessions[at] = { ...session, terminal }
						}
					}),
			},
			{
				cwd,
				commands: { shell, "claude-code": shell },
				continuesIn: "1 second",
				// its owner allowed what these tests run, and no setup
				agreed: { is: (_, text) => Effect.succeed(text._tag === "Run") },
				log: (line) => Effect.sync(() => void logged.push(line)),
				...(folders === undefined
					? {}
					: {
							arranging: {
								folderOf: (project: string) => Effect.succeed(folders[project]),
								modelOf: () => Effect.undefined,
								commandOf: Effect.succeed(null),
								arrange: () => Effect.succeed({ _tag: "Refused", why: "not_kept" } as const),
							},
						}),
				...(places === undefined ? {} : { places }),
				...(shownEvery === undefined ? {} : { shownEvery }),
			},
		)
		const toMachine = yield* Queue.unbounded<string | Uint8Array>()
		const fromMachine = yield* Queue.unbounded<string | Uint8Array>()
		yield* Effect.forkScoped(
			bridge.over({
				incoming: Stream.fromQueue(toMachine),
				send: (message) => Effect.asVoid(Queue.offer(fromMachine, message)),
			}),
		)
		const say = (words: ToMachine) => Queue.offer(toMachine, JSON.stringify(words))
		const keys = (view: number, typed: string) =>
			Queue.offer(toMachine, packView(view, utf8.encode(typed)))
		/** What was answered for each file asked for, by the number it was asked under. */
		const patched = new Map<number, FilePatch>()
		/** What was answered about its turns, in order. */
		const turned: Array<TurnTold> = []
		/** Waits for the answer asked for under this number. */
		const answered = (ask: number) =>
			Effect.sync(() => patched.get(ask)).pipe(
				Effect.repeat({
					until: (patch) => patch !== undefined,
					schedule: Schedule.spaced("50 millis"),
				}),
				Effect.timeout("15 seconds"),
			)
		/** What each view has been sent so far. */
		const seen = new Map<number, { shown: string; sized: boolean; closed: string | null }>()
		const of = (view: number) => {
			const known = seen.get(view) ?? { shown: "", sized: false, closed: null }
			seen.set(view, known)
			return known
		}
		yield* Effect.forkScoped(
			Stream.runForEach(Stream.fromQueue(fromMachine), (message) =>
				Effect.sync(() => {
					if (typeof message !== "string") {
						const unpacked = unpackView(message)
						if (unpacked !== undefined) {
							of(unpacked.view).shown += text.decode(unpacked.bytes)
						}
						return
					}
					const words = readFromMachine(message)
					if (words?._tag === "sized") {
						of(words.view).sized = true
					}
					if (words?._tag === "closed") {
						of(words.view).closed = words.reason
					}
					if (words?._tag === "patched") {
						patched.set(words.ask, words.patch)
					}
					if (words?._tag === "turned") {
						turned.push(words.told)
					}
				}),
			),
		)
		/** Waits until the view is as `wanted` says, and answers what it has been sent. */
		const until = (
			view: number,
			wanted: (state: { shown: string; sized: boolean; closed: string | null }) => boolean,
		) =>
			Effect.sync(() => of(view)).pipe(
				Effect.repeat({ until: wanted, schedule: Schedule.spaced("50 millis") }),
				Effect.timeout("15 seconds"),
			)
		/** End and forget every terminal these sessions started. */
		yield* Effect.addFinalizer(() =>
			Effect.ignore(
				Effect.gen(function* () {
					for (const terminal of yield* core.list) {
						if (waiting.includes(terminal.labels?.[SESSION_LABEL] ?? "")) {
							yield* Effect.ignore(core.kill(terminal.address))
							yield* Effect.ignore(core.remove(terminal.address))
						}
					}
				}),
			),
		)
		return {
			core,
			bridge,
			sessions,
			archived,
			say,
			keys,
			until,
			whys,
			logged,
			housed,
			asked,
			worked,
			shown,
			answered,
			turned,
			ran,
			carried,
		}
	})

/** A repository with one commit, and the worktrees this machine makes kept beside it. */
const repository = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-bridge-")))
	process.env["KIRA_CONFIG_DIR"] = join(root, "config")
	const repo = join(root, "repo")
	mkdirSync(repo)
	const git = (...args: ReadonlyArray<string>) =>
		execFileSync(
			"git",
			["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ stdio: "ignore" },
		)
	git("init", "-q", "-b", "main")
	writeFileSync(join(repo, "a.txt"), "one\n")
	git("add", ".")
	git("commit", "-q", "-m", "first")
	return { repo, places: makePlaces(here) }
}

/**
 * A stand-in for a coding tool, as the bridge starts one: its first words after `--`, then a line
 * at a time from its terminal. It writes each into a file in its folder and says it heard it, and
 * ends when it is told `/exit`. No sign-in and no question first: it stands in for a tool once its
 * person has answered those, which only they may.
 */
const standIn = () => {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "kira-stand-in-")))
	const script = join(folder, "tool.sh")
	writeFileSync(
		script,
		[
			'[ "$1" = "--" ] && shift',
			String.raw`printf "%s\n" "$*" > first.txt`,
			'echo "stand-in started on: $*"',
			"while IFS= read -r line; do",
			'  [ "$line" = "/exit" ] && { echo "stand-in done"; exit 0; }',
			String.raw`  printf "%s\n" "$line" >> said.txt`,
			'  echo "stand-in heard: $line"',
			"done",
			"",
		].join("\n"),
	)
	return ["sh", script] as const
}

describe.skipIf(!installed)("the bridge", () => {
	it.live("starts a terminal for a waiting session, once, and tells the board where", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { core, bridge, sessions } = yield* setUp([id])
			yield* bridge.reconcile
			yield* bridge.reconcile
			const mine = (yield* core.list).filter((each) => each.labels?.[SESSION_LABEL] === id)
			expect(mine.length).toBe(1)
			expect(sessions[0]?.terminal).toBe(mine[0]?.address)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("runs a project's app on the ports it is given, and stops it with all it started", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { core, bridge, sessions, ran } = yield* setUp([id])
			yield* bridge.reconcile
			const wants = (stopping: boolean) => {
				const [session] = sessions
				if (session !== undefined) {
					sessions[0] = {
						...session,
						run: {
							id: `run_${id}`,
							// the shell waits for it, so the app is a child of what is stopped
							script: `node -e 'require("http").createServer((_, to) => to.end("up")).listen(process.env.KIRA_PORT, () => console.log("up at http://localhost:" + process.env.KIRA_PORT + "/?key=1"))'; true`,
							alone: false,
							stopping,
							state: session.run?.state ?? { _tag: "Sent" },
						},
					}
				}
				return bridge.reconcile
			}
			const last = () => ran.at(-1)
			const going = Effect.sync(() => {
				const state = last()
				return state?._tag === "Going" ? state : undefined
			})
			yield* wants(false)
			yield* bridge.reconcile.pipe(
				Effect.andThen(going),
				Effect.repeat({
					until: (state) => state !== undefined && state.address !== null,
					schedule: Schedule.spaced("100 millis"),
				}),
				Effect.timeout("15 seconds"),
			)
			const { port = 0, address = null } = (yield* going) ?? {}
			expect(address).toBe(`http://localhost:${port}`)
			const answers = HttpClient.get(`http://localhost:${port}/`).pipe(
				Effect.flatMap((answer) => answer.text),
				Effect.orElseSucceed(() => "nothing"),
				Effect.provide(FetchHttpClient.layer),
			)
			expect(yield* answers).toBe("up")
			yield* wants(true)
			expect(last()).toMatchObject({ _tag: "Over", why: "stopped" })
			yield* answers.pipe(
				Effect.repeat({
					until: (said) => said === "nothing",
					schedule: Schedule.spaced("100 millis"),
				}),
				Effect.timeout("5 seconds"),
			)
			// its agent's terminal goes on
			expect((yield* core.list).map(({ labels }) => labels?.[SESSION_LABEL])).toContain(id)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"carries a session on in its worktree: its conversation, or fresh where there is none",
		() =>
			Effect.gen(function* () {
				const id = fresh()
				const { repo, places } = repository()
				// a tool that writes down what it was started with, and has no conversation to go on with at first
				const tool = join(dirname(repo), "tool")
				writeFileSync(
					tool,
					'#!/bin/sh\n[ "$1" = --continue ] && [ ! -e talked.txt ] && exit 1\necho "got $*" >> got.txt\nread -r line\n',
					{ mode: 0o755 },
				)
				const { bridge, core, sessions, carried } = yield* setUp(
					[id],
					[tool],
					repo,
					undefined,
					places,
				)
				const be = (to: Partial<MachineSession>) => {
					const [session] = sessions
					if (session !== undefined) {
						sessions[0] = { ...session, ...to }
					}
				}
				const its = Effect.map(core.list, (all) =>
					all.filter(({ labels }) => labels?.[SESSION_LABEL] === id),
				)
				be({ harness: "claude-code" })
				yield* bridge.reconcile
				const [{ cwd = "" } = {}] = yield* its
				const got = () =>
					existsSync(join(cwd, "got.txt")) ? readFileSync(join(cwd, "got.txt"), "utf8") : ""
				const wrote = (line: string) =>
					Effect.sync(got).pipe(
						Effect.repeat({
							until: (said) => said.endsWith(`${line}\n`),
							schedule: Schedule.spaced("50 millis"),
						}),
						Effect.timeout("15 seconds"),
					)
				yield* wrote("got ")
				const over = Effect.gen(function* () {
					for (const { address } of yield* its) {
						yield* core.kill(address)
					}
					yield* bridge.reconcile
					expect(sessions[0]?.state).toBe("ended")
				})
				yield* over
				be({ carry: { id: "c1", how: { _tag: "Continue" } } })
				yield* bridge.reconcile
				yield* wrote("got \ngot ")
				writeFileSync(join(cwd, "talked.txt"), "yes\n")
				yield* over
				be({ carry: { id: "c2", how: { _tag: "Continue" } } })
				yield* bridge.reconcile
				yield* wrote("got --continue")
				yield* over
				be({ carry: { id: "c3", how: { _tag: "Fresh", prompt: "now the tests" } } })
				yield* bridge.reconcile
				yield* wrote("got -- now the tests")
				expect(carried.map(({ _tag }) => _tag)).toEqual(["Started", "Started", "Started"])
				const now = yield* its
				expect(now.map((each) => [each.address, each.cwd])).toEqual([[sessions[0]?.terminal, cwd]])
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("ends a session whose program cannot start here, once, and starts no terminal", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { core, bridge, sessions, whys } = yield* setUp(
				[id],
				["/nonexistent/kira-test-program"],
			)
			yield* bridge.reconcile
			expect([sessions[0]?.state, sessions[0]?.terminal]).toEqual(["ended", null])
			// the tool is what is missing: the folder is there
			expect(whys.get(id)).toBe("tool_missing")
			// it is not tried again
			yield* bridge.reconcile
			expect((yield* core.list).some((each) => each.labels?.[SESSION_LABEL] === id)).toBe(false)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("says the folder is missing when it is, whatever the tool", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { bridge, sessions, whys } = yield* setUp([id], ["sh"], "/nonexistent/kira-test-dir")
			yield* bridge.reconcile
			expect([sessions[0]?.state, whys.get(id)]).toEqual(["ended", "folder_missing"])
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"starts a project's session in the folder kept for it, and others where it was started",
		() =>
			Effect.gen(function* () {
				const kept = yield* Effect.promise(() => mkdtemp(join(tmpdir(), "kira-kept-")))
				const mapped = yield* setUp([fresh()], ["sh"], tmpdir(), { p1: kept })
				yield* mapped.bridge.reconcile
				expect(mapped.sessions[0]?.terminal).not.toBeNull()
				expect(mapped.logged.join("\n")).toContain(`in ${kept} (kept for Billing)`)
				// a project this machine keeps no folder for starts where the connector was started
				const unmapped = yield* setUp([fresh()], ["sh"], tmpdir(), { other: kept })
				yield* unmapped.bridge.reconcile
				expect(unmapped.logged.join("\n")).toContain(`in ${tmpdir()}`)
				expect(unmapped.logged.join("\n")).not.toContain("kept for")
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"never falls back when a project's kept folder is gone: the session ends, folder missing",
		() =>
			Effect.gen(function* () {
				const id = fresh()
				const { core, bridge, sessions, whys } = yield* setUp([id], ["sh"], tmpdir(), {
					p1: "/nonexistent/kira-kept-folder",
				})
				yield* bridge.reconcile
				expect([sessions[0]?.state, sessions[0]?.terminal, whys.get(id)]).toEqual([
					"ended",
					null,
					"folder_missing",
				])
				expect((yield* core.list).some((each) => each.labels?.[SESSION_LABEL] === id)).toBe(false)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("tells the board how a session stands, and that it ended with its terminal", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { core, bridge, sessions } = yield* setUp([id])
			yield* bridge.reconcile
			// a shell reports nothing of itself: it sits at its prompt
			expect(sessions[0]?.state).toBe("idle")
			yield* core.kill(sessions[0]?.terminal ?? "")
			yield* bridge.reconcile.pipe(
				Effect.repeat({
					until: () => sessions[0]?.state === "ended",
					schedule: Schedule.spaced("100 millis"),
				}),
				Effect.timeout("10 seconds"),
			)
			expect(sessions[0]?.state).toBe("ended")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("gives each session in a repository a worktree of its own, and says where", () =>
		Effect.gen(function* () {
			const { repo, places } = repository()
			const [one, two] = [fresh(), fresh()]
			const { core, bridge, housed } = yield* setUp([one, two], ["sh"], repo, undefined, places)
			yield* bridge.reconcile
			const terminals = yield* core.list
			const [first, second] = [housed.get(one), housed.get(two)]
			expect(first?._tag).toBe("Worktree")
			expect(second?._tag).toBe("Worktree")
			expect(first).not.toEqual(second)
			// each terminal is in its own worktree, and neither in the folder
			expect(cwdOf(one, terminals)).toBe(first?._tag === "Worktree" ? first.path : "")
			expect(cwdOf(two, terminals)).toBe(second?._tag === "Worktree" ? second.path : "")
			expect(cwdOf(one, terminals)).not.toBe(repo)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"answers kira's question for one changed file under the number it was asked, and in words where it cannot",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { bridge, housed, say, answered } = yield* setUp(
					[id],
					["sh"],
					repo,
					undefined,
					places,
				)
				yield* bridge.reconcile
				const place = housed.get(id)
				const worktree = place?._tag === "Worktree" ? place.path : ""
				writeFileSync(join(worktree, "a.txt"), "one\ntwo\n")
				yield* say({ _tag: "patch", ask: 7, session: id, path: "a.txt" })
				expect(yield* answered(7)).toEqual({ _tag: "Shown", before: "one\n", after: "one\ntwo\n" })
				// a file its work did not change, and a session it does not keep: said, not left unanswered
				yield* say({ _tag: "patch", ask: 8, session: id, path: "../a.txt" })
				expect((yield* answered(8))?._tag).toBe("Failed")
				yield* say({ _tag: "patch", ask: 9, session: "code_nobody", path: "a.txt" })
				expect((yield* answered(9))?._tag).toBe("Failed")
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"puts an archived session's worktree away once its terminal is over, and brings it back",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { core, bridge, sessions, archived, housed } = yield* setUp(
					[id],
					["sh"],
					repo,
					undefined,
					places,
				)
				yield* bridge.reconcile
				const place = housed.get(id)
				const worktree = place?._tag === "Worktree" ? place.path : ""
				writeFileSync(join(worktree, "new.txt"), "only here\n")
				const live = sessions.splice(0)
				// not among the live ones is not the same as archived, and one still running is left alone
				yield* bridge.reconcile
				archived.push(id)
				yield* bridge.reconcile
				expect(existsSync(join(worktree, "new.txt"))).toBe(true)
				for (const terminal of yield* core.list) {
					if (terminal.labels?.[SESSION_LABEL] === id) {
						yield* core.kill(terminal.address)
					}
				}
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => !existsSync(worktree),
						schedule: Schedule.spaced("50 millis"),
					}),
					Effect.timeout("15 seconds"),
				)
				expect(housed.get(id)).toMatchObject({ _tag: "Cleared", saved: true })
				archived.splice(0)
				sessions.push(...live.map((each) => ({ ...each, terminal: "t0", state: "ended" as const })))
				yield* bridge.reconcile
				expect(readFileSync(join(worktree, "new.txt"), "utf8")).toBe("only here\n")
				expect(housed.get(id)).toMatchObject(place ?? {})
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("a machine that keeps no worktrees says so when asked for a file", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { say, answered } = yield* setUp([id])
			yield* say({ _tag: "patch", ask: 1, session: id, path: "a.txt" })
			expect(yield* answered(1)).toEqual({
				_tag: "Failed",
				why: "This machine keeps no worktrees.",
			})
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("when a terminal ends, clears a worktree left untouched and keeps one with work", () =>
		Effect.gen(function* () {
			const { repo, places } = repository()
			const [idle, busy] = [fresh(), fresh()]
			const { core, bridge, sessions, housed } = yield* setUp(
				[idle, busy],
				["sh"],
				repo,
				undefined,
				places,
			)
			yield* bridge.reconcile
			const worked = housed.get(busy)
			writeFileSync(join(worked?._tag === "Worktree" ? worked.path : repo, "made.txt"), "work\n")
			for (const session of sessions) {
				yield* core.kill(session.terminal ?? "")
			}
			yield* bridge.reconcile.pipe(
				Effect.repeat({
					until: () => sessions.every((each) => each.state === "ended"),
					schedule: Schedule.spaced("100 millis"),
				}),
				Effect.timeout("10 seconds"),
			)
			yield* bridge.reconcile
			expect(housed.get(idle)).toEqual({ _tag: "Cleared", branch: `kira/${idle}` })
			expect(housed.get(busy)).toMatchObject(worked ?? {})
			expect(existsSync(join(worked?._tag === "Worktree" ? worked.path : "", "made.txt"))).toBe(
				true,
			)
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"says what a session's work changed while it goes, and as it was left when it ended",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { core, bridge, sessions, housed, worked } = yield* setUp(
					[id],
					["sh"],
					repo,
					undefined,
					places,
				)
				yield* bridge.reconcile
				expect(worked.get(id)).toEqual({ files: [], more: 0 })
				const place = housed.get(id)
				const path = place?._tag === "Worktree" ? place.path : repo
				writeFileSync(join(path, "made.txt"), "work\n")
				yield* core.kill(sessions[0]?.terminal ?? "")
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => sessions.every((each) => each.state === "ended"),
						schedule: Schedule.spaced("100 millis"),
					}),
					Effect.timeout("10 seconds"),
				)
				yield* bridge.reconcile
				expect(worked.get(id)).toEqual({
					files: [
						{
							path: "made.txt",
							kind: "added",
							lines: { added: 1, removed: 0 },
							// which version of it this is: its size and when it was changed
							mark: expect.any(String),
						},
					],
					more: 0,
				})
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"says a session's work again to a kira it could not reach, and never again to one built before it",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { core, bridge, sessions, asked, worked } = yield* setUp(
					[id],
					["sh"],
					repo,
					undefined,
					places,
				)
				asked.refuses = 503
				yield* bridge.reconcile
				const unreached = asked.worked
				expect(unreached).toBe(1)
				// ended, so it is due at every reading: said again while kira cannot be reached
				yield* core.kill(sessions[0]?.terminal ?? "")
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => sessions.every((each) => each.state === "ended"),
						schedule: Schedule.spaced("100 millis"),
					}),
					Effect.timeout("10 seconds"),
				)
				expect(asked.worked).toBeGreaterThan(unreached)
				asked.refuses = 404
				yield* bridge.reconcile
				const refused = asked.worked
				yield* bridge.reconcile
				yield* bridge.reconcile
				expect(asked.worked).toBe(refused)
				expect(worked.size).toBe(0)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"says a place again to a kira it could not reach, and not to one built before places",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { bridge, asked, housed } = yield* setUp([id], ["sh"], repo, undefined, places)
				asked.refuses = 503
				yield* bridge.reconcile
				yield* bridge.reconcile
				// on starting, and again at each reading after
				const unreached = asked.housed
				expect(unreached).toBeGreaterThanOrEqual(3)
				asked.refuses = 404
				yield* bridge.reconcile
				const refused = asked.housed
				expect(refused).toBeGreaterThan(unreached)
				yield* bridge.reconcile
				yield* bridge.reconcile
				expect(asked.housed).toBe(refused)
				expect(housed.size).toBe(0)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"sends what a session's terminal showed while it goes, and once more as it was left when it ended",
		() =>
			Effect.gen(function* () {
				const id = fresh()
				// read at every reading here, so the test need not wait out the minutes between two
				const { core, bridge, sessions, say, keys, until, shown, asked } = yield* setUp(
					[id],
					["sh"],
					tmpdir(),
					undefined,
					undefined,
					0,
				)
				yield* bridge.reconcile
				const terminal = sessions[0]?.terminal ?? ""
				yield* Effect.addFinalizer(() => Effect.ignore(core.remove(terminal)))
				yield* say({ _tag: "open", view: 1, terminal, steer: true, cols: 80, rows: 24 })
				yield* until(1, (state) => state.sized)
				yield* keys(1, "echo first-$((40+2))\r")
				yield* until(1, (state) => state.shown.includes("first-42"))
				// while it goes: read at a reading, and what has not changed is not sent again
				yield* bridge.reconcile
				expect(shown.get(id)).toContain("first-42")
				const once = asked.shown
				yield* bridge.reconcile
				expect(asked.shown).toBe(once)
				yield* keys(1, "echo last-$((1+1))\r")
				yield* until(1, (state) => state.shown.includes("last-2"))
				// its terminal ends: what it showed at the last is sent, though the terminal is gone from the live ones
				yield* core.kill(terminal)
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => sessions.every((each) => each.state === "ended"),
						schedule: Schedule.spaced("100 millis"),
					}),
					Effect.timeout("10 seconds"),
				)
				yield* bridge.reconcile
				expect(shown.get(id)).toContain("first-42")
				expect(shown.get(id)).toContain("last-2")
				// sent once as it was left: nothing more is read of a terminal that is over
				const left = asked.shown
				yield* bridge.reconcile
				yield* bridge.reconcile
				expect(asked.shown).toBe(left)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"sends what a terminal showed again to a kira it could not reach, and never again to one built before it",
		() =>
			Effect.gen(function* () {
				const id = fresh()
				const { core, bridge, sessions, say, keys, until, shown, asked } = yield* setUp(
					[id],
					["sh"],
					tmpdir(),
					undefined,
					undefined,
					0,
				)
				asked.refuses = 503
				yield* bridge.reconcile
				const terminal = sessions[0]?.terminal ?? ""
				yield* Effect.addFinalizer(() => Effect.ignore(core.remove(terminal)))
				yield* say({ _tag: "open", view: 1, terminal, steer: true, cols: 80, rows: 24 })
				yield* until(1, (state) => state.sized)
				yield* keys(1, "echo kept-$((40+2))\r")
				yield* until(1, (state) => state.shown.includes("kept-42"))
				yield* bridge.reconcile
				const unreached = asked.shown
				expect(unreached).toBeGreaterThanOrEqual(1)
				// not taken, so it is sent again at the next reading, and after it ended too
				yield* bridge.reconcile
				expect(asked.shown).toBe(unreached + 1)
				yield* core.kill(terminal)
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => sessions.every((each) => each.state === "ended"),
						schedule: Schedule.spaced("100 millis"),
					}),
					Effect.timeout("10 seconds"),
				)
				const ended = asked.shown
				yield* bridge.reconcile
				expect(asked.shown).toBeGreaterThan(ended)
				asked.refuses = 404
				yield* bridge.reconcile
				const refused = asked.shown
				yield* bridge.reconcile
				yield* bridge.reconcile
				expect(asked.shown).toBe(refused)
				expect(shown.size).toBe(0)
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	// the whole loop of a session on a machine, with a stand-in for its tool: started on its first
	// words, a file changed and said as Changes, words typed later reach it, it ends from its
	// terminal, and what it showed last is sent as it was left
	it.live(
		"a stand-in tool takes its first words, changes a file, hears what is typed, ends, and leaves its screen",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const { core, bridge, sessions, say, keys, until, housed, worked, shown } = yield* setUp(
					[id],
					standIn(),
					repo,
					undefined,
					places,
					0,
				)
				const waiting = sessions[0]
				if (waiting !== undefined) {
					sessions[0] = { ...waiting, prompt: "-fix the login bug" }
				}
				yield* bridge.reconcile
				const terminal = sessions[0]?.terminal ?? ""
				expect(terminal).not.toBe("")
				yield* Effect.addFinalizer(() => Effect.ignore(core.remove(terminal)))
				const place = housed.get(id)
				expect(place?._tag).toBe("Worktree")
				const path = place?._tag === "Worktree" ? place.path : repo
				yield* say({ _tag: "open", view: 1, terminal, steer: true, cols: 80, rows: 24 })
				// its first words reach it as words, though they begin with "-"
				yield* until(1, (state) => state.shown.includes("stand-in started on: -fix the login bug"))
				expect(readFileSync(join(path, "first.txt"), "utf8")).toBe("-fix the login bug\n")
				// what it changed is said as its Changes
				yield* bridge.reconcile
				expect(worked.get(id)?.files.map((file) => file.path)).toEqual(["first.txt"])
				// words typed later reach it
				yield* keys(1, "and the logout one\r")
				yield* until(1, (state) => state.shown.includes("stand-in heard: and the logout one"))
				expect(readFileSync(join(path, "said.txt"), "utf8")).toBe("and the logout one\n")
				// it ends from its terminal: the board hears it ended
				yield* keys(1, "/exit\r")
				yield* bridge.reconcile.pipe(
					Effect.repeat({
						until: () => sessions.every((each) => each.state === "ended"),
						schedule: Schedule.spaced("100 millis"),
					}),
					Effect.timeout("10 seconds"),
				)
				yield* bridge.reconcile
				// as it was left: both files in its Changes, and what it showed last
				expect(worked.get(id)?.files.map((file) => file.path)).toEqual(["first.txt", "said.txt"])
				expect(shown.get(id)).toContain("stand-in heard: and the logout one")
				expect(shown.get(id)).toContain("stand-in done")
				expect(housed.get(id)).toMatchObject(place ?? {})
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live(
		"keeps a session's files as each turn of its agent began",
		() =>
			Effect.gen(function* () {
				const { repo, places } = repository()
				const id = fresh()
				const script = join(dirname(repo), "turns.sh")
				// says it works on each line it is told, takes a while, then writes it down and says it is done
				writeFileSync(
					script,
					[
						String.raw`printf '\033]7501;state=idle\033\\'`,
						"while IFS= read -r line; do",
						String.raw`  printf '\033]7501;state=working\033\\'; sleep 6`,
						String.raw`  printf '%s\n' "$line" >> said.txt; printf '\033]7501;state=done\033\\'`,
						"done",
					].join("\n"),
				)
				const { core, bridge, sessions, housed, say, turned } = yield* setUp(
					[id],
					["sh", script],
					repo,
					undefined,
					places,
				)
				yield* bridge.reconcile
				const place = housed.get(id)
				const path = place?._tag === "Worktree" ? place.path : ""
				const terminal = sessions[0]?.terminal ?? ""
				const checkpoints = makeCheckpoints(git, here.files)
				const before = (number: number) =>
					checkpoints.list({ top: repo, path }, id).pipe(
						Effect.repeat({
							until: (all) => all.some((each) => each.number === number),
							schedule: Schedule.spaced("200 millis"),
						}),
						Effect.timeout("20 seconds"),
						Effect.andThen(git(repo, ["show", `refs/kira/turns/${id}/0000000${number}:said.txt`])),
						Effect.map(({ out }) => out),
					)
				const heard = (words: string) =>
					Effect.sync(
						() =>
							existsSync(join(path, "said.txt")) &&
							readFileSync(join(path, "said.txt"), "utf8").includes(words),
					).pipe(
						Effect.repeat({ until: (is) => is, schedule: Schedule.spaced("200 millis") }),
						Effect.timeout("20 seconds"),
					)
				yield* core.send(terminal, "one", { onlyIdle: false })
				expect(yield* before(1)).toBe("")
				yield* heard("one")
				yield* Effect.sleep("2 seconds")
				yield* core.send(terminal, "two", { onlyIdle: false })
				expect(yield* before(2)).toBe("one\n")
				/** Asks to go back to before the second turn, and waits for the answer. */
				const back = (now: string, answers: number) =>
					say({
						_tag: "turns",
						ask: answers,
						session: id,
						want: { _tag: "PutBack", turn: 2, now },
					}).pipe(
						Effect.andThen(
							Effect.sync(() => turned.length).pipe(
								Effect.repeat({
									until: (count) => count === answers,
									schedule: Schedule.spaced("100 millis"),
								}),
								Effect.timeout("20 seconds"),
							),
						),
						Effect.map(() => turned.at(-1)),
					)
				// while its agent works it is refused before anything is looked at
				expect(yield* back("0".repeat(40), 1)).toEqual({ _tag: "Not", why: "working" })
				yield* heard("two")
				yield* Effect.sleep("2 seconds")
				const now = (yield* checkpoints.treeNow({ top: repo, path })) ?? ""
				expect(yield* back(now, 2)).toMatchObject({ _tag: "PutBack", work: { more: 0 } })
				expect(readFileSync(join(path, "said.txt"), "utf8")).toBe("one\n")
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
		90_000,
	)

	it.live("lets a view that steers type, and a view that only watches see", () =>
		Effect.gen(function* () {
			const id = fresh()
			const { bridge, sessions, say, keys, until } = yield* setUp([id])
			yield* bridge.reconcile
			const terminal = sessions[0]?.terminal ?? ""
			yield* say({ _tag: "open", view: 1, terminal, steer: true, cols: 80, rows: 24 })
			yield* say({ _tag: "open", view: 2, terminal, steer: false, cols: 80, rows: 24 })
			yield* until(1, (state) => state.sized)
			yield* until(2, (state) => state.sized)
			// the watcher's keys go nowhere; the owner's run
			yield* keys(2, "echo watcher-$((1+1))\r")
			yield* keys(1, "echo owner-$((40+2))\r")
			const watched = yield* until(2, (state) => state.shown.includes("owner-42"))
			expect(watched.shown).not.toContain("watcher-2")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)

	it.live("will not show a terminal it did not start for a session", () =>
		Effect.gen(function* () {
			const { core, say, until } = yield* setUp([])
			const other = yield* core.run({ argv: ["sh"], cwd: tmpdir() })
			yield* Effect.addFinalizer(() =>
				Effect.ignore(Effect.andThen(core.kill(other.address), core.remove(other.address))),
			)
			yield* say({
				_tag: "open",
				view: 7,
				terminal: other.address,
				steer: true,
				cols: 80,
				rows: 24,
			})
			const refused = yield* until(7, (state) => state.closed !== null)
			expect(refused.closed).toBe("That terminal is not a kira session's.")
			expect(refused.shown).toBe("")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
