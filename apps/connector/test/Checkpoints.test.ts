import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import {
	chmodSync,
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
import { makeCheckpoints } from "../src/Checkpoints.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { FILES_PUT_BACK } from "../src/TurnNotes.ts"
import { git, here } from "./machine.ts"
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
	const places = makeSessionPlaces(here)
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
			yield* places.turnBegins("code_a", 1)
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

	it.effect(
		"begins another session with the files and the branch as they were, and touches neither",
		() =>
			Effect.gen(function* () {
				const { places, repo, cwd } = yield* going
				yield* places.turnBegins("code_a", 1)
				put(cwd, "a.txt", "first turn\n")
				sh(cwd, "add", "a.txt")
				sh(cwd, "commit", "-q", "-m", "by the first turn")
				const then = sh(cwd, "rev-parse", "HEAD")
				put(cwd, "b.txt", "not committed\n")
				put(cwd, "new/made.txt", "made\n")
				yield* places.turnBegins("code_a", 4)
				put(cwd, "a.txt", "second turn\n")
				rmSync(join(cwd, "new/made.txt"))
				sh(cwd, "commit", "-q", "-am", "by the second turn")
				const first = [sh(cwd, "status", "--porcelain"), sh(cwd, "rev-parse", "HEAD")]

				const made = yield* places.fork("code_b", { session: "code_a", next: 4 })
				const at = made?.cwd ?? assert.fail("no place was made")
				assert.deepStrictEqual(
					["a.txt", "b.txt", "new/made.txt"].map((path) => held(at, path)),
					["first turn\n", "not committed\n", "made\n"],
				)
				assert.deepStrictEqual(
					[sh(at, "rev-parse", "HEAD"), sh(at, "branch", "--show-current")],
					[then, "kira/code_b"],
				)
				// what was not committed then is not now
				assert.deepStrictEqual(sh(at, "status", "--porcelain").split("\n"), ["M b.txt", "?? new/"])
				assert.deepStrictEqual(
					[sh(cwd, "status", "--porcelain"), sh(cwd, "rev-parse", "HEAD")],
					first,
				)
				// tried again, it is the same place
				put(at, "b.txt", "by the new one\n")
				assert.deepStrictEqual(yield* places.fork("code_b", { session: "code_a", next: 4 }), made)
				assert.strictEqual(held(at, "b.txt"), "by the new one\n")

				// from the last turn, as they are now
				const last = yield* places.fork("code_c", { session: "code_a", next: null })
				assert.strictEqual(held(last?.cwd ?? "", "a.txt"), "second turn\n")

				// none of a turn that is not kept, and nothing is left of trying
				assert.isUndefined(yield* places.fork("code_d", { session: "code_a", next: 7 }))
				assert.isUndefined(yield* places.fork("code_d", { session: "code_z", next: null }))
				assert.strictEqual(sh(repo, "branch", "--list", "kira/code_d"), "")
			}),
	)

	it.effect("is read against the turn after it, once there is one", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			yield* places.turnBegins("code_a", 1)
			put(cwd, "a.txt", "first turn\n")
			yield* places.turnBegins("code_a", 1)
			put(cwd, "b.txt", "second turn\n")
			const changed = (number: number) =>
				Effect.map(checkpoints.spanOf(at, "code_a", number), (span) =>
					sh(cwd, "diff-tree", "-r", "--name-only", span?.from ?? "", span?.to ?? ""),
				)
			assert.strictEqual(yield* changed(1), "a.txt")
			assert.strictEqual(yield* changed(2), "b.txt")
		}),
	)

	it.effect("is named by the message its turn began with", () =>
		Effect.gen(function* () {
			const { places, at } = yield* going
			yield* places.turnBegins("code_a", 1)
			yield* places.turnBegins("code_a", 8)
			assert.deepStrictEqual(
				(yield* checkpoints.list(at, "code_a")).map(({ number, said }) => [number, said]),
				[
					[2, 8],
					[1, 1],
				],
			)
		}),
	)

	it.effect(
		"has the agent told that files were put back, once, and not where that was undone",
		() =>
			Effect.gen(function* () {
				const { places, cwd, at } = yield* going
				const back = (turn: number) =>
					Effect.gen(function* () {
						const now = (yield* checkpoints.treeNow(at)) ?? ""
						return yield* checkpoints.putBack(at, "code_a", turn, now)
					})
				assert.deepStrictEqual(yield* places.turnBegins("code_a", 1), [])
				put(cwd, "a.txt", "by the agent\n")
				assert.strictEqual((yield* back(1))._tag, "Done")
				assert.deepStrictEqual(yield* places.turnBegins("code_a", 4), [FILES_PUT_BACK])
				put(cwd, "a.txt", "by the agent again\n")
				assert.deepStrictEqual(yield* places.turnBegins("code_a", 7), [])

				const undo = yield* back(3)
				assert.strictEqual(undo._tag, "Done")
				assert.strictEqual((yield* back(undo._tag === "Done" ? undo.kept : 0))._tag, "Done")
				assert.deepStrictEqual(yield* places.turnBegins("code_a", 10), [])
			}),
	)

	it.effect("tells the agent of files put back only where some were, once git has stopped", () =>
		Effect.gen(function* () {
			// a folder nothing can be written in, alone at first, then beside a file that can
			for (const [others, told] of [
				[[], []],
				[["a.txt"], [FILES_PUT_BACK]],
			] as const) {
				const { places, repo, cwd, at } = yield* going
				put(cwd, "shut/b.txt", "one\n")
				yield* places.turnBegins("code_a", 1)
				for (const path of ["shut/b.txt", ...others]) {
					put(cwd, path, "by the agent\n")
				}
				const shown = (yield* checkpoints.treeNow(at)) ?? ""
				chmodSync(join(cwd, "shut"), 0o555)
				const back = yield* checkpoints
					.putBack(at, "code_a", 1, shown)
					.pipe(Effect.ensuring(Effect.sync(() => chmodSync(join(cwd, "shut"), 0o755))))
				assert.deepStrictEqual(back, { _tag: "Not", why: "failed" })
				assert.strictEqual(held(cwd, "shut/b.txt"), "by the agent\n")
				assert.lengthOf(refs(repo).split("\n"), 1 + told.length)
				assert.deepStrictEqual(yield* places.turnBegins("code_a", 4), [...told])
			}
		}),
	)

	it.effect("puts the files back, and can be taken back itself", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			put(cwd, "untracked.txt", "mine\n")
			put(cwd, ".env", "KEY=mine\n")
			yield* places.turnBegins("code_a", 1)
			put(cwd, "a.txt", "by the agent\n")
			rmSync(join(cwd, "b.txt"))
			rmSync(join(cwd, "untracked.txt"))
			put(cwd, "made/deep.txt", "by the agent\n")
			sh(cwd, "add", "-A")
			sh(cwd, "commit", "-q", "-m", "by the agent")
			put(cwd, ".env", "KEY=changed\n")
			const head = sh(cwd, "rev-parse", "HEAD")

			const shown = (yield* checkpoints.treeNow(at)) ?? ""
			assert.deepStrictEqual(yield* checkpoints.putBack(at, "code_a", 1, shown), {
				_tag: "Done",
				kept: 2,
				now: (yield* checkpoints.treeNow(at)) ?? "",
			})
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
			assert.strictEqual((yield* checkpoints.putBack(at, "code_a", 2, again))._tag, "Done")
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
				yield* places.turnBegins("code_a", 1)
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

	it.effect("touches nothing when a file git ignores stands where a folder would come back", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			put(cwd, "built/one.txt", "in a folder\n")
			sh(cwd, "add", "-f", "built/one.txt")
			yield* places.turnBegins("code_a", 1)
			sh(cwd, "rm", "-q", "-r", "-f", "built")
			put(cwd, "built", "in no checkpoint\n")
			const now = (yield* checkpoints.treeNow(at)) ?? ""
			assert.deepStrictEqual(yield* checkpoints.putBack(at, "code_a", 1, now), {
				_tag: "Not",
				why: "in_the_way",
			})
			assert.strictEqual(held(cwd, "built"), "in no checkpoint\n")
		}),
	)

	it.effect("brings a folder back where a file git holds took its place, and the file again", () =>
		Effect.gen(function* () {
			const { places, cwd, at } = yield* going
			put(cwd, "notes/one.txt", "in a folder\n")
			yield* places.turnBegins("code_a", 1)
			sh(cwd, "clean", "-q", "-f", "-d", "notes")
			put(cwd, "notes", "a file now\n")
			const now = (yield* checkpoints.treeNow(at)) ?? ""
			const done = yield* checkpoints.putBack(at, "code_a", 1, now)
			assert.strictEqual(held(cwd, "notes/one.txt"), "in a folder\n")
			assert.strictEqual(done._tag, "Done")
			if (done._tag === "Done") {
				yield* checkpoints.putBack(at, "code_a", done.kept, done.now)
			}
			assert.strictEqual(held(cwd, "notes"), "a file now\n")
		}),
	)

	it.effect(
		"touches nothing when the files changed since they were shown, or one is in the way",
		() =>
			Effect.gen(function* () {
				const { places, cwd, at } = yield* going
				put(cwd, "built", "kept by git\n")
				sh(cwd, "add", "-f", "built")
				yield* places.turnBegins("code_a", 1)
				const shown = (yield* checkpoints.treeNow(at)) ?? ""
				put(cwd, "a.txt", "written since\n")
				assert.deepStrictEqual(yield* checkpoints.putBack(at, "code_a", 1, shown), {
					_tag: "Not",
					why: "changed",
				})
				assert.strictEqual(held(cwd, "a.txt"), "written since\n")

				// ignored from now on, so no checkpoint would hold what it has now
				sh(cwd, "rm", "-q", "--cached", "built")
				put(cwd, "built", "made again\n")
				const now = (yield* checkpoints.treeNow(at)) ?? ""
				assert.deepStrictEqual(yield* checkpoints.putBack(at, "code_a", 1, now), {
					_tag: "Not",
					why: "in_the_way",
				})
				assert.strictEqual(held(cwd, "built"), "made again\n")
				assert.strictEqual(held(cwd, "a.txt"), "written since\n")
				assert.deepStrictEqual(yield* checkpoints.putBack(at, "code_a", 9, now), {
					_tag: "Not",
					why: "gone",
				})
			}),
	)

	it.effect("goes with its worktree, and the oldest go before", () =>
		Effect.gen(function* () {
			const { places, repo, cwd } = yield* going
			const most = 30
			for (let turn = 1; turn <= most; turn += 1) {
				sh(repo, "update-ref", `refs/kira/turns/code_a/${String(turn).padStart(8, "0")}`, "HEAD")
			}
			yield* places.turnBegins("code_a", 1)
			const kept = yield* numbers(repo)
			assert.strictEqual(kept.length, most)
			assert.deepStrictEqual([kept[0], kept.at(-1)], [most + 1, 2])
			assert.strictEqual((yield* places.settle("code_a"))?._tag, "Cleared")
			assert.isFalse(existsSync(cwd))
			assert.strictEqual(refs(repo), "")
		}),
	)
})
