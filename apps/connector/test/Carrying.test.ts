import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import type { CarryHow } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makePlaces } from "../src/Places.ts"
import { here } from "./machine.ts"
import { setUpWith } from "./fakeBridge.ts"

// Carrying on a session where its agent left it: in real worktrees of a repository made for the test,
// over the core held in memory.

const ID = "code_a"
const TOOLS = { "claude-code": ["claude", "--model", "m"], codex: ["codex", "--no-daemon"] }

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
		encoding: "utf8",
		stdio: "pipe",
	})
const keepsApart = (root: string) => {
	process.env["KIRA_CONFIG_DIR"] = join(root, "config")
}

/** A session at work in its worktree, in t2, with a file in it that is not committed. */
const atWork = (harness = "claude-code") =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-carrying-")))
		keepsApart(root)
		const repo = join(root, "repo")
		mkdirSync(repo)
		sh(repo, "init", "-q", "-b", "main")
		writeFileSync(join(repo, "a.txt"), "one\n")
		sh(repo, "add", ".")
		sh(repo, "commit", "-q", "-m", "first")
		const on = yield* setUpWith({
			cwd: repo,
			places: makePlaces(here),
			commands: { shell: ["sh"], ...TOOLS },
			continuesIn: 0,
		})
		on.sessions.push({ id: ID, title: "Fix login", harness, terminal: null, state: null })
		yield* on.bridge.reconcile
		const cwd = on.runs.at(-1)?.cwd ?? ""
		writeFileSync(join(cwd, "mine.txt"), "not committed\n")
		const its = () => on.sessions.find(({ id }) => id === ID)
		const asks = (how: CarryHow, id = "c1") => {
			on.change(ID, { carry: { id, how } })
			return on.bridge.reconcile
		}
		return { ...on, cwd, its, asks }
	})
/** The same, once its agent is over. */
const ended = (harness?: string) =>
	Effect.gen(function* () {
		const on = yield* atWork(harness)
		on.ends("t2", "exited")
		yield* on.bridge.reconcile
		assert.strictEqual(on.its()?.state, "ended")
		return on
	})

const tested = <E>(work: Effect.Effect<void, E, FileSystem.FileSystem>) =>
	work.pipe(Effect.provide(NodeServices.layer))

describe("a session carried on where its agent left it", () => {
	it.live("goes on with its tool's last conversation, in the worktree it left", () =>
		Effect.gen(function* () {
			for (const [harness, argv] of [
				["claude-code", ["claude", "--model", "m", "--continue"]],
				["codex", ["codex", "--no-daemon", "resume", "--last"]],
			] as const) {
				const { asks, carried, cwd, its, runs, bridge, told } = yield* ended(harness)
				yield* asks({ _tag: "Continue" })
				assert.deepInclude(runs.at(-1), { argv, cwd })
				assert.deepStrictEqual(carried, [{ _tag: "Started", terminal: "t3" }])
				assert.strictEqual(its()?.terminal, "t3")
				// and stands as any from then on: it is not started again, and its work stays
				const { length } = runs
				yield* bridge.reconcile
				assert.strictEqual(runs.length, length)
				assert.notStrictEqual(told.at(-1), "ended")
				assert.isTrue(existsSync(join(cwd, "mine.txt")))
			}
		}).pipe(tested),
	)

	it.live("starts fresh there on its owner's words, which are no option of the tool's", () =>
		Effect.gen(function* () {
			const { asks, cwd, runs } = yield* ended()
			yield* asks({ _tag: "Fresh", prompt: "--help me finish" })
			assert.deepInclude(runs.at(-1), {
				argv: ["claude", "--model", "m", "--", "--help me finish"],
				cwd,
			})
		}).pipe(tested),
	)

	it.live("says the worktree is gone, and makes none", () =>
		Effect.gen(function* () {
			const { asks, carried, cwd, its, runs } = yield* ended()
			rmSync(cwd, { recursive: true })
			const { length } = runs
			yield* asks({ _tag: "Continue" })
			assert.deepStrictEqual(carried, [{ _tag: "Failed", why: "worktree_missing" }])
			assert.strictEqual(runs.length, length)
			assert.isFalse(existsSync(cwd))
			assert.deepInclude(its(), { terminal: "t2", state: "ended" })
		}).pipe(tested),
	)

	it.live("takes the place of the shell left after a restart, and of no agent", () =>
		Effect.gen(function* () {
			const { asks, asked, carried, held, replaced, says } = yield* atWork()
			says("t2", { state: "working" })
			yield* asks({ _tag: "Fresh", prompt: null })
			assert.deepStrictEqual(carried, [{ _tag: "Failed", why: "agent_there" }])
			replaced("t2")
			yield* asks({ _tag: "Continue" }, "c2")
			assert.deepStrictEqual(carried.at(-1), { _tag: "Started", terminal: "t4" })
			// only once the new one was up
			assert.isBelow(asked.indexOf("run t4"), asked.indexOf("kill t2"))
			assert.isUndefined(held().find(({ address }) => address === "t2"))
		}).pipe(tested),
	)

	it.live("keeps all as it was when its tool will not start", () =>
		Effect.gen(function* () {
			const { asks, asked, carried, cwd, replaced, state } = yield* atWork()
			replaced("t2")
			state.runFails = "claude: command not found"
			yield* asks({ _tag: "Continue" })
			assert.deepStrictEqual(carried, [{ _tag: "Failed", why: "tool_missing" }])
			assert.notInclude(asked, "kill t2")
			assert.isTrue(existsSync(join(cwd, "mine.txt")))
		}).pipe(tested),
	)

	it.live("ends what it started for an ask that was taken back", () =>
		Effect.gen(function* () {
			const { asks, bridge, change, held, its } = yield* ended()
			yield* asks({ _tag: "Continue" })
			// as if kira never took the word of it, and its owner took the ask back
			change(ID, { terminal: "t2", state: "ended" })
			yield* bridge.reconcile
			assert.deepStrictEqual(
				held().map(({ address }) => address),
				["t1"],
			)
			assert.strictEqual(its()?.terminal, "t2")
		}).pipe(tested),
	)
})
