import { NodeServices } from "@effect/platform-node"
import { describe, expect, it } from "@effect/vitest"
import { packView, readFromMachine, unpackView } from "@kira/wire/Machine"
import type { ToMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { execFileSync } from "node:child_process"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeBridge, SESSION_LABEL } from "../src/Bridge.ts"
import type { MachineSession } from "../src/Bridge.ts"
import { connectCore } from "../src/Core.ts"

/** These run against herdr-core itself, so they need it on this machine. */
const installed = (() => {
	try {
		execFileSync("hc", ["--version"], { stdio: "ignore" })
		return true
	} catch {
		return false
	}
})()

const utf8 = new TextEncoder()
const text = new TextDecoder()
let made = 0
const fresh = () => `code_test_${process.pid}_${++made}`

/** A bridge over the real core, a board that keeps what it was told, and a line held by the test. */
const setUp = (
	waiting: ReadonlyArray<string>,
	shell: ReadonlyArray<string> = ["sh"],
	cwd: string = tmpdir(),
	/** The folders this machine keeps, by project id; every waiting session is filed under "p1". */
	folders?: Record<string, string>,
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
		/** What the bridge said it did. */
		const logged: Array<string> = []
		/** Why each session that could not start was said not to have. */
		const whys = new Map<string, string>()
		const bridge = yield* makeBridge(
			core,
			{
				sessions: Effect.sync(() => [...sessions]),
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
				commands: { shell },
				log: (line) => Effect.sync(() => void logged.push(line)),
				...(folders === undefined
					? {}
					: { folderOf: (project: string) => Effect.succeed(folders[project]) }),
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
		return { core, bridge, sessions, say, keys, until, whys, logged }
	})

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
			expect(refused.closed).toBe("That terminal is not a Kira session's.")
			expect(refused.shown).toBe("")
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	)
})
