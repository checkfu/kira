import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Stays } from "../src/Archiving.ts"
import { makePlaces, worktreesPath } from "../src/Places.ts"
import { git, here } from "./machine.ts"
import type { Git } from "../src/Places.ts"

// Against git itself: a session's worktree is put away when it is archived and comes back as it was.
// What is pinned is every file, what was staged, and that nothing goes that could not come back.

const AS = {
	...process.env,
	GIT_AUTHOR_NAME: "t",
	GIT_AUTHOR_EMAIL: "t@example.com",
	GIT_COMMITTER_NAME: "t",
	GIT_COMMITTER_EMAIL: "t@example.com",
}
const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: AS, stdio: "pipe" }).trim()

const put = (root: string, path: string, text: string | Uint8Array) => {
	mkdirSync(dirname(join(root, path)), { recursive: true })
	writeFileSync(join(root, path), text)
}

/** Every file under a folder with what it holds, but git's own and what an install fills again. */
const filesIn = (root: string, under = ""): ReadonlyArray<readonly [string, string]> =>
	readdirSync(join(root, under))
		.toSorted()
		.flatMap((name) => {
			const path = join(under, name)
			const found = lstatSync(join(root, path))
			if (name === ".git" || name === "node_modules") {
				return []
			}
			return found.isDirectory()
				? filesIn(root, path)
				: [
						[
							path,
							found.isSymbolicLink()
								? `-> ${readlinkSync(join(root, path))}`
								: `${found.mode & 0o111 ? "x" : "-"} ${readFileSync(join(root, path)).toString("base64")}`,
						] as const,
					]
		})

/** A session that ended in a worktree of its own, with this done in it. */
const ended = (work: (cwd: string, repo: string) => void, run: Git = git) =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-archiving-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		const repo = join(root, "repo")
		mkdirSync(repo)
		sh(repo, "init", "-q", "-b", "main")
		for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) {
			put(repo, name, "one\n")
		}
		put(repo, ".gitignore", "node_modules/\n.env\n*.log\nlocal/\n")
		sh(repo, "add", ".")
		sh(repo, "commit", "-q", "-m", "first")
		const places = makePlaces({ ...here, git: run })
		const { cwd } = yield* places.house("code_a", repo)
		work(cwd, repo)
		yield* places.settle("code_a")
		return { repo, places, cwd }
	})

/** Everything a person could have left in a worktree. */
const everything = (cwd: string) => {
	put(cwd, "committed.txt", "in a commit\n")
	sh(cwd, "add", ".")
	sh(cwd, "commit", "-q", "-m", "work nobody pushed")
	put(cwd, "a.txt", "staged\n")
	sh(cwd, "add", "a.txt")
	put(cwd, "a.txt", "staged, then changed again\n")
	put(cwd, "b.txt", "changed\n")
	rmSync(join(cwd, "c.txt"))
	sh(cwd, "rm", "-q", "d.txt")
	put(cwd, "new/deep.txt", "untracked\n")
	put(cwd, "new/note.log", "ignored, beside one that is not\n")
	put(cwd, "bytes.bin", new Uint8Array([0, 255, 10, 13]))
	put(cwd, "run.sh", "#!/bin/sh\n")
	chmodSync(join(cwd, "run.sh"), 0o755)
	put(cwd, "with space\tand ü.txt", "a name\n")
	symlinkSync("a.txt", join(cwd, "link"))
	put(cwd, ".env", "KEY=mine\n")
	chmodSync(join(cwd, ".env"), 0o600)
	put(cwd, "local/db.sqlite", "rows")
	put(cwd, "node_modules/x/index.js", "installed")
}

describe("an archived session's worktree", () => {
	for (const edit of ["files", "branch", "ignored", "untracked"] as const) {
		it.effect(
			"preserves a change after worktree creation: " + edit,
			() =>
				Effect.gen(function* () {
					const { places, cwd, repo } = yield* ended(everything)
					yield* places.putAway("code_a")
					const saved = sh(repo, "for-each-ref", "refs/kira")
					assert.isNotEmpty(saved)
					sh(repo, "worktree", "add", cwd, "kira/code_a")
					switch (edit) {
						case "files":
							put(cwd, "a.txt", "mine")
							put(cwd, "b.txt", "staged by me")
							sh(cwd, "add", "b.txt")
							break
						case "branch":
							sh(cwd, "switch", "-c", "different")
							break
						case "ignored":
							put(cwd, ".env", "private")
							break
						case "untracked":
							put(cwd, "new/deep.txt", "mine")
							break
					}
					const before = filesIn(cwd)
					const index = sh(cwd, "write-tree")
					const writes: Array<string> = []
					const watching: Git = (path, args, env) => {
						if (args.includes("read-tree") && !env?.GIT_INDEX_FILE) {
							writes.push(args.join(" "))
						}
						return git(path, args, env)
					}
					const answer = yield* makePlaces({ ...here, git: watching }).restore("code_a")
					assert.deepStrictEqual(writes, [])
					assert.strictEqual(answer?._tag, "Stays")
					assert.deepStrictEqual(filesIn(cwd), before)
					assert.strictEqual(sh(cwd, "write-tree"), index)
					assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), saved)
				}),
			60_000,
		)
	}

	it.effect(
		"stops at a failed phase, resumes the files and index separately and releases the ref last",
		() =>
			Effect.gen(function* () {
				const { places, cwd, repo } = yield* ended(everything)
				const files = filesIn(cwd)
				yield* places.putAway("code_a")
				const saved = sh(repo, "for-each-ref", "refs/kira")
				let stop = 1
				const writes: Array<string> = []
				const failing: Git = (path, args, env) => {
					if (args.includes("read-tree") && !env?.GIT_INDEX_FILE) {
						writes.push(args.includes("-u") ? "files" : "index")
						if (--stop === 0) {
							return Effect.succeed({ code: 1, out: "" })
						}
					}
					return git(path, args, env)
				}
				const retry = () => makePlaces({ ...here, git: failing }).restore("code_a")
				assert.deepInclude(yield* retry(), { _tag: "Stays" })
				assert.deepStrictEqual(writes, ["files"])
				assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), saved)
				stop = 2
				assert.deepInclude(yield* retry(), { _tag: "Stays" })
				assert.deepStrictEqual(writes, ["files", "files", "index"])
				assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), saved)
				assert.deepInclude(yield* retry(), { _tag: "Back", whole: true })
				assert.deepStrictEqual(writes, ["files", "files", "index", "index"])
				assert.deepStrictEqual(filesIn(cwd), files)
				assert.strictEqual(sh(cwd, "show", ":a.txt"), "staged")
				assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), "")
			}),
		60_000,
	)

	it.effect(
		"refuses to remove changed files between saving and clearing on either retry path",
		() =>
			Effect.gen(function* () {
				const beforeRemoval: Git = (path, args, env) =>
					args[0] === "rev-parse" && args.includes("--git-common-dir")
						? Effect.die("before removal")
						: git(path, args, env)
				const { places, cwd, repo } = yield* ended(everything, beforeRemoval)
				assert.strictEqual((yield* Effect.exit(places.putAway("code_a")))._tag, "Failure")
				const ref = sh(repo, "for-each-ref", "refs/kira")
				assert.isNotEmpty(ref)
				put(cwd, "a.txt", "late edit")
				sh(cwd, "add", "a.txt")
				put(cwd, "late.log", "ignored")
				const after = makePlaces(here)
				assert.deepInclude(yield* after.putAway("code_a"), { _tag: "Stays", why: "changed" })
				assert.deepInclude(yield* after.restore("code_a"), { _tag: "Stays", why: "changed" })
				assert.strictEqual(sh(cwd, "show", ":a.txt"), "late edit")
				assert.strictEqual(readFileSync(join(cwd, "late.log"), "utf8"), "ignored")
				assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), ref)
			}),
		60_000,
	)

	it.effect("goes, and comes back with every file and what was staged", () =>
		Effect.gen(function* () {
			const { repo, places, cwd } = yield* ended(everything)
			const before = {
				files: filesIn(cwd),
				status: sh(cwd, "status", "--porcelain"),
				head: sh(cwd, "rev-parse", "HEAD"),
			}
			assert.deepStrictEqual(yield* places.putAway("code_a"), {
				_tag: "Cleared",
				branch: "kira/code_a",
				saved: true,
			})
			assert.isFalse(existsSync(cwd))
			assert.notInclude(sh(repo, "worktree", "list"), "code_a")
			// an ignored file may hold a secret: it keeps its permissions, in a folder for its owner alone
			const aside = join(worktreesPath(), "code_a.saved")
			assert.strictEqual(lstatSync(aside).mode & 0o777, 0o700)
			assert.strictEqual(lstatSync(join(aside, ".env")).mode & 0o777, 0o600)
			// the branch stays, with its commits and nothing its person had not committed
			assert.strictEqual(sh(repo, "rev-parse", "kira/code_a"), before.head)
			assert.notInclude(sh(repo, "for-each-ref", "--format=%(refname)", "refs/heads"), "saved")
			// done already: not looked at again
			assert.isUndefined(yield* places.putAway("code_a"))
			assert.deepStrictEqual(yield* places.away, ["code_a"])

			const back = yield* makePlaces(here).restore("code_a")
			assert.deepInclude(back, { _tag: "Back", whole: true })
			assert.deepStrictEqual(filesIn(cwd), before.files)
			assert.strictEqual(lstatSync(join(cwd, ".env")).mode & 0o777, 0o600)
			assert.isTrue(before.files.some(([path]) => path === ".env"))
			assert.strictEqual(sh(cwd, "status", "--porcelain"), before.status)
			assert.strictEqual(sh(cwd, "show", ":a.txt"), "staged")
			assert.strictEqual(sh(cwd, "symbolic-ref", "--short", "HEAD"), "kira/code_a")
			// nothing is left of what was saved, and it can all be done again
			assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), "")
			assert.isFalse(existsSync(join(worktreesPath(), "code_a.saved")))
			assert.deepStrictEqual(yield* places.away, [])
			yield* places.putAway("code_a")
			assert.isFalse(existsSync(cwd))
			yield* places.restore("code_a")
			assert.deepStrictEqual(filesIn(cwd), before.files)
		}),
	)

	it.effect("says how much it takes once its session ended, read once", () =>
		Effect.gen(function* () {
			const { places } = yield* ended(everything)
			const sizes = () =>
				Effect.map(places.unsaid, (each) =>
					each.map(({ place }) => (place._tag === "Worktree" ? place.size : "gone")),
				)
			assert.deepStrictEqual(yield* sizes(), [undefined])
			yield* places.measure
			const [size] = yield* sizes()
			assert.isAbove(typeof size === "number" ? size : 0, 1000)
			yield* places.putAway("code_a")
			yield* places.measure
			assert.deepStrictEqual(yield* sizes(), ["gone"])
		}),
	)

	it.effect("comes back beside a branch that moved on since, or makes one that was deleted", () =>
		Effect.gen(function* () {
			const { repo, places, cwd } = yield* ended(everything)
			const files = filesIn(cwd)
			yield* places.putAway("code_a")
			const main = sh(repo, "rev-parse", "main")
			sh(repo, "branch", "-f", "kira/code_a", main)
			const back = yield* places.restore("code_a")
			assert.deepInclude(back, { _tag: "Back", whole: true })
			assert.strictEqual(sh(repo, "rev-parse", "kira/code_a"), main)
			assert.strictEqual(sh(cwd, "symbolic-ref", "--short", "HEAD"), "kira/code_a-restored")
			assert.deepStrictEqual(filesIn(cwd), files)
			yield* places.putAway("code_a")
			sh(repo, "branch", "-D", "kira/code_a-restored")
			yield* places.restore("code_a")
			assert.strictEqual(sh(cwd, "symbolic-ref", "--short", "HEAD"), "kira/code_a-restored")
			assert.deepStrictEqual(filesIn(cwd), files)
		}),
	)

	const stays = (name: string, why: Stays["why"], work: (cwd: string, repo: string) => void) =>
		it.effect(`stays where it is with ${name}`, () =>
			Effect.gen(function* () {
				const { places, repo, cwd } = yield* ended((at, of) => {
					everything(at)
					work(at, of)
				})
				const files = filesIn(cwd)
				const status = sh(cwd, "status", "--porcelain")
				assert.deepStrictEqual(yield* places.putAway("code_a"), { _tag: "Stays", why })
				// and its place says so, for the page
				const [said] = yield* places.unsaid
				assert.deepInclude(said?.place, { _tag: "Worktree", stays: why })
				assert.deepStrictEqual(filesIn(cwd), files)
				assert.strictEqual(sh(cwd, "status", "--porcelain"), status)
				assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), "")
			}),
		)

	stays("a merge half done", "half_done", (cwd) => {
		const at = sh(cwd, "rev-parse", "--absolute-git-dir")
		writeFileSync(join(at, "MERGE_HEAD"), sh(cwd, "rev-parse", "HEAD"))
	})
	stays("another repository in it", "repository_inside", (cwd) => {
		mkdirSync(join(cwd, "inner"))
		sh(join(cwd, "inner"), "init", "-q")
		put(cwd, "inner/theirs.txt", "only here\n")
		sh(join(cwd, "inner"), "add", ".")
		sh(join(cwd, "inner"), "commit", "-q", "-m", "inner")
		put(cwd, "inner/unsaved.txt", "only here too\n")
	})
	stays("another worktree in it", "worktree_inside", (cwd, repo) =>
		sh(repo, "worktree", "add", "-q", "--detach", join(cwd, "local/other")),
	)
	stays("a filter that takes something out of its files", "filtered", (cwd) => {
		sh(cwd, "config", "filter.strip.clean", "sed s/secret//")
		put(cwd, ".gitattributes", "*.note filter=strip\n")
		put(cwd, "mine.note", "a secret\n")
	})
	stays("line endings git would change", "files_unsaved", (cwd) => {
		sh(cwd, "config", "core.autocrlf", "input")
		put(cwd, "dos.txt", "one\r\ntwo\r\n")
	})
	stays("a lock on it", "locked", (cwd, repo) => sh(repo, "worktree", "lock", cwd))

	it.effect("stays when something is written in it while it is saved", () =>
		Effect.gen(function* () {
			let at = ""
			// a program its person left running writes just after its files were read
			const racing: Git = (cwd, args, env) =>
				Effect.tap(git(cwd, args, env), () =>
					Effect.sync(() => {
						if (args[0] === "update-ref" && args.length === 3 && at !== "") {
							put(at, "b.txt", "changef\n")
							put(at, "late.log", "ignored and late\n")
						}
					}),
				)
			const { places, cwd } = yield* ended(everything, racing)
			at = cwd
			assert.strictEqual((yield* places.putAway("code_a"))?._tag, "Stays")
			assert.strictEqual(readFileSync(join(cwd, "b.txt"), "utf8"), "changef\n")
			assert.strictEqual(readFileSync(join(cwd, ".env"), "utf8"), "KEY=mine\n")
			assert.strictEqual(readFileSync(join(cwd, "late.log"), "utf8"), "ignored and late\n")
		}),
	)

	it.effect(
		"is whole again wherever this program was cut off",
		() =>
			Effect.gen(function* () {
				for (const leg of ["away", "back"] as const) {
					// every seventh call: all of them were tried when this was written, and take minutes
					for (let at = 2; ; at += 7) {
						let left = Number.POSITIVE_INFINITY
						// dies before its nth call to git
						const dying: Git = (cwd, args, env) =>
							Effect.suspend(() => {
								left -= 1
								return left < 0 ? Effect.die("cut off") : git(cwd, args, env)
							})
						const { places, cwd } = yield* ended(everything, dying)
						const files = filesIn(cwd)
						if (leg === "back") {
							yield* places.putAway("code_a")
						}
						left = at
						const exit = yield* leg === "away"
							? Effect.exit(places.putAway("code_a"))
							: Effect.exit(places.restore("code_a"))
						// started again, and asked for it back
						const after = makePlaces(here)
						if (at % 2 === 0 && leg === "away") {
							yield* after.putAway("code_a")
						}
						yield* after.restore("code_a")
						assert.deepStrictEqual(filesIn(cwd), files, `${leg} ${at}`)
						if (exit._tag === "Success") {
							assert.isAbove(at, 5)
							break
						}
					}
				}
			}),
		120_000,
	)

	it.effect("is nothing to do for one that still runs, worked in its folder, or left nothing", () =>
		Effect.gen(function* () {
			const { repo, places } = yield* ended(() => {})
			assert.isUndefined(yield* places.putAway("code_a"))
			assert.isUndefined(yield* places.putAway("code_none"))
			const { cwd } = yield* places.house("code_b", repo)
			put(cwd, "new.txt", "still at work\n")
			assert.isUndefined(yield* places.putAway("code_b"))
			assert.isTrue(existsSync(join(cwd, "new.txt")))
			assert.isUndefined(yield* places.restore("code_b"))
		}),
	)
})
