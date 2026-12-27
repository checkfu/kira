import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { vi } from "vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { makeLanding, runHere } from "../src/Landing.ts"
import { makePlaces } from "../src/Places.ts"
import type { Git } from "../src/Places.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { git, here } from "./machine.ts"

// Against git itself: a session given only some of its repository's folders. What is pinned is that
// a file left out is never taken for a deleted one, and that work outside the folders is never lost.

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
		encoding: "utf8",
		stdio: "pipe",
	}).trim()

const put = (root: string, path: string, text: string) => {
	mkdirSync(dirname(join(root, path)), { recursive: true })
	writeFileSync(join(root, path), text)
}

/** Every file under a folder with what it holds, but git's own. */
const filesIn = (root: string, under = ""): Record<string, string> =>
	Object.fromEntries(
		readdirSync(join(root, under), { withFileTypes: true }).flatMap((entry) => {
			const path = join(under, entry.name)
			return entry.name === ".git"
				? []
				: entry.isDirectory()
					? Object.entries(filesIn(root, path))
					: [[path, readFileSync(join(root, path), "utf8")]]
		}),
	)

const FOLDERS = ["apps/web", "packages/ui"]
const WHOLE = {
	".gitignore": ".env\n",
	"readme.md": "one\n",
	"apps/shared.txt": "one\n",
	"apps/web/a.txt": "one\n",
	"apps/web/b.txt": "one\n",
	"apps/api/a.txt": "one\n",
	"packages/ui/a.txt": "one\n",
	"docs/a.txt": "one\n",
	"docs/b.txt": "one\n",
}
const { "apps/api/a.txt": _, "docs/a.txt": __, "docs/b.txt": ___, ...PART } = WHOLE

const started = (run: Git = git, folders: ReadonlyArray<string> = FOLDERS) =>
	Effect.gen(function* () {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-partial-")))
		vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
		const repo = join(root, "repo")
		mkdirSync(repo)
		sh(repo, "init", "-q", "-b", "main")
		sh(repo, "config", "user.name", "fixture")
		sh(repo, "config", "user.email", "fixture@example.com")
		for (const [name, text] of Object.entries(WHOLE)) {
			put(repo, name, text)
		}
		sh(repo, "add", ".")
		sh(repo, "commit", "-q", "-m", "first")
		const places = makePlaces({ ...here, git: run })
		const housed = yield* places.house("code_a", repo, { base: null, baseBranch: null, folders })
		return { root, repo, places, ...housed }
	})

/** Work in the folders and outside them, committed, staged and neither. */
const everywhere = (cwd: string) => {
	put(cwd, "apps/web/a.txt", "committed\n")
	sh(cwd, "commit", "-q", "-am", "work")
	put(cwd, "apps/web/b.txt", "staged\n")
	sh(cwd, "add", "apps/web/b.txt")
	put(cwd, "apps/web/b.txt", "staged, then changed\n")
	put(cwd, "packages/ui/new.txt", "new\n")
	rmSync(join(cwd, "readme.md"))
	put(cwd, "docs/a.txt", "changed outside\n")
	put(cwd, "tools/new.txt", "new outside\n")
	put(cwd, ".env", "KEY=mine\n")
}

const stagedOutside = (cwd: string) => {
	put(cwd, "docs/a.txt", "staged a\n")
	put(cwd, "docs/b.txt", "staged b\n")
	sh(cwd, "add", "--sparse", "docs/a.txt", "docs/b.txt")
	put(cwd, "docs/a.txt", WHOLE["docs/a.txt"])
	rmSync(join(cwd, "docs/b.txt"))
}

describe("a session given some folders of its repository", () => {
	it.effect("has those and the files above them, and leaves its person's folder whole", () =>
		Effect.gen(function* () {
			const { repo, cwd, place, places } = yield* started()
			assert.deepStrictEqual(filesIn(cwd), PART)
			assert.deepInclude(place, { _tag: "Worktree", folders: FOLDERS })
			assert.strictEqual(sh(cwd, "status", "--porcelain"), "")
			assert.strictEqual(sh(cwd, "branch", "--show-current"), "kira/code_a")
			assert.deepStrictEqual(filesIn(repo), WHOLE)
			assert.strictEqual(sh(repo, "status", "--porcelain"), "")
			assert.deepStrictEqual(yield* places.work("code_a"), { files: [], more: 0 })
			assert.deepStrictEqual(yield* places.names("code_a", "a.txt"), [
				"apps/web/a.txt",
				"packages/ui/a.txt",
			])
			// it left nothing: it goes, with its branch
			assert.strictEqual((yield* places.settle("code_a"))?._tag, "Cleared")
			assert.isFalse(existsSync(cwd))
		}),
	)

	it.effect("has everything where none is named, or none that may be given to git", () =>
		Effect.gen(function* () {
			for (const folders of [[], ["--stdin", "../other", "a*"]]) {
				const { cwd, place } = yield* started(git, folders)
				assert.deepStrictEqual(filesIn(cwd), WHOLE)
				assert.notProperty(place, "folders")
			}
		}),
	)

	it.effect("has the folder it starts in, where its project's is one inside the repository", () =>
		Effect.gen(function* () {
			const { repo, places } = yield* started()
			const { cwd } = yield* places.house("code_b", join(repo, "docs"), {
				base: null,
				baseBranch: null,
				folders: FOLDERS,
			})
			assert.deepStrictEqual(readdirSync(cwd), ["a.txt", "b.txt"])
		}),
	)

	it.effect("has everything, and says so, where git can't check out a part", () =>
		Effect.gen(function* () {
			const old: Git = (cwd, args, env) =>
				args[0] === "sparse-checkout" ? Effect.succeed({ code: 1, out: "" }) : git(cwd, args, env)
			const { cwd, place } = yield* started(old)
			assert.deepStrictEqual(filesIn(cwd), WHOLE)
			assert.deepInclude(place, { _tag: "Worktree", fellBack: { why: "folders_unset" } })
			assert.notProperty(place, "folders")
		}),
	)

	it.effect("says what its work changed, in the folders and outside them", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* started()
			everywhere(cwd)
			const work = yield* places.work("code_a")
			assert.deepStrictEqual(work?.files.map(({ path, kind }) => `${kind} ${path}`).toSorted(), [
				"added packages/ui/new.txt",
				"added tools/new.txt",
				"changed apps/web/a.txt",
				"changed apps/web/b.txt",
				"changed docs/a.txt",
				"removed readme.md",
			])
			assert.deepStrictEqual(yield* places.patch("code_a", "docs/a.txt"), {
				_tag: "Shown",
				before: "one\n",
				after: "changed outside\n",
			})
		}),
	)

	it.effect("is put away with all its work, and comes back with the same folders", () =>
		Effect.gen(function* () {
			const { repo, cwd, places } = yield* started()
			everywhere(cwd)
			// its agent asked git for one more, and wrote and deleted a file outside them all
			sh(cwd, "sparse-checkout", "add", "apps/api")
			sh(cwd, "checkout", "--ignore-skip-worktree-bits", "HEAD", "--", "docs/b.txt")
			rmSync(join(cwd, "docs/b.txt"))
			yield* places.settle("code_a")
			const files = filesIn(cwd)
			const status = sh(cwd, "status", "--porcelain")
			assert.deepInclude(yield* places.putAway("code_a"), { _tag: "Cleared", saved: true })
			assert.isFalse(existsSync(cwd))
			const back = yield* places.restore("code_a")
			assert.deepInclude(back, { _tag: "Back", whole: true })
			assert.deepStrictEqual(filesIn(cwd), files)
			assert.strictEqual(sh(cwd, "status", "--porcelain"), status)
			assert.strictEqual(
				sh(cwd, "sparse-checkout", "list"),
				["apps/api", ...FOLDERS].toSorted().join("\n"),
			)
			assert.strictEqual(sh(repo, "for-each-ref", "refs/kira"), "")
		}),
	)

	it.effect("restores files staged outside the folders then reverted or deleted", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* started()
			stagedOutside(cwd)
			yield* places.settle("code_a")
			const files = filesIn(cwd)
			const index = sh(cwd, "write-tree")
			const status = sh(cwd, "status", "--porcelain")
			assert.strictEqual(status, "MM docs/a.txt\nMD docs/b.txt")
			assert.deepInclude(yield* places.putAway("code_a"), { _tag: "Cleared", saved: true })
			assert.deepInclude(yield* places.restore("code_a"), { _tag: "Back", whole: true })
			assert.deepStrictEqual(filesIn(cwd), files)
			assert.strictEqual(sh(cwd, "write-tree"), index)
			assert.strictEqual(sh(cwd, "status", "--porcelain"), status)
			assert.strictEqual(sh(cwd, "ls-files", "-t", "apps/api/a.txt"), "S apps/api/a.txt")
			const work = yield* places.work("code_a")
			assert.deepStrictEqual(
				work?.files.map(({ path, kind }) => [path, kind]),
				[["docs/b.txt", "removed"]],
			)
		}),
	)

	it.effect("stays where it is with a part its person chose by patterns", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* started()
			sh(cwd, "sparse-checkout", "set", "--no-cone", "/docs/a*")
			put(cwd, "docs/a.txt", "mine\n")
			yield* places.settle("code_a")
			assert.deepStrictEqual(yield* places.putAway("code_a"), { _tag: "Stays", why: "partial" })
			assert.strictEqual(readFileSync(join(cwd, "docs/a.txt"), "utf8"), "mine\n")
		}),
	)

	it.effect(
		"comes back whole after this program was cut off at any step of making it again",
		() =>
			Effect.gen(function* () {
				for (const step of [
					"worktree add",
					"sparse-checkout set",
					"checkout -q",
					"read-tree -m",
					"checkout-index",
					"reset -q",
				]) {
					let cut = false
					// dies right after this step
					const dying: Git = (cwd, args, env) =>
						Effect.tap(git(cwd, args, env), () =>
							cut && args.join(" ").includes(step) ? Effect.die("cut off") : Effect.void,
						)
					const { places, cwd } = yield* started(dying)
					everywhere(cwd)
					stagedOutside(cwd)
					const index = sh(cwd, "write-tree")
					const status = sh(cwd, "status", "--porcelain")
					yield* places.settle("code_a")
					const files = filesIn(cwd)
					yield* places.putAway("code_a")
					cut = true
					assert.strictEqual((yield* Effect.exit(places.restore("code_a")))._tag, "Failure", step)
					assert.deepInclude(yield* makePlaces(here).restore("code_a"), { whole: true }, step)
					assert.deepStrictEqual(filesIn(cwd), files, step)
					assert.strictEqual(sh(cwd, "write-tree"), index, step)
					assert.strictEqual(sh(cwd, "status", "--porcelain"), status, step)
				}
			}),
		240_000,
	)

	it.effect("keeps its turns, and goes back to one outside the folders too", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* started()
			everywhere(cwd)
			const files = filesIn(cwd)
			yield* places.turnBegins("code_a", 2)
			put(cwd, "apps/web/a.txt", "second turn\n")
			put(cwd, "docs/a.txt", "second turn\n")
			rmSync(join(cwd, "tools/new.txt"))
			put(cwd, "docs/later.txt", "second turn\n")
			const read = yield* places.turns("code_a", { _tag: "Read", turn: 1 })
			assert.deepStrictEqual(
				read._tag === "Read" ? read.work.files.map(({ path }) => path).toSorted() : read,
				["apps/web/a.txt", "docs/a.txt", "docs/later.txt", "tools/new.txt"],
			)
			const look = yield* places.turns("code_a", { _tag: "Look", turn: 1 })
			const put_ = yield* places.turns("code_a", {
				_tag: "PutBack",
				turn: 1,
				now: look._tag === "Look" ? look.now : assert.fail(look._tag),
			})
			assert.strictEqual(put_._tag, "PutBack")
			assert.deepStrictEqual(filesIn(cwd), files)
		}),
	)

	it.effect("gives another begun from its turn the same folders and the work outside them", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* started()
			everywhere(cwd)
			const { ".env": ____, ...files } = filesIn(cwd)
			yield* places.turnBegins("code_a", 2)
			put(cwd, "docs/a.txt", "second turn\n")
			const made = yield* places.fork("code_b", { session: "code_a", next: 2 })
			const at = made?.cwd ?? assert.fail("no place was made")
			assert.deepStrictEqual(filesIn(at), files)
			assert.deepInclude(made?.place, { folders: FOLDERS })
			assert.strictEqual(
				sh(at, "status", "--porcelain"),
				"M apps/web/b.txt\n M docs/a.txt\n D readme.md\n?? packages/ui/new.txt\n?? tools/",
			)
		}),
	)

	it.effect("has its files committed from kira, one outside the folders too", () =>
		Effect.gen(function* () {
			const { cwd, places } = yield* started()
			put(cwd, "apps/web/a.txt", "mine\n")
			put(cwd, "docs/a.txt", "mine\n")
			put(cwd, "tools/new.txt", "mine\n")
			yield* places.settle("code_a")
			const landing = makeLanding(makeSessionPlaces(here), (program, at, args) =>
				Effect.provide(runHere(program, at, args), NodeServices.layer),
			)
			const review = yield* landing.review("code_a")
			const paths = ["apps/web/a.txt", "docs/a.txt", "tools/new.txt"]
			assert.deepInclude(
				yield* landing.commit("code_a", {
					snapshot: review._tag === "Reviewed" ? review.snapshot : assert.fail(review._tag),
					message: "from kira",
					paths,
				}),
				{ _tag: "Committed" },
			)
			assert.strictEqual(sh(cwd, "diff", "--name-only", "HEAD^", "HEAD"), paths.join("\n"))
			assert.strictEqual(sh(cwd, "status", "--porcelain"), "")
		}),
	)
})
