import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { branchOf, makePlaces, worktreesPath } from "../src/Places.ts"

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

describe("where a session works", () => {
	it.effect("in a worktree and on a branch of its own, begun at the folder's HEAD", () =>
		Effect.gen(function* () {
			const { repo, head } = scratch()
			const places = makePlaces()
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
			const { cwd } = yield* makePlaces().house("code_a", join(repo, "app"))
			expect(cwd.endsWith(join("repo-code_a", "app"))).toBe(true)
			expect(existsSync(join(cwd, "a.txt"))).toBe(true)
		}),
	)

	it.effect("two sessions never write over each other, or in the folder", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces()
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
			const places = makePlaces()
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

	it.effect("a start tried again uses the worktree made the first time", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces()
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
			const places = makePlaces()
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
			const places = makePlaces()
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
			expect(yield* makePlaces().settle("code_none")).toBeUndefined()
		}),
	)
})

describe("what Kira has not taken", () => {
	it.effect("is said until it is taken; nothing is left of a cleared one", () =>
		Effect.gen(function* () {
			const { repo } = scratch()
			const places = makePlaces()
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
})
