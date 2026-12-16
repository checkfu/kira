import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import type { RunState, RunWanted } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { createServer } from "node:net"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isAgreed, keepAgreed } from "../src/Agreed.ts"
import { allowing } from "../src/Allowing.ts"
import { portFor, portOf } from "../src/Ports.ts"
import { makePlaces } from "../src/Places.ts"
import { addressIn, makeRunning, SCRIPT_LABEL } from "../src/Running.ts"
import { here } from "./machine.ts"
import { saying, setUpWith } from "./fakeBridge.ts"

// A project's run script in a session, over a core held in memory: no script runs here, and what is
// pinned is which would, after whose word, on which ports, and what is stopped.

const RUN: RunWanted = {
	id: "r1",
	script: "bun dev",
	alone: false,
	stopping: false,
	state: { _tag: "Sent" },
}
const KIOSK = { id: "p1", title: "Kiosk" }

/** What is agreed to here is kept in a folder of the test's own. */
const keepsApart = () => {
	process.env["KIRA_CONFIG_DIR"] = mkdtempSync(join(tmpdir(), "kira-run-"))
}

/** Two sessions of a project at work here, s1 and s2. */
const setUp = Effect.gen(function* () {
	keepsApart()
	const made = yield* setUpWith({
		agreed: { is: (project, text) => Effect.provide(isAgreed(project, text), NodeServices.layer) },
	})
	made.change("s1", { project: KIOSK })
	made.sessions.push({
		id: "s2",
		title: "Other",
		harness: "shell",
		terminal: null,
		state: null,
		project: KIOSK,
	})
	yield* made.bridge.reconcile
	made.runs.length = 0
	/** The scripts that go now, each with the run it is of. */
	const going = () =>
		made
			.held()
			.flatMap(({ state, labels, address }) =>
				state === "live" && labels?.[SCRIPT_LABEL] !== undefined
					? [[labels[SCRIPT_LABEL], address]]
					: [],
			)
	const asks = (session: string, run: RunWanted) =>
		Effect.suspend(() => {
			made.change(session, { run })
			return made.bridge.reconcile
		})
	/** Its owner runs `kira-connector setup` here and types this. */
	const typesHere = (typed: string) =>
		Effect.gen(function* () {
			const said: Array<string> = []
			yield* allowing({
				sessions: made.sessions,
				is: isAgreed,
				keep: keepAgreed,
				say: (line) => Effect.sync(() => void said.push(line)),
				ask: () => Effect.succeed(typed),
			}).pipe(Effect.provide(NodeServices.layer))
			return said.join("\n")
		})
	const allow = (script: string) =>
		Effect.provide(keepAgreed(KIOSK.id, { _tag: "Run", script }), NodeServices.layer)
	const stopAsked = (session: string) => {
		const run = made.sessions.find((each) => each.id === session)?.run
		return run === null || run === undefined
			? Effect.void
			: asks(session, { ...run, stopping: true })
	}
	return { ...made, going, asks, typesHere, allow, stopAsked }
})
const tested = <E>(work: Effect.Effect<void, E, FileSystem.FileSystem>) =>
	work.pipe(Effect.provide(NodeServices.layer))

describe("a project's run script", () => {
	it.effect("runs only once its machine's owner typed yes to that very text here", () =>
		Effect.gen(function* () {
			const { asks, bridge, going, ran, typesHere, allow } = yield* setUp
			// a yes to the same text as a setup script is no yes to running it
			yield* Effect.provide(
				keepAgreed(KIOSK.id, { _tag: "Setup", plan: { script: "bun dev", copy: null } }),
				NodeServices.layer,
			)
			yield* asks("s1", RUN)
			yield* bridge.reconcile
			assert.deepStrictEqual(ran, [["r1", { _tag: "Asks" }]])
			yield* typesHere("y")
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [])
			assert.include(yield* typesHere("yes"), "  | bun dev")
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [["r1", "t3"]])
			// a changed script is another text, and asks again
			yield* allow("bun dev")
			yield* asks("s2", { ...RUN, id: "r2", script: "bun dev; rm x" })
			assert.deepStrictEqual(going(), [["r1", "t3"]])
			assert.deepStrictEqual(ran.at(-1), ["r2", { _tag: "Asks" }])
		}).pipe(Effect.scoped, tested),
	)

	it.effect("starts once, where its agent works, and says where its app answers", () =>
		Effect.gen(function* () {
			const { allow, asks, bridge, ran, runs, shows, told } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			const port = portOf("s1")
			assert.deepStrictEqual(
				runs.map(({ argv, cwd, env }) => [argv, cwd, env?.["KIRA_PORT"]]),
				[[["/bin/sh", "-c", "bun dev"], "/work", String(port)]],
			)
			shows.set("t3", `ready\n  Local: http://localhost:${port}/?token=abc\n`)
			yield* bridge.reconcile
			yield* bridge.reconcile
			const going = { _tag: "Going", terminal: "t3", port } as const
			assert.deepStrictEqual(ran, [
				["r1", { ...going, address: null }],
				["r1", { ...going, address: `http://localhost:${port}` }],
			])
			assert.strictEqual(runs.length, 1)
			// it is not taken for a session's agent
			assert.deepStrictEqual(told, ["idle", "idle"])
		}).pipe(Effect.scoped, tested),
	)

	it.effect("can be watched on the page, as its agent's terminal is", () =>
		Effect.gen(function* () {
			const { allow, asked, asks, bridge } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			yield* saying(bridge, {
				_tag: "open",
				view: 1,
				terminal: "t3",
				steer: false,
				cols: 80,
				rows: 24,
			})
			assert.include(asked.join("\n"), "attach t3")
		}).pipe(Effect.scoped, tested),
	)

	it.effect("is stopped alone, and nothing else here with it", () =>
		Effect.gen(function* () {
			const { allow, asks, asked, going, held, ran, state, stopAsked, bridge } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			yield* asks("s2", { ...RUN, id: "r2" })
			state.killFails = "busy"
			yield* stopAsked("s1")
			// not said to be over before it is
			assert.notStrictEqual(ran.at(-1)?.[1]._tag, "Over")
			state.killFails = null
			yield* bridge.reconcile
			assert.deepStrictEqual(
				asked.filter((each) => each.startsWith("kill")),
				["kill t3", "kill t3"],
			)
			assert.deepStrictEqual(going(), [["r2", "t4"]])
			assert.deepStrictEqual(ran.at(-1), [
				"r1",
				{ _tag: "Over", why: "stopped", code: null, output: "" },
			])
			assert.deepStrictEqual(
				held().map(({ address }) => address),
				["t1", "t2", "t4"],
			)
		}).pipe(Effect.scoped, tested),
	)

	it.effect("that ended says how, and leaves nothing here", () =>
		Effect.gen(function* () {
			const { allow, asks, bridge, ends, held, ran, runs, shows } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			shows.set("t3", "bun: not found")
			ends("t3", "exited", 127)
			yield* bridge.reconcile
			yield* bridge.reconcile
			assert.deepStrictEqual(ran.slice(1), [
				["r1", { _tag: "Over", why: "exited", code: 127, output: "bun: not found" }],
			])
			assert.strictEqual(runs.length, 1)
			assert.isUndefined(held().find(({ address }) => address === "t3"))
		}).pipe(Effect.scoped, tested),
	)

	it.effect("goes with its session, and with a run Kira wants no more", () =>
		Effect.gen(function* () {
			const { allow, asks, bridge, change, ends, going, ran } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			yield* asks("s2", { ...RUN, id: "r2" })
			ends("t1", "exited", 0)
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [["r2", "t4"]])
			assert.strictEqual(ran.at(-1)?.[0], "r1")
			change("s2", { run: undefined })
			yield* bridge.reconcile
			// a Kira that says nothing of runs wants nothing stopped
			assert.deepStrictEqual(going(), [["r2", "t4"]])
			change("s2", { run: null })
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [])
		}).pipe(Effect.scoped, tested),
	)
})

describe("a run whose machine went away", () => {
	it.effect("goes on in the one terminal it has when the connector is back", () =>
		Effect.gen(function* () {
			const { allow, asks, bridge, change, core, going, ran, runs, sessions, stopAsked } =
				yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			// this program starts over, and knows nothing of what it started
			const tell = (_: string, id: string, state: RunState) =>
				Effect.sync(() => void ran.push([id, state]))
			const back = makeRunning(core, tell, {
				places: undefined,
				agreed: { is: () => Effect.succeed(true) },
				size: () => ({ cols: 80, rows: 24 }),
				log: () => Effect.void,
			})
			const [agent] = yield* core.list
			yield* back(sessions, () => agent)
			// even where its word of the start never reached Kira
			change("s1", { run: RUN })
			yield* back(sessions, () => agent)
			assert.strictEqual(runs.length, 1)
			assert.deepInclude(ran.at(-1)?.[1], { _tag: "Going", terminal: "t3" })
			yield* stopAsked("s1")
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [])
		}).pipe(Effect.scoped, tested),
	)

	it.effect("is over where the machine started again, and runs again at a press", () =>
		Effect.gen(function* () {
			const { allow, asks, core, going, ran } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", RUN)
			const state = ran.at(-1)?.[1] ?? RUN.state
			yield* core.remove("t3")
			yield* asks("s1", { ...RUN, state })
			assert.deepInclude(ran.at(-1)?.[1], { _tag: "Over", why: "exited", code: null })
			yield* asks("s1", { ...RUN, id: "r2" })
			assert.deepStrictEqual(going(), [["r2", "t4"]])
		}).pipe(Effect.scoped, tested),
	)
})

describe("a run in a worktree that is to go", () => {
	it.live("is stopped before its worktree is removed", () =>
		Effect.gen(function* () {
			keepsApart()
			const repo = mkdtempSync(join(tmpdir(), "kira-run-repo-"))
			const git = (...args: ReadonlyArray<string>) =>
				execFileSync(
					"git",
					["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
					{ stdio: "ignore" },
				)
			git("init", "-q", "-b", "main")
			git("commit", "-q", "--allow-empty", "-m", "first")
			const { bridge, change, ends, held, runs } = yield* setUpWith({
				cwd: repo,
				places: makePlaces(here),
				agreed: { is: () => Effect.succeed(true) },
			})
			const cwd = runs[0]?.cwd ?? ""
			assert.isTrue(existsSync(cwd))
			change("s1", { project: KIOSK, run: RUN })
			yield* bridge.reconcile
			ends("t1", "exited", 0)
			yield* bridge.reconcile
			// nothing was left in it, so it goes: but not from under what ran there
			assert.isFalse(held().some(({ state }) => state === "live"))
			assert.isTrue(existsSync(cwd))
			yield* bridge.reconcile
			assert.isFalse(existsSync(cwd))
		}).pipe(Effect.scoped, tested),
	)
})

describe("the ports of a run", () => {
	it.effect("are the next ten when its own are taken, by a run or by anything else here", () =>
		Effect.gen(function* () {
			const { allow, asks, held, runs } = yield* setUp
			yield* allow("bun dev")
			const taken = portOf("s1") + 3
			const server = createServer()
			yield* Effect.callback<void>((resume) => {
				server.listen(taken, "127.0.0.1", () => resume(Effect.void))
			})
			yield* Effect.addFinalizer(() => Effect.sync(() => server.close()))
			yield* asks("s1", RUN)
			assert.strictEqual(runs[0]?.env?.["KIRA_PORT"], String(portOf("s1") + 10))
			// given to one that goes and answers nowhere yet, they are not given again
			assert.strictEqual(yield* portFor("s1", held()), portOf("s1") + 20)
		}).pipe(Effect.scoped, tested),
	)
})

describe("a project with one run at a time", () => {
	it.effect("has its others here stopped when one starts, and no other project's", () =>
		Effect.gen(function* () {
			const { allow, asks, bridge, change, going, ran } = yield* setUp
			yield* allow("bun dev")
			yield* asks("s1", { ...RUN, alone: true })
			// not for one that is still asked about
			yield* asks("s2", { ...RUN, id: "r2", alone: true, script: "other" })
			assert.deepStrictEqual(going(), [["r1", "t3"]])
			yield* asks("s2", { ...RUN, id: "r2", alone: true })
			yield* bridge.reconcile
			assert.deepStrictEqual(going(), [["r2", "t4"]])
			assert.deepInclude(
				ran.map(([id, state]) => [id, state._tag === "Over" ? state.why : state._tag]),
				["r1", "replaced"],
			)
			change("s1", { project: { id: "p2", title: "Site" } })
			yield* Effect.provide(
				keepAgreed("p2", { _tag: "Run", script: "bun dev" }),
				NodeServices.layer,
			)
			yield* asks("s1", { ...RUN, id: "r3", alone: true })
			assert.deepStrictEqual(going(), [
				["r2", "t4"],
				["r3", "t5"],
			])
		}).pipe(Effect.scoped, tested),
	)
})

describe("where an app answers", () => {
	it("is this computer and a port, and nothing that follows or leads elsewhere", () => {
		assert.strictEqual(addressIn("http://0.0.0.0:3000/a"), "http://localhost:3000")
		assert.strictEqual(
			addressIn("http://127.0.0.1:1 then HTTPS://localhost:2/x#k"),
			"https://localhost:2",
		)
		for (const text of [
			"http://localhost:pass@evil.example",
			"http://localhost.evil.example:80",
			"http://192.168.1.4:3000",
			"localhost:3000",
		]) {
			assert.isNull(addressIn(text))
		}
	})
})
