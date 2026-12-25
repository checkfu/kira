import { describe, expect, it } from "@effect/vitest"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { execFileSync } from "node:child_process"
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { Git } from "../src/Places.ts"
import { branchOf, filesOf, holdsSecret, makePlaces, worktreesPath } from "../src/Places.ts"
import { here } from "./machine.ts"

// Against git itself, in folders made for each test: what is pinned here is what git then holds.

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, ...args], {
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "t",
			GIT_AUTHOR_EMAIL: "t@example.com",
			GIT_COMMITTER_NAME: "t",
			GIT_COMMITTER_EMAIL: "t@example.com",
		},
	}).trim()

/** A repository with one commit and a folder in it, and this machine's kept things beside it. */
const scratch = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-places-")))
	process.env["KIRA_CONFIG_DIR"] = join(root, "config")
	const repo = join(root, "repo")
	mkdirSync(join(repo, "app"), { recursive: true })
	sh(repo, "init", "-q", "-b", "main")
	writeFileSync(join(repo, "app", "a.txt"), "one\n")
	writeFileSync(join(repo, ".gitignore"), "ignored/\n")
	sh(repo, "add", ".")
	sh(repo, "commit", "-q", "-m", "first")
	return { root, repo, head: sh(repo, "rev-parse", "HEAD") }
}

/**
 * The repository with an `origin` of its own, holding branch `release/2` one commit past `main` and
 * pull request 7's head: neither is in the repository itself, as a machine finds a repository.
 */
const withOrigin = () => {
	const made = scratch()
	const origin = join(made.root, "origin.git")
	sh(made.root, "init", "-q", "--bare", origin)
	sh(made.repo, "remote", "add", "origin", origin)
	sh(made.repo, "push", "-q", "origin", "main")
	sh(made.repo, "checkout", "-q", "-b", "release/2")
	writeFileSync(join(made.repo, "release.txt"), "two\n")
	sh(made.repo, "add", ".")
	sh(made.repo, "commit", "-q", "-m", "release")
	const release = sh(made.repo, "rev-parse", "HEAD")
	sh(made.repo, "push", "-q", "origin", "release/2", `${release}:refs/pull/7/head`)
	sh(made.repo, "checkout", "-q", "main")
	sh(made.repo, "branch", "-q", "-D", "release/2")
	return { ...made, release }
}

describe("where a session starts from", () => {
	it.effect("a branch of the repository's origin, fetched, not the folder's HEAD", () =>
		Effect.gen(function* () {
			const { repo, release, head } = withOrigin()
			const { place, cwd } = yield* makePlaces(here).house("code_a", repo, {
				base: { kind: "branch", name: "release/2" },
				baseBranch: null,
			})
			expect(sh(cwd, "rev-parse", "HEAD")).toBe(release)
			expect(existsSync(join(cwd, "release.txt"))).toBe(true)
			expect(place).toEqual({ _tag: "Worktree", path: cwd, branch: "kira/code_a", base: release })
			expect(release).not.toBe(head)
			// the person's own checkout is where it was
			expect(sh(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main")
		}),
	)

	it.effect("its project's base branch when nothing else is picked", () =>
		Effect.gen(function* () {
			const { repo, release } = withOrigin()
			const { cwd } = yield* makePlaces(here).house("code_a", repo, {
				base: null,
				baseBranch: "release/2",
			})
			expect(sh(cwd, "rev-parse", "HEAD")).toBe(release)
		}),
	)

	it.effect(
		"the repository's default branch, fetched, when no base is set: not the folder's HEAD",
		() =>
			Effect.gen(function* () {
				const { repo, head } = withOrigin()
				sh(repo, "remote", "set-head", "origin", "main")
				// the origin moved on since this folder last looked, and the folder stands on its own branch
				writeFileSync(join(repo, "later.txt"), "later\n")
				sh(repo, "add", ".")
				sh(repo, "commit", "-q", "-m", "later")
				sh(repo, "push", "-q", "origin", "main")
				const later = sh(repo, "rev-parse", "HEAD")
				sh(repo, "reset", "-q", "--hard", head)
				sh(repo, "update-ref", "-d", "refs/remotes/origin/main")
				sh(repo, "checkout", "-q", "-b", "mine")
				const { cwd } = yield* makePlaces(here).house("code_a", repo, {
					base: null,
					baseBranch: null,
				})
				expect(sh(cwd, "rev-parse", "HEAD")).toBe(later)
				expect(existsSync(join(cwd, "later.txt"))).toBe(true)
			}),
	)

	it.effect("a pull request's head, even of a fork, which no branch of the origin holds", () =>
		Effect.gen(function* () {
			const { repo, release } = withOrigin()
			const { cwd } = yield* makePlaces(here).house("code_a", repo, {
				base: { kind: "pull", number: 7, branch: "from-a-fork", fork: true },
				baseBranch: null,
			})
			expect(sh(cwd, "rev-parse", "HEAD")).toBe(release)
			// its work is on a branch of this machine's own, never one named by the fork
			expect(sh(cwd, "rev-parse", "--abbrev-ref", "HEAD")).toBe("kira/code_a")
		}),
	)

	it.effect("the local branch when the origin cannot be reached, and says so", () =>
		Effect.gen(function* () {
			const { repo, head } = scratch()
			sh(repo, "branch", "local-only")
			const places = makePlaces(here)
			const housed = yield* places.house("code_a", repo, {
				base: { kind: "branch", name: "local-only" },
				baseBranch: null,
			})
			expect(sh(housed.cwd, "rev-parse", "HEAD")).toBe(head)
			expect(housed.note).toMatch(/origin/u)
			expect(housed.place).toMatchObject({
				fellBack: { why: "origin_unreachable", name: "local-only" },
			})
			// and one that is nowhere starts from the folder's HEAD, saying so
			const lost = yield* places.house("code_b", repo, {
				base: { kind: "branch", name: "nowhere" },
				baseBranch: null,
			})
			expect(sh(lost.cwd, "rev-parse", "HEAD")).toBe(head)
			expect(lost.note).toMatch(/nowhere/u)
			expect(lost.place).toMatchObject({ fellBack: { why: "not_found", name: "nowhere" } })
			// said again with the place, for one the board has not heard
			expect(readFileSync(join(worktreesPath(), "code_a.json"), "utf8")).toContain(
				"origin_unreachable",
			)
			expect(statSync(join(worktreesPath(), "code_a.json")).mode & 0o777).toBe(0o600)
		}),
	)

	// the names go to git as arguments and are checked again here, however they were said
	it.effect(
		"a name that is an option, has a space, a quote or is no name is never given to git",
		() =>
			Effect.gen(function* () {
				const { repo, head, root } = scratch()
				const places = makePlaces(here)
				const names = [
					"--upload-pack=touch HACKED",
					"-b",
					"two words",
					'q"uote',
					"a..b",
					"x@{1}",
					"$(id)",
				]
				for (const [at, name] of names.entries()) {
					const housed = yield* places.house(`code_${at}`, repo, {
						base: { kind: "branch", name },
						baseBranch: null,
					})
					expect(sh(housed.cwd, "rev-parse", "HEAD")).toBe(head)
					expect(housed.note).toMatch(/not a branch name/u)
					expect(housed.place).toMatchObject({ fellBack: { why: "bad_name" } })
					// a name that was refused is never said back, not even to the page
					expect(JSON.stringify(housed.place)).not.toContain("HACKED")
				}
				const pull = yield* places.house("code_p", repo, {
					base: { kind: "pull", number: -1, branch: "x", fork: false },
					baseBranch: null,
				})
				expect(pull.note).toMatch(/pull request/u)
				expect(pull.place).toMatchObject({ fellBack: { why: "bad_number" } })
				expect(existsSync(join(root, "HACKED"))).toBe(false)
				expect(existsSync(join(repo, "HACKED"))).toBe(false)
			}),
	)
})

describe("where a session works", () => {
	it.effect("in a worktree and on a branch of its own, begun at the folder's HEAD", () =>
		Effect.gen(function* () {
			const { repo, head } = scratch()
			const places = makePlaces(here)
			const { place, cwd } = yield* places.house("code_a", repo)
			expect(place).toEqual({ _tag: "Worktree", path: cwd, branch: "kira/code_a", base: head })
			expect(cwd.startsWith(worktreesPath())).toBe(true)
			expect(sh(cwd, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branchOf("code_a"))
			expect(sh(cwd, "rev-parse", "HEAD")).toBe(head)
			// nothing shows in the person's own checkout, and their branch is where it was
			expect(sh(repo, "status", "--porcelain")).toBe("")
			expect(sh(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main")
		}),
	)

	it.effect("starts where the folder is in its repository", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const { cwd } = yield* makePlaces(here).house("code_a", join(repo, "app"))
			expect(cwd.endsWith(join("repo-code_a", "app"))).toBe(true)
			expect(existsSync(join(cwd, "a.txt"))).toBe(true)
		}),
	)

	it.effect("two sessions never write over each other, or in the folder", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const one = yield* places.house("code_a", repo)
			const two = yield* places.house("code_b", repo)
			expect(one.cwd).not.toBe(two.cwd)
			writeFileSync(join(one.cwd, "app", "a.txt"), "changed by one\n")
			writeFileSync(join(one.cwd, "new.txt"), "new\n")
			expect(sh(two.cwd, "status", "--porcelain")).toBe("")
			expect(existsSync(join(two.cwd, "new.txt"))).toBe(false)
			expect(sh(repo, "status", "--porcelain")).toBe("")
		}),
	)

	it.effect("in the folder itself when it is no repository, or has no commit", () =>
		Effect.gen(function* () {
			const { root } = scratch()
			const plain = join(root, "plain")
			mkdirSync(plain)
			const places = makePlaces(here)
			expect(yield* places.house("code_a", plain)).toEqual({
				place: { _tag: "Folder", path: plain },
				cwd: plain,
			})
			const empty = join(root, "empty")
			mkdirSync(empty)
			sh(empty, "init", "-q")
			expect((yield* places.house("code_b", empty)).place._tag).toBe("Folder")
			// and for an id that is no plain name, whatever the folder
			expect((yield* places.house("../x", plain)).place._tag).toBe("Folder")
			expect(yield* places.open).toEqual([])
		}),
	)

	/** git here, where one that is asked this says nothing in time, after doing what it was asked. */
	const slowAt =
		(step: string): Git =>
		(cwd, args, more) =>
			Effect.map(here.git(cwd, args, more), (answer) =>
				args.join(" ").startsWith(step) ? { code: -1, out: "" } : answer,
			)

	for (const step of ["rev-parse --show-toplevel", "rev-parse --verify", "worktree add"]) {
		it.effect(`never in the person's own checkout when git is too slow at ${step}`, () =>
			Effect.gen(function* () {
				const { repo } = scratch()
				const slow = makePlaces({ ...here, git: slowAt(step) })
				const refused = yield* Effect.flip(slow.house("code_a", join(repo, "app")))
				expect(refused._tag).toBe("NotHoused")
				// nothing of it is left, so the same start can be made once git answers
				expect(yield* slow.open).toEqual([])
				expect(sh(repo, "branch", "--list", "kira/*")).toBe("")
				expect(sh(repo, "worktree", "list")).not.toContain("code_a")
				const { place } = yield* makePlaces(here).house("code_a", repo)
				expect(place._tag).toBe("Worktree")
			}),
		)
	}

	it.effect("in a folder of its own at the next try when it was cut off while git made one", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const made = yield* Deferred.make<void>()
			const cutOff = makePlaces({
				...here,
				git: (cwd, args, more) =>
					args[0] === "worktree" && args[1] === "add"
						? here
								.git(cwd, args, more)
								.pipe(
									Effect.andThen(Deferred.succeed(made, undefined)),
									Effect.andThen(Effect.never),
								)
						: here.git(cwd, args, more),
			})
			const housing = yield* Effect.forkScoped(cutOff.house("code_a", repo))
			yield* Deferred.await(made)
			yield* Fiber.interrupt(housing)
			expect(sh(repo, "branch", "--list", "kira/*")).toBe("")
			expect(sh(repo, "worktree", "list")).not.toContain("code_a")
			const { place } = yield* makePlaces(here).house("code_a", repo)
			expect(place._tag).toBe("Worktree")
		}),
	)

	it.effect("in a folder that is no repository where git can't be asked at all", () =>
		Effect.gen(function* () {
			const { root } = scratch()
			const plain = join(root, "plain")
			mkdirSync(plain)
			const { place } = yield* makePlaces({ ...here, git: slowAt("") }).house("code_a", plain)
			expect(place).toEqual({ _tag: "Folder", path: plain })
		}),
	)

	it.effect("never in the checkout once its own folder was removed, and its branch stays", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			writeFileSync(join(cwd, "new.txt"), "new\n")
			sh(cwd, "add", ".")
			sh(cwd, "commit", "-q", "-m", "its work")
			const work = sh(cwd, "rev-parse", "HEAD")
			rmSync(cwd, { recursive: true, force: true })
			expect((yield* Effect.flip(places.house("code_a", repo)))._tag).toBe("NotHoused")
			expect(sh(repo, "rev-parse", "kira/code_a")).toBe(work)
		}),
	)

	it.effect("a start tried again uses the worktree made the first time", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const first = yield* places.house("code_a", repo)
			expect(yield* places.house("code_a", repo)).toEqual(first)
		}),
	)
})

/** A session that left this in its worktree keeps the worktree. */
const kept = (name: string, work: (cwd: string) => void) =>
	it.effect(`${name}: kept where it is`, () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const { place, cwd } = yield* places.house("code_a", repo)
			work(cwd)
			expect(yield* places.settle("code_a")).toEqual(place)
			expect(existsSync(cwd)).toBe(true)
			expect(sh(repo, "branch", "--list", "kira/code_a")).not.toBe("")
			// and it is not looked at again
			expect(yield* places.open).toEqual([])
			expect(yield* places.settle("code_a")).toEqual(place)
		}),
	)

describe("when a session ends", () => {
	it.effect("a worktree left as it was found goes, with its branch", () =>
		Effect.gen(function* () {
			const { repo, head } = scratch()
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			// what git ignores is nobody's work
			mkdirSync(join(cwd, "ignored"))
			writeFileSync(join(cwd, "ignored", "build.o"), "x")
			expect(yield* places.settle("code_a")).toEqual({ _tag: "Cleared", branch: "kira/code_a" })
			expect(existsSync(cwd)).toBe(false)
			expect(sh(repo, "branch", "--list", "kira/code_a")).toBe("")
			expect(sh(repo, "rev-parse", "HEAD")).toBe(head)
			expect(sh(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main")
			expect(yield* places.open).toEqual([])
		}),
	)

	kept("a file changed", (cwd) => writeFileSync(join(cwd, "app", "a.txt"), "two\n"))
	kept("a file added", (cwd) => writeFileSync(join(cwd, "b.txt"), "b\n"))
	kept("a commit made", (cwd) => {
		writeFileSync(join(cwd, "b.txt"), "b\n")
		sh(cwd, "add", ".")
		sh(cwd, "commit", "-q", "-m", "work")
	})
	kept("another branch checked out in it", (cwd) => sh(cwd, "checkout", "-q", "-b", "mine"))

	it.effect("answers nothing for a session that worked in its folder", () =>
		Effect.gen(function* () {
			scratch()
			expect(yield* makePlaces(here).settle("code_none")).toBeUndefined()
		}),
	)
})

describe("a session its person deleted, forgotten on this machine", () => {
	/** A session at work in its worktree: a commit of its own on its branch, and a file never committed. */
	const worked = (more?: (cwd: string) => void) =>
		Effect.gen(function* () {
			const made = scratch()
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", made.repo)
			writeFileSync(join(cwd, "b.txt"), "mine\n")
			sh(cwd, "add", ".")
			sh(cwd, "commit", "-q", "-m", "work nobody pushed")
			writeFileSync(join(cwd, "uncommitted.txt"), "not committed\n")
			more?.(cwd)
			return { ...made, places, cwd }
		})

	it.effect("its worktree goes with what it never committed, then its branch and its record", () =>
		Effect.gen(function* () {
			const { repo, places, cwd } = yield* worked((at) => {
				mkdirSync(join(at, "ignored"))
				writeFileSync(join(at, "ignored", "build.o"), "x")
			})
			// a checkpoint of its turns is kept under a name of kira's own
			yield* places.turnBegins("code_a", 1)
			expect(sh(repo, "for-each-ref", "--format=%(refname)", "refs/kira/")).not.toBe("")
			expect(yield* places.forget("code_a")).toEqual([])
			expect(existsSync(cwd)).toBe(false)
			expect(sh(repo, "branch", "--list", "kira/code_a")).toBe("")
			expect(sh(repo, "worktree", "list")).not.toContain("code_a")
			expect(sh(repo, "for-each-ref", "--format=%(refname)", "refs/kira/")).toBe("")
			expect(existsSync(join(worktreesPath(), "code_a.json"))).toBe(false)
			// the person's own checkout is where it was
			expect(sh(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main")
			// asked again, nothing is left to do
			expect(yield* places.forget("code_a")).toEqual([])
		}),
	)

	it.effect(
		"after it was archived, what was saved of it goes too: the saved work and the ignored files",
		() =>
			Effect.gen(function* () {
				const { repo, places } = yield* worked((at) => {
					mkdirSync(join(at, "ignored"))
					writeFileSync(join(at, "ignored", "secret.txt"), "mine\n")
				})
				yield* places.settle("code_a")
				expect(yield* places.putAway("code_a")).toMatchObject({ _tag: "Cleared", saved: true })
				expect(sh(repo, "for-each-ref", "--format=%(refname)", "refs/kira/saved/code_a")).not.toBe(
					"",
				)
				expect(existsSync(join(worktreesPath(), "code_a.saved"))).toBe(true)
				expect(yield* places.forget("code_a")).toEqual([])
				expect(sh(repo, "for-each-ref", "--format=%(refname)", "refs/kira/")).toBe("")
				expect(existsSync(join(worktreesPath(), "code_a.saved"))).toBe(false)
				expect(sh(repo, "branch", "--list", "kira/code_a")).toBe("")
				expect(existsSync(join(worktreesPath(), "code_a.json"))).toBe(false)
			}),
	)

	it.effect(
		"says what stayed: its branch, when the person has it checked out in their own checkout",
		() =>
			Effect.gen(function* () {
				const { repo, places } = yield* worked()
				yield* places.settle("code_a")
				yield* places.putAway("code_a")
				sh(repo, "checkout", "-q", "kira/code_a")
				expect(yield* places.forget("code_a")).toEqual([
					{ _tag: "Branch", name: "kira/code_a", at: repo },
				])
				// git still holds it, and its record stays so the next ask goes on from there
				expect(sh(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("kira/code_a")
				expect(existsSync(join(worktreesPath(), "code_a.json"))).toBe(true)
				// let go there, it goes at the next ask
				sh(repo, "checkout", "-q", "main")
				expect(yield* places.forget("code_a")).toEqual([])
				expect(sh(repo, "branch", "--list", "kira/code_a")).toBe("")
				expect(existsSync(join(worktreesPath(), "code_a.json"))).toBe(false)
			}),
	)

	it.effect("says what stayed: its folder, while something holds it so it cannot go", () =>
		Effect.gen(function* () {
			const { repo, places, cwd } = yield* worked()
			// nothing can be taken out of the folder of the worktrees while it is read-only
			chmodSync(worktreesPath(), 0o500)
			try {
				expect(yield* places.forget("code_a")).toEqual([{ _tag: "Folder", path: cwd }])
			} finally {
				chmodSync(worktreesPath(), 0o700)
			}
			// its folder still there, its branch is still its own: both go together at the next ask
			expect(sh(repo, "branch", "--list", "kira/code_a")).not.toBe("")
			expect(yield* places.forget("code_a")).toEqual([])
			expect(existsSync(cwd)).toBe(false)
			expect(sh(repo, "branch", "--list", "kira/code_a")).toBe("")
		}),
	)

	it.effect("a session it never housed is forgotten already", () =>
		Effect.gen(function* () {
			scratch()
			expect(yield* makePlaces(here).forget("code_none")).toEqual([])
			expect(yield* makePlaces(here).forget("../x")).toEqual([])
		}),
	)
})

describe("a session restored from the archive", () => {
	it.effect("is housed in its worktree again, not in the project's folder", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const first = yield* places.house("code_a", repo)
			writeFileSync(join(first.cwd, "b.txt"), "mine\n")
			yield* places.settle("code_a")
			yield* places.putAway("code_a")
			yield* places.restore("code_a")
			const again = yield* places.house("code_a", repo)
			expect(again.cwd).toBe(first.cwd)
			expect(again.place).toMatchObject({ _tag: "Worktree", path: first.cwd })
			// and it may be worked in again: its end is not remembered
			expect(yield* places.open).toEqual(["code_a"])
		}),
	)
})

describe("what kira has not taken", () => {
	it.effect("is said until it is taken; nothing is left of a cleared one", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const { place } = yield* places.house("code_a", repo)
			expect(yield* places.unsaid).toEqual([{ session: "code_a", place }])
			yield* places.said("code_a", place)
			expect(yield* places.unsaid).toEqual([])
			const cleared = yield* places.settle("code_a")
			expect(yield* places.unsaid).toEqual([{ session: "code_a", place: cleared }])
			if (cleared !== undefined) {
				yield* places.said("code_a", cleared)
			}
			expect(yield* places.unsaid).toEqual([])
			expect(existsSync(join(worktreesPath(), "code_a.json"))).toBe(false)
		}),
	)

	it.effect(
		"reads what a session's work changed: names and line counts against where it began",
		() =>
			Effect.gen(function* () {
				const { repo } = scratch()
				writeFileSync(join(repo, "app", "old.txt"), "a\nb\nc\nd\ne\nf\ng\nh\n")
				writeFileSync(join(repo, "gone.txt"), "x\n")
				sh(repo, "add", ".")
				sh(repo, "commit", "-q", "-m", "second")
				const places = makePlaces(here)
				const { cwd } = yield* places.house("code_a", repo)
				// nothing yet
				expect(yield* places.work("code_a")).toEqual({ files: [], more: 0 })
				// committed, staged, unstaged and new alike: all are its work
				writeFileSync(join(cwd, "app", "a.txt"), "one\ntwo\n")
				sh(cwd, "commit", "-q", "-am", "its own commit")
				sh(cwd, "mv", "app/old.txt", "app/new.txt")
				sh(cwd, "rm", "-q", "gone.txt")
				writeFileSync(join(cwd, "fresh.txt"), "1\n2\n3")
				writeFileSync(join(cwd, "pic.bin"), Buffer.from([1, 0, 2]))
				writeFileSync(join(cwd, ".env.local"), "KEY=1\nOTHER=2\n")
				mkdirSync(join(cwd, "ignored"))
				writeFileSync(join(cwd, "ignored", "build.txt"), "out\n")
				const work = yield* places.work("code_a")
				expect(work?.more).toBe(0)
				const files = [...(work?.files ?? [])].sort((a, b) => a.path.localeCompare(b.path))
				// each names its version, but for a secret; written again, it is another
				expect(files.flatMap(({ path, mark }) => (mark === undefined ? [path] : []))).toEqual([
					".env.local",
				])
				expect(files.find(({ path }) => path === "gone.txt")?.mark).toBe("removed")
				expect(files.map(({ mark: _, ...file }) => file)).toEqual([
					// a file whose name says it holds a secret: named, never opened, no counts
					{ path: ".env.local", kind: "added", lines: null },
					{ path: "app/a.txt", kind: "changed", lines: { added: 1, removed: 0 } },
					{
						path: "app/new.txt",
						kind: "renamed",
						from: "app/old.txt",
						lines: { added: 0, removed: 0 },
					},
					{ path: "fresh.txt", kind: "added", lines: { added: 3, removed: 0 } },
					{ path: "gone.txt", kind: "removed", lines: { added: 0, removed: 1 } },
					{ path: "pic.bin", kind: "added", lines: null },
				])
				const markOf = (read: typeof work) =>
					read?.files.find(({ path }) => path === "fresh.txt")?.mark
				expect(markOf(yield* places.work("code_a"))).toBe(markOf(work))
				writeFileSync(join(cwd, "fresh.txt"), "1\n2\n3\n4")
				expect(markOf(yield* places.work("code_a"))).not.toBe(markOf(work))
				// what git ignores is no part of it
				expect(work?.files.some((file) => file.path.startsWith("ignored"))).toBe(false)
			}),
	)

	it("knows a secret by its name, wherever it is", () => {
		for (const path of [
			".env",
			".env.production",
			"app/.env.local",
			"certs/site.pem",
			"a/b/tls.key",
			"id_rsa",
			"home/id_ed25519.pub",
			"keys/store.p12",
			".ENV",
			"certs/Site.PEM",
			".dev.vars",
			"worker/.dev.vars.staging",
			".npmrc",
			"home/.netrc",
			"id_ecdsa",
			"keys/id_dsa",
			"keys/store.pfx",
			".ssh/config",
			"home/.aws/credentials",
			".kube/config",
			".docker/config.json",
			".git-credentials",
			"home/.pgpass",
			"gcp/credentials.json",
		]) {
			expect(holdsSecret(path), path).toBe(true)
		}
		for (const path of [
			"environment.ts",
			"app/env.ts",
			"keys.md",
			"pem.txt",
			"src/key.ts",
			"docs/dev-vars.md",
			"npmrc.md",
			"src/netrc.ts",
			"src/credentials.ts",
			"credentials/readme.md",
			"docs/ssh/config",
		]) {
			expect(holdsSecret(path), path).toBe(false)
		}
		// a tracked one that changed is named, with no counts
		expect(filesOf("2\t1\t.env\0", "M\0.env\0")).toEqual([
			{ path: ".env", kind: "changed", lines: null },
		])
	})

	it("keeps every tab of a path after the two counts, in either record order", () => {
		const records = [
			"1\t2\tlog",
			"3\t4\tlog\tcopy",
			"-\t-\t\tbinary",
			"5\t0\t\tnew",
			"6\t1\t\0old\tname\0new\tname",
			"9\t2\t\0old\tname\0copy\tname",
			"7\t8",
			"bad\t2\tbroken",
		]
		const status =
			"M\0log\0M\0log\tcopy\0M\0\tbinary\0A\0\tnew\0R085\0old\tname\0new\tname\0C100\0old\tname\0copy\tname\0M\0broken\0"
		for (const order of [records, records.toReversed()]) {
			expect(filesOf(order.join("\0") + "\0", status)).toEqual([
				{ path: "log", kind: "changed", lines: { added: 1, removed: 2 } },
				{ path: "log\tcopy", kind: "changed", lines: { added: 3, removed: 4 } },
				{ path: "\tbinary", kind: "changed", lines: null },
				{ path: "\tnew", kind: "added", lines: { added: 5, removed: 0 } },
				{ path: "new\tname", from: "old\tname", kind: "renamed", lines: { added: 6, removed: 1 } },
				{ path: "copy\tname", kind: "added", lines: { added: 9, removed: 2 } },
				{ path: "broken", kind: "changed", lines: null },
			])
		}
	})

	it("matches Git’s per-file and total counts for names sharing a prefix before a tab", () => {
		const { repo } = scratch()
		writeFileSync(join(repo, "log"), "one\ntwo\n")
		writeFileSync(join(repo, "log\tcopy"), "A\nB\nC\nD\n")
		sh(repo, "add", ".")
		sh(repo, "commit", "-qm", "logs")
		writeFileSync(join(repo, "log"), "three\n")
		writeFileSync(join(repo, "log\tcopy"), "E\nF\nG\n")
		const files = filesOf(
			sh(repo, "diff", "--numstat", "-z", "-M", "HEAD"),
			sh(repo, "diff", "--name-status", "-z", "-M", "HEAD"),
		)
		expect(files.map(({ path, lines }) => [path, lines])).toEqual([
			["log", { added: 1, removed: 2 }],
			["log\tcopy", { added: 3, removed: 4 }],
		])
		const totals = files.reduce<readonly [number, number]>(
			([a, r], file) => [a + (file.lines?.added ?? 0), r + (file.lines?.removed ?? 0)],
			[0, 0],
		)
		expect(sh(repo, "diff", "--shortstat", "HEAD").match(/\d+/gu)?.map(Number)).toEqual([
			files.length,
			...totals,
		])
	})

	it.effect("says no more files than a reading holds, and counts the rest", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			for (let at = 0; at < 205; at += 1) {
				writeFileSync(join(cwd, `f${at}.txt`), "x\n")
			}
			const work = yield* places.work("code_a")
			expect(work?.files.length).toBe(200)
			expect(work?.more).toBe(5)
		}),
	)

	it.effect("says a session's work when it changes, and once more as it was left", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			yield* places.house("code_b", repo)
			// nothing said yet of either, so both are to say, though nothing changed
			const first = yield* places.unworked()
			expect(first.map((each) => each.session).sort()).toEqual(["code_a", "code_b"])
			for (const { session, work } of first) {
				yield* places.worked(session, work)
			}
			expect(yield* places.unworked()).toEqual([])
			writeFileSync(join(cwd, "made.txt"), "work\n")
			const changed = yield* places.unworked()
			expect(changed).toEqual([
				{
					session: "code_a",
					work: {
						files: [
							{
								path: "made.txt",
								kind: "added",
								lines: { added: 1, removed: 0 },
								mark: expect.any(String),
							},
						],
						more: 0,
					},
				},
			])
			// only the ones asked for are read
			expect(yield* places.unworked((session) => session === "code_b")).toEqual([])
			yield* places.worked("code_a", changed[0]?.work ?? { files: [], more: 0 })
			// ended: the kept one is read once more and then left alone, whatever happens in it
			yield* places.settle("code_a")
			yield* places.settle("code_b")
			expect(yield* places.unworked()).toEqual([])
			writeFileSync(join(cwd, "later.txt"), "by hand\n")
			expect(yield* places.unworked()).toEqual([])
		}),
	)
})

describe("the files git ignores that a worktree starts with", () => {
	/** Writes a file of the repository's folder, with the folders it is in. */
	const put = (dir: string, path: string, text = path) => {
		mkdirSync(dirname(join(dir, path)), { recursive: true })
		writeFileSync(join(dir, path), text)
	}
	/** A session's worktree with its files in it. */
	const copying = (repo: string, names: string | null = null) =>
		Effect.gen(function* () {
			const places = makePlaces(here)
			const housed = yield* places.house("code_a", repo)
			const copied = yield* (yield* places.made("code_a"))?.copy(names) ?? Effect.succeed([])
			return { ...housed, copied }
		})
	const ignoring = (...lines: ReadonlyArray<string>) => {
		const made = scratch()
		put(made.repo, ".gitignore", `${lines.join("\n")}\n`)
		sh(made.repo, "commit", "-qam", "ignore")
		return made
	}

	it.effect("are the ones named .env, wherever they stand, and nothing else", () =>
		Effect.gen(function* () {
			const { repo } = ignoring(".env*", "*.log", "node_modules/")
			put(repo, ".env", "A=1")
			put(repo, "app/.env.local")
			put(repo, "out.log")
			put(repo, "node_modules/x/.env")
			// new, and not ignored: its person's own unfinished work, which stays theirs
			put(repo, "app/notes.txt")
			const { cwd } = yield* copying(repo)
			expect(readFileSync(join(cwd, ".env"), "utf8")).toBe("A=1")
			expect(existsSync(join(cwd, "app/.env.local"))).toBe(true)
			for (const path of ["out.log", "node_modules", "app/notes.txt"]) {
				expect(existsSync(join(cwd, path))).toBe(false)
			}
			expect(sh(cwd, "status", "--porcelain")).toBe("")
			// they are no work of the session's: one that did nothing is still cleared
			expect((yield* makePlaces(here).settle("code_a"))?._tag).toBe("Cleared")
			expect(existsSync(join(repo, ".env"))).toBe(true)
		}),
	)

	it.effect("are never written over a file the worktree has, nor through a link in its place", () =>
		Effect.gen(function* () {
			const { repo } = ignoring(".env*")
			put(repo, ".env", "from the folder")
			put(repo, ".env.run", "from the folder")
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			put(cwd, ".env", "the worktree's own")
			symlinkSync(join(repo, ".env"), join(cwd, ".env.run"))
			yield* (yield* places.made("code_a"))?.copy(null) ?? Effect.succeed([])
			expect(readFileSync(join(cwd, ".env"), "utf8")).toBe("the worktree's own")
			expect(lstatSync(join(cwd, ".env.run")).isSymbolicLink()).toBe(true)
			expect(readFileSync(join(repo, ".env.run"), "utf8")).toBe("from the folder")
		}),
	)

	it.effect("keep the mode they had, as a secret kept to its owner stays so", () =>
		Effect.gen(function* () {
			const { repo } = ignoring(".env*")
			put(repo, ".env", "A=1")
			put(repo, ".env.run", "B=2")
			chmodSync(join(repo, ".env"), 0o600)
			chmodSync(join(repo, ".env.run"), 0o755)
			const { cwd } = yield* copying(repo)
			expect(statSync(join(cwd, ".env")).mode & 0o777).toBe(0o600)
			expect(statSync(join(cwd, ".env.run")).mode & 0o777).toBe(0o755)
		}),
	)

	it.effect("are what .worktreeinclude names instead, when the folder has one", () =>
		Effect.gen(function* () {
			const { repo } = ignoring(".env*", "data/", "certs/")
			put(repo, ".env")
			put(repo, "data/seed.db")
			put(repo, "data/cache/big.bin")
			put(repo, "certs/dev.pem")
			put(repo, "app/notes.txt")
			put(repo, ".worktreeinclude", "data/*\n!data/cache/\n*.pem\nnotes.txt\n")
			const { cwd } = yield* copying(repo)
			expect(existsSync(join(cwd, "data/seed.db"))).toBe(true)
			expect(existsSync(join(cwd, "certs/dev.pem"))).toBe(true)
			for (const path of [".env", "data/cache", "app/notes.txt"]) {
				expect(existsSync(join(cwd, path))).toBe(false)
			}
		}),
	)

	it.effect("are what its project names instead, from inside the repository only", () =>
		Effect.gen(function* () {
			const { root, repo } = ignoring(".env*", "config/*.json", "conf")
			put(root, "secret.json", "not yours")
			put(repo, ".env")
			put(repo, "config/dev.json")
			put(repo, "config/.env")
			symlinkSync(root, join(repo, "conf"))
			// kira takes no such name; one that came all the same is not used here either
			const { cwd, copied } = yield* copying(
				repo,
				"config/*.json\n../secret.json\n/etc/hosts\nconf/secret.json\nconf",
			)
			expect(copied).toEqual(["config/dev.json"])
			expect(existsSync(join(cwd, ".env"))).toBe(false)
			expect(existsSync(join(cwd, "conf"))).toBe(false)
			expect(existsSync(join(dirname(cwd), "secret.json"))).toBe(false)
			expect(sh(cwd, "status", "--porcelain")).toBe("")
		}),
	)

	it.effect("are never read or written through a link out of the folder", () =>
		Effect.gen(function* () {
			const { root, repo } = scratch()
			const outside = join(root, "outside")
			put(outside, "secret", "not yours")
			put(repo, ".gitignore", ".env*\n")
			// where its branch has a link, its person's folder has a real folder now
			symlinkSync(outside, join(repo, "conf"))
			sh(repo, "add", ".")
			sh(repo, "commit", "-q", "-m", "link")
			rmSync(join(repo, "conf"))
			put(repo, "conf/.env", "A=1")
			symlinkSync(join(outside, "secret"), join(repo, ".env"))
			const { cwd, place } = yield* copying(repo)
			expect(place._tag).toBe("Worktree")
			expect(existsSync(join(cwd, ".env"))).toBe(false)
			expect(existsSync(join(outside, ".env"))).toBe(false)
		}),
	)

	it.effect("stay out when the worktree would not ignore them, so none ends up in a commit", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			// ignored by a line not committed yet: the worktree's own .gitignore has no such line
			put(repo, ".gitignore", "ignored/\n.env\n")
			put(repo, ".env", "A=1")
			const { cwd } = yield* copying(repo)
			expect(existsSync(join(cwd, ".env"))).toBe(false)
			expect(sh(cwd, "status", "--porcelain")).toBe("")
		}),
	)
})

it.effect(
	"suggests only available tracked names in the requested worktree, with literal and bounded matching",
	() =>
		Effect.gen(function* () {
			const { repo } = scratch()
			for (const name of [
				"login.ts",
				"login?.ts",
				"login.pem",
				"login-gone.ts",
				".env.login",
				...Array.from({ length: 100 }, (_, i) => "other" + i),
			]) {
				writeFileSync(join(repo, "app", name), "")
			}
			sh(repo, "add", ".")
			sh(repo, "commit", "-qm", "files")
			const places = makePlaces(here)
			const { cwd } = yield* places.house("code_a", repo)
			const other = yield* places.house("code_b", repo)
			rmSync(join(cwd, "app", "login-gone.ts"))
			writeFileSync(join(cwd, "login-new"), "")
			mkdirSync(join(cwd, "ignored"))
			writeFileSync(join(cwd, "ignored", "login"), "")
			symlinkSync(join(cwd, "app", "login.ts"), join(cwd, "login-link"))
			sh(cwd, "add", "login-link")
			const names = yield* places.names("code_a", "LOGIN")
			expect(names).toEqual(["app/login.ts", "app/login?.ts"])
			expect(yield* places.names("code_a", "in?")).toEqual(["app/login?.ts"])
			expect(yield* places.names("code_b", "login-gone")).toEqual(["app/login-gone.ts"])
			expect(yield* places.names("code_a", "other")).toHaveLength(12)
			expect(yield* places.names("code_a", "a".repeat(97))).toEqual([])
			expect(yield* places.names("../code_b", "login")).toEqual([])
			expect((yield* places.patch("code_b", "app/login.ts"))._tag).toBe("Failed")
			expect(other.cwd).not.toBe(cwd)
		}),
)

it.effect(
	"counts and shows only readable regular files without following links or opening special entries",
	() =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const { cwd } = yield* makePlaces(here).house("code_a", repo)
			writeFileSync(join(cwd, "plain"), "a\nb")
			writeFileSync(join(cwd, "pipe"), "not regular")
			writeFileSync(join(cwd, "binary"), Buffer.from([1, 0, 2]))
			writeFileSync(join(cwd, "large"), Buffer.alloc(1024 * 1024 + 1))
			writeFileSync(join(cwd, ".env"), "SECRET")
			symlinkSync(join(cwd, "plain"), join(cwd, "link"))
			mkdirSync(join(cwd, "folder"))
			const reads: Array<string> = []
			const places = makePlaces({
				...here,
				git: (dir, args, env) =>
					args[0] === "ls-files"
						? Effect.succeed({
								code: 0,
								out: "plain\0link\0folder\0pipe\0large\0gone\0.env\0binary\0",
							})
						: here.git(dir, args, env),
				files: {
					...here.files,
					lstat: (path) =>
						path === join(cwd, "pipe")
							? Effect.map(here.files.lstat(path), (info) => ({
									...info,
									type: "FIFO" as const,
								}))
							: here.files.lstat(path),
					readFile: (path) => {
						reads.push(path)
						return here.files.readFile(path)
					},
				},
			})
			const summary = yield* places.work("code_a")
			expect(summary?.files.map(({ path, lines }) => [path, lines])).toEqual([
				["plain", { added: 2, removed: 0 }],
				["link", null],
				["folder", null],
				["pipe", null],
				["large", null],
				["gone", null],
				[".env", null],
				["binary", null],
			])
			expect(reads).toEqual([join(cwd, "plain"), join(cwd, "binary")])
			reads.length = 0
			expect(yield* places.patch("code_a", "plain")).toMatchObject({ _tag: "Shown", after: "a\nb" })
			expect(yield* places.patch("code_a", "link")).toMatchObject({ _tag: "Shown", after: "" })
			expect(reads).toEqual([join(cwd, "plain")])
		}),
)
