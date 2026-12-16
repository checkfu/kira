import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PATCH_MOST, SECRET_HIDDEN } from "@kira/wire/MachineApi"
import { makePlaces } from "../src/Places.ts"
import { here } from "./machine.ts"

// One changed file, read for its session's person: against git itself, in a repository made
// for each test. What is pinned here is what leaves the machine, and what never does.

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

/** A repository with a few files committed, and the machine's kept things beside it. */
const scratch = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-patch-")))
	process.env["KIRA_CONFIG_DIR"] = join(root, "config")
	const repo = join(root, "repo")
	mkdirSync(join(repo, "src"), { recursive: true })
	sh(repo, "init", "-q", "-b", "main")
	writeFileSync(join(repo, "src", "a.ts"), "one\ntwo\nthree\n")
	writeFileSync(join(repo, "src", "gone.ts"), "it was here\n")
	writeFileSync(join(repo, "src", "old-name.ts"), "a\nb\nc\nd\ne\nf\ng\nh\n")
	writeFileSync(join(repo, "logo.bin"), new Uint8Array([1, 0, 2, 0, 3]))
	writeFileSync(join(repo, ".env"), "KEY=before\n")
	writeFileSync(join(repo, "untouched.txt"), "never changed\n")
	writeFileSync(join(repo, ".gitignore"), "ignored/\n")
	sh(repo, "add", "-f", ".")
	sh(repo, "commit", "-q", "-m", "first")
	writeFileSync(join(root, "outside.txt"), "not in any worktree\n")
	return { root, repo }
}

/** That repository, with a session's worktree of it. */
const housed = Effect.suspend(() => {
	const { root, repo } = scratch()
	const places = makePlaces(here)
	return Effect.map(places.house("code_a", repo), ({ cwd }) => ({ root, cwd, places }))
})

describe("one changed file, read for its session's person", () => {
	it.effect("a changed file: what it held where the branch began, and what it holds now", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			writeFileSync(join(cwd, "src", "a.ts"), "one\n2\nthree\n")
			expect(yield* places.patch("code_a", "src/a.ts")).toEqual({
				_tag: "Shown",
				before: "one\ntwo\nthree\n",
				after: "one\n2\nthree\n",
			})
			// committed on its branch or not, it is read against where the branch began
			sh(cwd, "commit", "-q", "-am", "its work")
			expect(yield* places.patch("code_a", "src/a.ts")).toEqual({
				_tag: "Shown",
				before: "one\ntwo\nthree\n",
				after: "one\n2\nthree\n",
			})
		}),
	)

	it.effect("a new file git does not know yet is all new", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			writeFileSync(join(cwd, "src", "new.ts"), "fresh\n")
			expect(yield* places.patch("code_a", "src/new.ts")).toEqual({
				_tag: "Shown",
				before: "",
				after: "fresh\n",
			})
		}),
	)

	it.effect("a removed file is all gone", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			rmSync(join(cwd, "src", "gone.ts"))
			expect(yield* places.patch("code_a", "src/gone.ts")).toEqual({
				_tag: "Shown",
				before: "it was here\n",
				after: "",
			})
		}),
	)

	it.effect("a renamed file is read from its old name to its new", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			renameSync(join(cwd, "src", "old-name.ts"), join(cwd, "src", "new-name.ts"))
			writeFileSync(join(cwd, "src", "new-name.ts"), "a\nb\nc\nd\ne\nf\ng\nH\n")
			sh(cwd, "add", "-A")
			expect(yield* places.patch("code_a", "src/new-name.ts")).toEqual({
				_tag: "Shown",
				before: "a\nb\nc\nd\ne\nf\ng\nh\n",
				after: "a\nb\nc\nd\ne\nf\ng\nH\n",
			})
		}),
	)

	it.effect("a binary file says so, changed or new, and none of it is sent", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			writeFileSync(join(cwd, "logo.bin"), new Uint8Array([9, 0, 9]))
			writeFileSync(join(cwd, "new.bin"), new Uint8Array([0, 1, 2]))
			expect(yield* places.patch("code_a", "logo.bin")).toEqual({ _tag: "Binary" })
			expect(yield* places.patch("code_a", "new.bin")).toEqual({ _tag: "Binary" })
		}),
	)

	it.effect("a file past what is sent says it is too large", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			writeFileSync(join(cwd, "big.txt"), `${"line of text\n".repeat(PATCH_MOST / 13 + 1)}`)
			writeFileSync(join(cwd, "huge.txt"), "x".repeat(PATCH_MOST * 5))
			expect(yield* places.patch("code_a", "big.txt")).toEqual({ _tag: "TooLarge" })
			expect(yield* places.patch("code_a", "huge.txt")).toEqual({ _tag: "TooLarge" })
		}),
	)

	it.effect("a file whose name says it holds a secret is never opened", () =>
		Effect.gen(function* () {
			const { cwd } = yield* housed
			writeFileSync(join(cwd, ".env"), "KEY=after\n")
			writeFileSync(join(cwd, "deploy.pem"), "-----BEGIN-----\n")
			// a git that would fail the test if it were asked for either file's text
			const asked: Array<ReadonlyArray<string>> = []
			const watching = makePlaces({
				...here,
				git: (dir, args) => {
					asked.push(args)
					return here.git(dir, args)
				},
			})
			expect(yield* watching.patch("code_a", ".env")).toEqual({
				_tag: "Hidden",
				why: SECRET_HIDDEN,
			})
			expect(yield* watching.patch("code_a", "deploy.pem")).toEqual({
				_tag: "Hidden",
				why: SECRET_HIDDEN,
			})
			expect(asked.some((args) => args[0] === "show")).toBe(false)
		}),
	)

	it.effect("only a file its work changed is ever read: a path is no way to anything else", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			mkdirSync(join(cwd, "ignored"))
			writeFileSync(join(cwd, "ignored", "notes.txt"), "git ignores this\n")
			symlinkSync(join(cwd, "..", "..", "..", "outside.txt"), join(cwd, "link.txt"))
			for (const path of [
				"untouched.txt",
				"ignored/notes.txt",
				"../../../outside.txt",
				"/etc/hosts",
				".git/config",
				"src/../../../../outside.txt",
				"",
			]) {
				const answer = yield* places.patch("code_a", path)
				expect(answer._tag, path).toBe("Failed")
			}
			// a link its work added is said, and never followed to what it points at
			expect(yield* places.patch("code_a", "link.txt")).toEqual({
				_tag: "Shown",
				before: "",
				after: "",
			})
		}),
	)

	it.effect("a session this machine keeps no worktree for is answered in words", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* housed
			writeFileSync(join(cwd, "src", "a.ts"), "changed\n")
			expect((yield* places.patch("code_other", "src/a.ts"))._tag).toBe("Failed")
			// a name that is no session's name is never made into a path here
			expect((yield* places.patch("../code_a", "src/a.ts"))._tag).toBe("Failed")
			// and once its worktree is gone, so is what could be read
			rmSync(cwd, { recursive: true, force: true })
			expect(yield* places.patch("code_a", "src/a.ts")).toEqual({
				_tag: "Failed",
				why: "Its worktree is no longer on this machine.",
			})
		}),
	)
})
