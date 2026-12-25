import { NodeServices } from "@effect/platform-node"
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import type { RunState } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as Schedule from "effect/Schedule"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs"
import { createServer } from "node:net"
import type { Server } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { isAgreed, keepAgreed } from "../src/Agreed.ts"
import type { Arranging } from "../src/Arranging.ts"
import { homesOf, listenersIn, makeRunScripts } from "../src/RunScripts.ts"
import { saying, setUpWith } from "./fakeBridge.ts"

// A project's run script on this machine: a real shell in a folder of the test's own, what it writes
// kept here, and everything it started gone once it is stopped.

afterEach(() => {
	vi.unstubAllEnvs()
})

const scratch = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-run-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	return root
}
const tested = <E, R>(work: Effect.Effect<void, E, R>) =>
	work.pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Looks again until it is so. */
const until = <A, E, R>(look: Effect.Effect<A, E, R>, isSo: (found: A) => boolean) =>
	look.pipe(
		Effect.repeat({ until: isSo, schedule: Schedule.spaced("50 millis") }),
		Effect.timeout("20 seconds"),
	)
const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0)
		return true
	} catch {
		return false
	}
}
/** The process ids a script wrote in a file, one a line. */
const pidsIn = (file: string) =>
	existsSync(file)
		? readFileSync(file, "utf8")
				.split("\n")
				.flatMap((line) => (line === "" ? [] : [Number(line)]))
		: []

/** The runner, and what it said of each run that ended by itself. */
const runner = Effect.gen(function* () {
	const root = scratch()
	const over: Array<readonly [string, RunState]> = []
	const scripts = yield* makeRunScripts((_, run, state) =>
		Effect.sync(() => void over.push([run, state])),
	)
	const start = (session: string, script: string, id = `run_${session}`) =>
		scripts.start(session, { id, project: "p1", script, cwd: root, env: {} })
	/** what it wrote, once it wrote this many lines */
	const wrote = (session: string, lines: number, id = `run_${session}`) =>
		until(scripts.log(session, { run: id, after: 0 }), (told) =>
			told._tag === "Log" ? told.log.lines.length >= lines : true,
		)
	return { root, over, scripts, start, wrote }
})

describe("a port a run and another program may both hold", () => {
	const RUN = "p1\ng1\nf1\n"
	const OTHER = "p2\ng2\nf1\n"
	const homes = (said: string) => homesOf(listenersIn(said), 1, 5173)

	it("is the run's only where no other program could be the one that answers", () => {
		for (const [said, own] of [
			[`${RUN}tIPv4\nn127.0.0.1:5173`, ["127.0.0.1"]],
			[`${RUN}tIPv6\nn*:5173`, ["127.0.0.1", "::1"]],
			[`${RUN}tIPv4\nn*:5173`, ["127.0.0.1"]],
			// each at an address of its own
			[`${RUN}tIPv6\nn[::1]:5173\n${OTHER}tIPv4\nn127.0.0.1:5173`, ["::1"]],
			// both could hear it at 127.0.0.1
			[`${RUN}tIPv4\nn*:5173\n${OTHER}tIPv4\nn127.0.0.1:5173`, []],
			[`${RUN}tIPv6\nn*:5173\n${OTHER}tIPv4\nn127.0.0.1:5173`, ["::1"]],
			[`${RUN}tIPv4\nn127.0.0.1:5173\n${OTHER}tIPv6\nn*:5173`, []],
			// on another address of this computer, or another port
			[`${RUN}tIPv4\nn192.0.2.1:5173\n${OTHER}tIPv4\nn127.0.0.1:5173`, []],
			[
				`${RUN}tIPv4\nn127.0.0.1:5173\nf2\ntIPv4\nn*:80\n${OTHER}tIPv4\nn127.0.0.1:5174`,
				["127.0.0.1"],
			],
			[`${OTHER}tIPv4\nn127.0.0.1:5173`, []],
			["", []],
		] as const) {
			assert.deepStrictEqual(homes(said), [...own], said)
		}
	})

	it.live("is reached at the run's own address, and never at the other program's", () =>
		Effect.gen(function* () {
			const { scripts, start } = yield* runner
			const listen = `require("net").createServer().listen({host:"::1",port:+process.env.KIRA_PORT})`
			const state = yield* start("s1", `exec "${process.execPath}" -e '${listen}'`)
			const port = state._tag === "Going" ? state.port : 0
			yield* until(scripts.listens("s1", port, false), (host) => host === "::1")
			yield* Effect.acquireRelease(
				Effect.callback<Server>((resume) => {
					const other = createServer().listen({ host: "127.0.0.1", port }, () =>
						resume(Effect.succeed(other)),
					)
				}),
				(other) => Effect.sync(() => other.close()),
			)
			assert.strictEqual(yield* scripts.listens("s1", port, false), "::1")
			yield* scripts.stop("s1")
		}).pipe(tested),
	)
})

describe("a run script", () => {
	it.live("has what it writes kept, without what draws or looks like a secret", () =>
		Effect.gen(function* () {
			const { over, scripts, start, wrote } = yield* runner
			const script = String.raw`printf '\033[32mready\033[0m\n'; echo API_KEY=abc123 >&2; printf 'no end'; exit 3`
			yield* start("s1", script)
			const told = yield* wrote("s1", 3)
			assert.strictEqual(told._tag, "Log")
			if (told._tag === "Log") {
				assert.sameMembers([...told.log.lines], ["ready", "API_KEY=[hidden]", "no end"])
			}
			yield* until(
				Effect.sync(() => over.length),
				(ended) => ended === 1,
			)
			const [run, state] = over[0] ?? []
			assert.strictEqual(run, "run_s1")
			assert.deepInclude(state, { _tag: "Over", why: "exited", code: 3 })
			// it can still be read, from any line on; another run's cannot
			const rest = yield* scripts.log("s1", { run: "run_s1", after: 2 })
			assert.strictEqual(rest._tag === "Log" ? rest.log.lines.length : 0, 1)
			assert.deepStrictEqual(yield* scripts.log("s1", { run: "other", after: 0 }), { _tag: "Gone" })
		}).pipe(tested),
	)

	it.live("lets the first lines go once it wrote many, and says from where it answers", () =>
		Effect.gen(function* () {
			const { scripts, start } = yield* runner
			yield* start("s1", "seq 1 2600; sleep 30")
			const last = yield* until(scripts.log("s1", { run: "run_s1", after: 2599 }), (told) =>
				told._tag === "Log" ? told.log.lines.length === 1 : true,
			)
			assert.deepInclude(last, { _tag: "Log" })
			const first = yield* scripts.log("s1", { run: "run_s1", after: 0 })
			assert.strictEqual(first._tag, "Log")
			if (first._tag === "Log") {
				assert.strictEqual(first.log.from, 600)
				assert.strictEqual(first.log.lines[0], "601")
				assert.isTrue(first.log.more)
			}
			const end = yield* scripts.log("s1", { run: "run_s1", after: 0, last: 2 })
			assert.deepStrictEqual(end._tag === "Log" ? end.log.lines : [], ["2599", "2600"])
			yield* scripts.stop("s1")
		}).pipe(tested),
	)

	it.live(
		"is stopped with everything it started, even what won't end when asked",
		() =>
			Effect.gen(function* () {
				const { root, over, scripts, start } = yield* runner
				const file = join(root, "pids")
				yield* start(
					"s1",
					`(trap '' TERM; echo $$ >> pids; sh -c 'trap "" TERM; echo $$ >> pids; while :; do sleep 1; done') & sleep 60 & echo $! >> pids; wait`,
				)
				yield* until(
					Effect.sync(() => pidsIn(file).length),
					(count) => count === 3,
				)
				yield* scripts.stop("s1")
				yield* until(
					Effect.sync(() => pidsIn(file).filter(isAlive)),
					(left) => left.length === 0,
				)
				// who stopped it says so: it did not end by itself
				assert.deepStrictEqual(over, [])
				assert.isFalse(scripts.isGoing("s1"))
			}).pipe(tested),
		40_000,
	)

	it.live(
		"goes beside another session's, each on ports of its own, and says which answer",
		() =>
			Effect.gen(function* () {
				const { root, scripts, start } = yield* runner
				const server = join(root, "server.mjs")
				writeFileSync(
					server,
					`import { createServer } from "node:http"
createServer((_, answer) => answer.end("hi")).listen(Number(process.env.KIRA_PORT), "127.0.0.1")`,
				)
				const one = yield* start("s1", "node server.mjs")
				const two = yield* start("s2", "node server.mjs")
				const portOf = (state: RunState) => (state._tag === "Going" ? state.port : 0)
				assert.isAbove(portOf(one), 0)
				assert.isAtLeast(Math.abs(portOf(one) - portOf(two)), 10)
				const listening = yield* until(scripts.log("s2", { run: "run_s2", after: 0 }), (told) =>
					told._tag === "Log" ? told.log.ports.length > 0 : true,
				)
				assert.deepStrictEqual(listening._tag === "Log" ? listening.log.ports : [], [
					{ port: portOf(two), kept: true },
				])
				yield* scripts.stop("s1")
				assert.isTrue(scripts.isGoing("s2"))
				yield* scripts.stop("s2")
			}).pipe(tested),
		40_000,
	)
})

describe("a session's run, over the bridge", () => {
	const FAKE = fileURLToPath(new URL("./fakeAgent.ts", import.meta.url))
	const arranging: Arranging = {
		arrange: () => Effect.die("not asked of a bridge"),
		folderOf: () => Effect.undefined,
		branches: () => Effect.die("not asked of a bridge"),
		conversations: () => Effect.die("not asked of a bridge"),
		names: () => Effect.die("not asked of a bridge"),
		checkFolder: () => Effect.die("not asked of a bridge"),
		agentsOf: Effect.succeed([
			{ id: "fake", name: "Fake", command: `FAKE_ACP_MODE=ok bun ${FAKE}` },
		]),
	}
	/** Two sessions of one project at work here, neither with a run yet. */
	const working = Effect.gen(function* () {
		const root = scratch()
		mkdirSync(join(root, "work"))
		const seen = yield* setUpWith({
			arranging,
			cwd: join(root, "work"),
			agreed: {
				is: (project, text) => Effect.provide(isAgreed(project, text), NodeServices.layer),
			},
		})
		for (const id of ["r1", "r2"]) {
			seen.sessions.push({
				id,
				title: id,
				harness: "acp",
				agent: "fake",
				terminal: null,
				state: null,
				prompt: null,
				project: { id: "p1", title: "Web", repo: null },
			})
		}
		yield* seen.bridge.reconcile
		/** Asks for a run as kira does, and answers how the machine said it stands. */
		const wants = (session: string, script: string, more: { readonly alone?: boolean } = {}) =>
			seen.change(session, {
				run: {
					id: `run_${session}`,
					script,
					alone: more.alone === true,
					stopping: false,
					state: { _tag: "Sent" },
				},
			})
		const stands = (session: string) => seen.ran.findLast(([id]) => id === `run_${session}`)?.[1]
		return { ...seen, stands, wants, work: join(root, "work") }
	})

	it.live(
		"starts only the very script this machine's owner allowed, and is stopped as its session ends",
		() =>
			Effect.gen(function* () {
				const { bridge, change, sessions, stands, wants, work } = yield* working
				const script = "touch ran; echo hello; sleep 60"
				yield* keepAgreed("p1", { _tag: "Run", script: `${script} ` })
				wants("r1", script)
				yield* bridge.reconcile
				assert.deepStrictEqual(stands("r1"), { _tag: "Asks" })
				assert.isFalse(existsSync(join(work, "ran")))
				yield* keepAgreed("p1", { _tag: "Run", script })
				yield* bridge.reconcile
				assert.strictEqual(stands("r1")?._tag, "Going")
				const read = saying(bridge, {
					_tag: "runLog",
					ask: 1,
					session: "r1",
					want: { run: "run_r1", after: 0 },
				})
				const told = yield* until(read, (answer) =>
					answer._tag === "runLogged" && answer.told._tag === "Log"
						? answer.told.log.lines.length > 0
						: false,
				)
				assert.deepInclude(told._tag === "runLogged" && told.told._tag === "Log" && told.told.log, {
					from: 0,
					lines: ["hello"],
				})
				change("r1", { ending: true })
				yield* bridge.reconcile
				assert.deepInclude(stands("r1"), { _tag: "Over", why: "stopped" })
				assert.isDefined(sessions.find(({ id }) => id === "r1"))
			}).pipe(tested),
		60_000,
	)

	it.live(
		"goes beside another session's of its project, or takes its place where only one goes at a time",
		() =>
			Effect.gen(function* () {
				const { bridge, stands, wants } = yield* working
				const script = "sleep 60"
				yield* keepAgreed("p1", { _tag: "Run", script })
				wants("r1", script)
				wants("r2", script)
				yield* bridge.reconcile
				assert.strictEqual(stands("r1")?._tag, "Going")
				assert.strictEqual(stands("r2")?._tag, "Going")
				const seen = yield* working
				yield* keepAgreed("p1", { _tag: "Run", script })
				seen.wants("r1", script, { alone: true })
				yield* seen.bridge.reconcile
				seen.wants("r2", script, { alone: true })
				yield* seen.bridge.reconcile
				assert.deepInclude(seen.stands("r1"), { _tag: "Over", why: "replaced" })
				assert.strictEqual(seen.stands("r2")?._tag, "Going")
			}).pipe(tested),
		60_000,
	)
})
