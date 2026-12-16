import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"
import { execFileSync } from "node:child_process"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { makeCheckpoints, TURNS_KEPT } from "../src/Checkpoints.ts"
import type { Terminal } from "../src/Core.ts"
import { makePlaces } from "../src/Places.ts"
import { git, here } from "./machine.ts"
import { makeTurning } from "../src/Turning.ts"
import type { TurnTold, TurnWant } from "@kira/wire/MachineApi"

const AS = {
	PATH: process.env["PATH"],
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "t",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "t",
	GIT_COMMITTER_EMAIL: "t@example.com",
}
const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: AS, stdio: "pipe" }).trim()
const put = (root: string, path: string, text: string) => {
	mkdirSync(dirname(join(root, path)), { recursive: true })
	writeFileSync(join(root, path), text)
}
const held = (root: string, path: string) =>
	existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null

const checkpoints = makeCheckpoints(git, here.files)

/** A session going in a worktree of its own. */
const going = Effect.gen(function* () {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-turns-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const repo = join(root, "repo")
	mkdirSync(repo)
	sh(repo, "init", "-q", "-b", "main")
	put(repo, "a.txt", "one\n")
	put(repo, "b.txt", "one\n")
	put(repo, ".gitignore", ".env\nbuilt\n")
	sh(repo, "add", ".")
	sh(repo, "commit", "-q", "-m", "first")
	const places = makePlaces(here)
	const { cwd } = yield* places.house("code_a", repo)
	return { places, repo, cwd, at: { top: repo, path: cwd } }
})
const numbers = (top: string) =>
	Effect.map(checkpoints.list({ top, path: top }, "code_a"), (all) =>
		all.map(({ number }) => number),
	)
const refs = (repo: string) => sh(repo, "for-each-ref", "--format=%(refname)", "refs/kira/turns")

describe("a checkpoint of a session's worktree", () => {
	it.effect("holds what a turn began with, and leaves the branch and what is staged alone", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			put(cwd, "a.txt", "staged\n")
			sh(cwd, "add", "a.txt")
			put(cwd, "new/untracked.txt", "mine\n")
			put(cwd, ".env", "KEY=mine\n")
			const before = [sh(cwd, "status", "--porcelain"), sh(cwd, "rev-parse", "HEAD")]
			yield* places.turnBegins("code_a", "at_once")
			assert.deepStrictEqual(
				[sh(cwd, "status", "--porcelain"), sh(cwd, "rev-parse", "HEAD")],
				before,
			)

			put(cwd, "a.txt", "by the agent\n")
			rmSync(join(cwd, "new/untracked.txt"))
			put(cwd, "made.txt", "by the agent\n")
			const span = yield* checkpoints.spanOf(at, "code_a", 1)
			assert.deepStrictEqual(
				sh(cwd, "diff-tree", "-r", "--name-status", span?.from ?? "", span?.to ?? "").split("\n"),
				["M\ta.txt", "A\tmade.txt", "D\tnew/untracked.txt"],
			)
			assert.notInclude(sh(cwd, "ls-tree", "-r", "--name-only", span?.from ?? ""), ".env")
		}),
	)

	it.effect("is read against the turn after it, once there is one", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			yield* places.turnBegins("code_a", "at_once")
			put(cwd, "a.txt", "first turn\n")
			yield* places.turnEnds("code_a")
			yield* places.turnBegins("code_a", "at_once")
			put(cwd, "b.txt", "second turn\n")
			const changed = (number: number) =>
				Effect.map(checkpoints.spanOf(at, "code_a", number), (span) =>
					sh(cwd, "diff-tree", "-r", "--name-only", span?.from ?? "", span?.to ?? ""),
				)
			assert.strictEqual(yield* changed(1), "a.txt")
			assert.strictEqual(yield* changed(2), "b.txt")
		}),
	)

	it.effect("seen late is of the files as the last turn left them, and none is made twice", () =>
		Effect.gen(function* () {
			const { places, repo, cwd, at } = yield* going
			yield* places.turnEnds("code_a")
			put(cwd, "a.txt", "the turn has begun\n")
			yield* places.turnBegins("code_a", "late")
			yield* places.turnBegins("code_a", "late")
			assert.deepStrictEqual(yield* numbers(repo), [1])
			const span = yield* checkpoints.spanOf(at, "code_a", 1)
			assert.strictEqual(sh(cwd, "show", `${span?.from}:a.txt`), "one")
		}),
	)

	it.effect("puts the files back, and can be taken back itself", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			put(cwd, "untracked.txt", "mine\n")
			put(cwd, ".env", "KEY=mine\n")
			yield* places.turnBegins("code_a", "at_once")
			put(cwd, "a.txt", "by the agent\n")
			rmSync(join(cwd, "b.txt"))
			rmSync(join(cwd, "untracked.txt"))
			put(cwd, "made/deep.txt", "by the agent\n")
			sh(cwd, "add", "-A")
			sh(cwd, "commit", "-q", "-m", "by the agent")
			put(cwd, ".env", "KEY=changed\n")
			const head = sh(cwd, "rev-parse", "HEAD")

			const shown = (yield* checkpoints.treeNow(at)) ?? ""
			assert.strictEqual(yield* checkpoints.putBack(at, "code_a", 1, shown), "done")
			assert.deepStrictEqual(
				["a.txt", "b.txt", "untracked.txt", "made/deep.txt", ".env"].map((path) => held(cwd, path)),
				["one\n", "one\n", "mine\n", null, "KEY=changed\n"],
			)
			assert.strictEqual(sh(cwd, "rev-parse", "HEAD"), head)

			assert.deepStrictEqual(
				(yield* checkpoints.list(at, "code_a")).map(({ number, why }) => [number, why]),
				[
					[2, "put_back"],
					[1, "turn"],
				],
			)
			const again = (yield* checkpoints.treeNow(at)) ?? ""
			assert.strictEqual(yield* checkpoints.putBack(at, "code_a", 2, again), "done")
			assert.deepStrictEqual(
				["a.txt", "b.txt", "untracked.txt", "made/deep.txt"].map((path) => held(cwd, path)),
				["by the agent\n", null, null, "by the agent\n"],
			)
		}),
	)

	it.effect(
		"is read by its owner: what a turn changed, one file of it, and what going back would",
		() =>
			Effect.gen(function* () {
				const { places, cwd } = yield* going
				put(cwd, "cert.pem", "one\n")
				yield* places.turnBegins("code_a", "at_once")
				put(cwd, "a.txt", "one\ntwo\n")
				put(cwd, "cert.pem", "two\n")
				rmSync(join(cwd, "b.txt"))
				const ask = (want: TurnWant) => places.turns("code_a", want)
				const list = yield* ask({ _tag: "List" })
				assert.deepStrictEqual(
					list._tag === "List" ? list.turns.map(({ number, why }) => [number, why]) : list,
					[[1, "turn"]],
				)
				assert.deepStrictEqual(yield* ask({ _tag: "Read", turn: 1 }), {
					_tag: "Read",
					work: {
						files: [
							{ path: "a.txt", kind: "changed", lines: { added: 1, removed: 0 } },
							{ path: "b.txt", kind: "removed", lines: { added: 0, removed: 1 } },
							{ path: "cert.pem", kind: "changed", lines: null },
						],
						more: 0,
					},
				})
				const file = (path: string) => ask({ _tag: "File", turn: 1, path })
				assert.deepStrictEqual(yield* file("a.txt"), {
					_tag: "File",
					patch: { _tag: "Shown", before: "one\n", after: "one\ntwo\n" },
				})
				const tagOf = (told: TurnTold) => (told._tag === "File" ? told.patch._tag : told._tag)
				assert.strictEqual(tagOf(yield* file("cert.pem")), "Hidden")
				assert.strictEqual(tagOf(yield* file("../a.txt")), "Failed")
				assert.strictEqual(tagOf(yield* file(".gitignore")), "Failed")
				assert.deepStrictEqual(yield* ask({ _tag: "Read", turn: 7 }), { _tag: "Not", why: "gone" })

				const look = yield* ask({ _tag: "Look", turn: 1 })
				assert.deepStrictEqual(
					look._tag === "Look" ? look.work.files.map(({ path, kind }) => `${kind} ${path}`) : look,
					["changed a.txt", "added b.txt", "changed cert.pem"],
				)
				const now = look._tag === "Look" ? look.now : ""
				assert.strictEqual((yield* ask({ _tag: "PutBack", turn: 1, now }))._tag, "PutBack")
				assert.deepStrictEqual([held(cwd, "a.txt"), held(cwd, "b.txt")], ["one\n", "one\n"])
				assert.deepStrictEqual(yield* places.turns("code_nobody", { _tag: "List" }), {
					_tag: "Not",
					why: "no_worktree",
				})
			}),
	)

	it.effect(
		"touches nothing when the files changed since they were shown, or one is in the way",
		() =>
			Effect.gen(function* () {
				const { places, cwd, at } = yield* going
				put(cwd, "built", "kept by git\n")
				sh(cwd, "add", "-f", "built")
				yield* places.turnBegins("code_a", "at_once")
				const shown = (yield* checkpoints.treeNow(at)) ?? ""
				put(cwd, "a.txt", "written since\n")
				assert.strictEqual(yield* checkpoints.putBack(at, "code_a", 1, shown), "changed")
				assert.strictEqual(held(cwd, "a.txt"), "written since\n")

				// ignored from now on, so no checkpoint would hold what it has now
				sh(cwd, "rm", "-q", "--cached", "built")
				put(cwd, "built", "made again\n")
				const now = (yield* checkpoints.treeNow(at)) ?? ""
				assert.strictEqual(yield* checkpoints.putBack(at, "code_a", 1, now), "in_the_way")
				assert.strictEqual(held(cwd, "built"), "made again\n")
				assert.strictEqual(held(cwd, "a.txt"), "written since\n")
				assert.strictEqual(yield* checkpoints.putBack(at, "code_a", 9, now), "gone")
			}),
	)

	it.effect("goes with its worktree, and the oldest go before", () =>
		Effect.gen(function* () {
			const { places, repo, cwd } = yield* going
			for (let turn = 1; turn <= TURNS_KEPT; turn += 1) {
				sh(repo, "update-ref", `refs/kira/turns/code_a/${String(turn).padStart(8, "0")}`, "HEAD")
			}
			yield* places.turnBegins("code_a", "at_once")
			const kept = yield* numbers(repo)
			assert.strictEqual(kept.length, TURNS_KEPT)
			assert.deepStrictEqual([kept[0], kept.at(-1)], [TURNS_KEPT + 1, 2])
			yield* places.turnEnds("code_a")
			assert.include(refs(repo), "refs/kira/turns/code_a/rest")
			assert.strictEqual((yield* places.settle("code_a"))?._tag, "Cleared")
			assert.isFalse(existsSync(cwd))
			assert.strictEqual(refs(repo), "")
		}),
	)
})

const agent = (state: string, since = 0): Terminal => ({
	address: "t1",
	state: "live",
	status: { state },
	status_ms: since,
})

describe("where a turn begins and ends", () => {
	it.effect(
		"is read from how the agent stands, and a question in the middle is the same turn",
		() =>
			Effect.gen(function* () {
				const told: Array<string> = []
				const look = makeTurning({
					turnBegins: (session, seen) =>
						Effect.sync(() => {
							told.push(`${session} begins ${seen}`)
						}),
					turnEnds: (session) =>
						Effect.sync(() => {
							told.push(`${session} ends`)
						}),
				})
				const sees = (state: string, since = 0) => look([["code_a", agent(state, since)]])
				yield* sees("done")
				yield* sees("working")
				yield* sees("blocked")
				yield* sees("working")
				yield* sees("done")
				yield* sees("done")
				yield* TestClock.adjust("1 minute")
				yield* sees("working", 1000)
				// a terminal that is gone is forgotten
				yield* look([])
				yield* sees("working", 59_000)
				assert.deepStrictEqual(told, [
					"code_a ends",
					"code_a begins at_once",
					"code_a ends",
					"code_a begins late",
					"code_a begins at_once",
				])
			}),
	)
})
