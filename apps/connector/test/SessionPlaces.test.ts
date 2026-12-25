import { assert, describe, it, vi } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { worktreesPath } from "../src/Places.ts"
import { makeSessionPlaces } from "../src/SessionPlaces.ts"
import { FILES_PUT_BACK } from "../src/TurnNotes.ts"
import { here } from "./machine.ts"

// A session with two repositories, against git itself: what is pinned here is what git and the disk
// then hold, above all that nothing of either is lost.

const sh = (cwd: string, ...args: ReadonlyArray<string>) =>
	execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
		encoding: "utf8",
	}).trim()
const put = (folder: string, name: string, text: string) => {
	mkdirSync(dirname(join(folder, name)), { recursive: true })
	writeFileSync(join(folder, name), text)
}
const read = (folder: string, name: string) => readFileSync(join(folder, name), "utf8")

const START = { base: null, baseBranch: null }
const BRANCH = "kira/code_a"

/** Two repositories of its person's, and this machine's kept things beside them. */
const two = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "kira-several-")))
	vi.stubEnv("KIRA_CONFIG_DIR", join(root, "config"))
	const repository = (name: string) => {
		const at = join(root, name)
		mkdirSync(at)
		sh(at, "init", "-q", "-b", "main")
		put(at, "a.txt", `${name}\n`)
		put(at, ".gitignore", ".env\n")
		put(at, ".env", `KEY=${name}\n`)
		sh(at, "add", ".")
		sh(at, "commit", "-q", "-m", "first")
		return at
	}
	return { api: repository("api"), web: repository("web"), root }
}

/** A session at work in both. */
const going = Effect.gen(function* () {
	const { api, web, root } = two()
	const places = makeSessionPlaces(here)
	const repos = [
		{ name: "api", folder: api, start: START },
		{ name: "web", folder: web, start: START },
	]
	const made = yield* places.houseEach("code_a", repos)
	assert.strictEqual(made._tag, "Made")
	return { api, web, root, places, repos, made, cwd: join(worktreesPath(), "code_a") }
})
const has = (repo: string, branch: string) => sh(repo, "branch", "--list", branch) !== ""
const kept = () => readdirSync(worktreesPath())

describe("a session with several repositories", () => {
	it.effect("has a worktree of each in one folder, on a branch of one name", () =>
		Effect.gen(function* () {
			const { api, web, places, repos, made, cwd } = yield* going
			assert.deepStrictEqual(readdirSync(cwd).toSorted(), ["api", "web"])
			assert.strictEqual(read(cwd, "api/a.txt"), "api\n")
			assert.strictEqual(read(cwd, "web/a.txt"), "web\n")
			for (const name of ["api", "web"]) {
				assert.strictEqual(sh(join(cwd, name), "symbolic-ref", "--short", "HEAD"), BRANCH)
			}
			assert.deepInclude(made, {
				cwd,
				place: {
					_tag: "Worktree",
					path: cwd,
					branch: BRANCH,
					base: sh(api, "rev-parse", "HEAD"),
					repos: [
						{ name: "api", branch: BRANCH },
						{ name: "web", branch: BRANCH },
					],
				},
			})
			// a start tried again has the same ones
			assert.deepStrictEqual(yield* places.houseEach("code_a", repos), made)
			assert.strictEqual(sh(web, "symbolic-ref", "--short", "HEAD"), "main")
			assert.deepStrictEqual(yield* places.open, ["code_a"])
		}),
	)

	it.effect("is told of each where two names come to one variable", () =>
		Effect.gen(function* () {
			const { api, web, places, cwd } = yield* going
			yield* places.houseEach("code_b", [
				{ name: "my-app", folder: api, start: START },
				{ name: "my_app", folder: web, start: START },
			])
			const at = join(cwd, "..", "code_b")
			assert.deepInclude((yield* places.made("code_b"))?.env, {
				KIRA_REPO_MY_APP: join(at, "my-app"),
				KIRA_REPO_MY_APP_2: join(at, "my_app"),
			})
		}),
	)

	it.effect("is told of each by name, and is given the files each ignores", () =>
		Effect.gen(function* () {
			const { api, places, cwd } = yield* going
			const made = yield* places.made("code_a")
			assert.deepInclude(made?.env, {
				KIRA_ROOT: api,
				KIRA_WORKTREE: join(cwd, "api"),
				KIRA_BRANCH: BRANCH,
				KIRA_REPO_API: join(cwd, "api"),
				KIRA_REPO_WEB: join(cwd, "web"),
			})
			assert.deepStrictEqual(yield* made?.copy(null) ?? Effect.succeed([]), [
				"api/.env",
				"web/.env",
			])
			assert.strictEqual(read(cwd, "web/.env"), "KEY=web\n")
		}),
	)

	it.effect("has none of them where one can't be made, and leaves what stood there", () =>
		Effect.gen(function* () {
			const { api, web, root } = two()
			const places = makeSessionPlaces(here)
			// its branch is there already, with someone's commit on it
			sh(web, "branch", BRANCH)
			const made = yield* places.houseEach("code_a", [
				{ name: "api", folder: api, start: START },
				{ name: "web", folder: web, start: START },
			])
			assert.deepStrictEqual(made, { _tag: "Unmade", name: "web" })
			assert.deepStrictEqual(kept(), [])
			assert.isFalse(has(api, BRANCH))
			assert.isTrue(has(web, BRANCH))
			assert.strictEqual(read(root, "api/a.txt"), "api\n")
		}),
	)

	it.effect("has none where a name could lead out of its folder, or two are one", () =>
		Effect.gen(function* () {
			const { api, web } = two()
			const places = makeSessionPlaces(here)
			for (const names of [
				["api", ".."],
				["api", "../web"],
				["api", ".git"],
				["api", "API"],
			]) {
				const [first = "", second = ""] = names
				const made = yield* places.houseEach("code_a", [
					{ name: first, folder: api, start: START },
					{ name: second, folder: web, start: START },
				])
				assert.strictEqual(made._tag, "Unmade", second)
				assert.isFalse(existsSync(worktreesPath()), second)
			}
		}),
	)
})

describe("what several repositories hold of a session", () => {
	it.effect("is named by repository: its changes, one of them, and its files", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* going
			put(cwd, "api/a.txt", "api\nmore\n")
			put(cwd, "web/new.txt", "one\n")
			const [unworked] = yield* places.unworked()
			assert.strictEqual(unworked?.session, "code_a")
			assert.deepStrictEqual(
				unworked?.work.files.map(({ path, kind }) => [path, kind]),
				[
					["api/a.txt", "changed"],
					["web/new.txt", "added"],
				],
			)
			assert.deepStrictEqual(yield* places.patch("code_a", "api/a.txt"), {
				_tag: "Shown",
				before: "api\n",
				after: "api\nmore\n",
			})
			// one that is in none of them is no way to read anything else
			assert.strictEqual((yield* places.patch("code_a", "../code_a.repos"))._tag, "Failed")
			const top = yield* places.files("code_a", { _tag: "Folder", path: "/", page: null })
			assert.deepStrictEqual(
				top._tag === "Folder" ? top.read.entries.map(({ name }) => name) : [],
				["api", "web"],
			)
			const found = yield* places.files("code_a", { _tag: "Find", query: "o" })
			assert.deepStrictEqual(
				found._tag === "Find" ? found.found.matches.map(({ path }) => path) : [],
				["/api/a.txt", "/web/new.txt"],
			)
			// taken as it is, it is not said again
			if (unworked !== undefined) {
				yield* places.worked("code_a", unworked.work)
			}
			assert.deepStrictEqual(yield* places.unworked(), [])
		}),
	)

	it.effect("is kept at each turn under one number, and its agent told of both", () =>
		Effect.gen(function* () {
			const { api, web, places, cwd } = yield* going
			yield* places.turnBegins("code_a", 1)
			const refs = (repo: string) =>
				sh(repo, "for-each-ref", "--format=%(refname:lstrip=-1)", "refs/kira/turns")
			assert.strictEqual(refs(api), "00000001")
			assert.strictEqual(refs(web), "00000001")
			const file = yield* places.files("code_a", { _tag: "File", path: "/web/a.txt" })
			const version = file._tag === "File" && file.read._tag === "Text" ? file.read.version : ""
			const saved = yield* places.files("code_a", {
				_tag: "Write",
				path: "/web/a.txt",
				was: version ?? "",
				text: "theirs\n",
			})
			assert.strictEqual(saved._tag, "Write")
			assert.strictEqual(read(cwd, "web/a.txt"), "theirs\n")
			const notes = (yield* places.turnBegins("code_a", 4)).join("")
			assert.include(notes, '"web/a.txt"')
			assert.notInclude(notes, FILES_PUT_BACK)
		}),
	)
})

describe("the turns of a session with several repositories", () => {
	/** A turn that changed both, after files of its person's stood in each. */
	const turned = Effect.gen(function* () {
		const session = yield* going
		const { places, cwd } = session
		put(cwd, "api/mine.txt", "mine\n")
		put(cwd, "web/b/deep.txt", "mine\n")
		yield* places.turnBegins("code_a", 1)
		put(cwd, "api/a.txt", "by the agent\n")
		rmSync(join(cwd, "api/mine.txt"))
		put(cwd, "web/b/deep.txt", "by the agent\n")
		put(cwd, "web/new.txt", "by the agent\n")
		return session
	})
	const texts = (cwd: string) =>
		["api/a.txt", "api/mine.txt", "web/b/deep.txt", "web/new.txt"].map((name) =>
			existsSync(join(cwd, name)) ? read(cwd, name) : null,
		)
	const BEFORE = ["api\n", "mine\n", "mine\n", null]
	const AFTER = ["by the agent\n", null, "by the agent\n", "by the agent\n"]
	const CHANGED = ["api/a.txt", "api/mine.txt", "web/b/deep.txt", "web/new.txt"]

	it.effect("are read as one, each file by its repository", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* turned
			const listed = yield* places.turns("code_a", { _tag: "List" })
			assert.deepStrictEqual(
				listed._tag === "List" ? listed.turns.map(({ number, said }) => [number, said]) : [],
				[[1, 1]],
			)
			yield* places.turnBegins("code_a", 5)
			put(cwd, "web/new.txt", "since\n")
			const turn = yield* places.turns("code_a", { _tag: "Read", turn: 1 })
			assert.deepStrictEqual(
				turn._tag === "Read" ? turn.work.files.map(({ path }) => path).toSorted() : [],
				CHANGED,
			)
			const file = (path: string) => places.turns("code_a", { _tag: "File", turn: 1, path })
			assert.deepStrictEqual(yield* file("web/new.txt"), {
				_tag: "File",
				patch: { _tag: "Shown", before: "", after: "by the agent\n" },
			})
			assert.deepNestedInclude(yield* file("new.txt"), { "patch._tag": "Failed" })
		}),
	)

	it.effect("go back in both at once, and that is taken back in both", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* turned
			const seen = yield* places.turns("code_a", { _tag: "Look", turn: 1 })
			const now = seen._tag === "Look" ? seen.now : ""
			assert.deepStrictEqual(
				seen._tag === "Look" ? seen.work.files.map(({ path }) => path).toSorted() : [],
				CHANGED,
			)
			const done = yield* places.turns("code_a", { _tag: "PutBack", turn: 1, now })
			assert.deepInclude(done, { _tag: "PutBack", kept: 2 })
			assert.deepStrictEqual(texts(cwd), BEFORE)
			const undone = yield* places.turns("code_a", {
				_tag: "PutBack",
				turn: 2,
				now: done._tag === "PutBack" ? done.now : "",
			})
			assert.strictEqual(undone._tag, "PutBack")
			assert.deepStrictEqual(texts(cwd), AFTER)
		}),
	)

	it.effect("leave both as they are where the second can't go back", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* turned
			const back = Effect.gen(function* () {
				const seen = yield* places.turns("code_a", { _tag: "Look", turn: 1 })
				const now = seen._tag === "Look" ? seen.now : ""
				return yield* places.turns("code_a", { _tag: "PutBack", turn: 1, now })
			})
			// changed since its person was shown it
			const stale = yield* places.turns("code_a", { _tag: "Look", turn: 1 })
			put(cwd, "web/a.txt", "theirs\n")
			assert.deepStrictEqual(
				yield* places.turns("code_a", {
					_tag: "PutBack",
					turn: 1,
					now: stale._tag === "Look" ? stale.now : "",
				}),
				{ _tag: "Not", why: "changed" },
			)
			assert.deepStrictEqual(texts(cwd), AFTER)
			// git ignores what stands where a file of the second would go
			rmSync(join(cwd, "web/b"), { recursive: true })
			put(cwd, "web/.gitignore", ".env\nb\n")
			put(cwd, "web/b", "ignored, and mine\n")
			assert.deepStrictEqual(yield* back, { _tag: "Not", why: "in_the_way" })
			assert.strictEqual(read(cwd, "web/b"), "ignored, and mine\n")
			assert.strictEqual(read(cwd, "api/a.txt"), "by the agent\n")
			assert.isFalse(existsSync(join(cwd, "api/mine.txt")))
		}),
	)

	it.effect("bring the first back where git stops in the second", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* turned
			const seen = yield* places.turns("code_a", { _tag: "Look", turn: 1 })
			// nothing in this folder can be written over
			chmodSync(join(cwd, "web/b"), 0o555)
			const told = yield* places
				.turns("code_a", {
					_tag: "PutBack",
					turn: 1,
					now: seen._tag === "Look" ? seen.now : "",
				})
				.pipe(Effect.ensuring(Effect.sync(() => chmodSync(join(cwd, "web/b"), 0o755))))
			assert.deepStrictEqual(told, { _tag: "Not", why: "failed" })
			assert.deepStrictEqual(texts(cwd), AFTER)
			// no file of the first was put back in the end, so it keeps its turn alone
			const refs = sh(join(cwd, "api"), "for-each-ref", "refs/kira/turns")
			assert.lengthOf(refs.split("\n"), 1)
		}),
	)

	it.effect("are not there once one of its worktrees is gone", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* turned
			rmSync(join(cwd, "web"), { recursive: true })
			assert.deepStrictEqual(yield* places.turns("code_a", { _tag: "List" }), {
				_tag: "Not",
				why: "no_worktree",
			})
		}),
	)
})

describe("a session with several repositories that ended", () => {
	it.effect("goes with its branches where it left all as it found them", () =>
		Effect.gen(function* () {
			const { api, web, places } = yield* going
			const place = yield* places.settle("code_a")
			assert.deepStrictEqual(place, { _tag: "Cleared", branch: BRANCH })
			assert.isFalse(has(api, BRANCH) || has(web, BRANCH))
			assert.isFalse(existsSync(join(worktreesPath(), "code_a")))
			// nothing is left of it once kira knows
			assert.deepStrictEqual(yield* places.unsaid, [{ session: "code_a", place }])
			if (place !== undefined) {
				yield* places.said("code_a", place)
			}
			assert.deepStrictEqual(kept(), [])
		}),
	)

	it.effect("keeps every one where one holds work, or a file is beside them", () =>
		Effect.gen(function* () {
			for (const name of ["web/new.txt", "notes.txt"]) {
				const { api, web, places, cwd } = yield* going
				put(cwd, name, "work\n")
				assert.strictEqual((yield* places.settle("code_a"))?._tag, "Worktree", name)
				assert.deepStrictEqual(yield* places.open, [], name)
				assert.isTrue(has(api, BRANCH) && has(web, BRANCH), name)
				assert.strictEqual(read(cwd, name), "work\n")
				assert.strictEqual(read(cwd, "api/a.txt"), "api\n", name)
			}
		}),
	)

	it.effect("is put away and comes back with all its work in both", () =>
		Effect.gen(function* () {
			const { api, places, cwd } = yield* going
			put(cwd, "api/a.txt", "changed\n")
			put(cwd, "web/new.txt", "work\n")
			put(cwd, "web/.env", "KEY=mine\n")
			sh(join(cwd, "api"), "add", "a.txt")
			yield* places.settle("code_a")
			const away = yield* places.putAway("code_a")
			assert.deepStrictEqual(away, { _tag: "Cleared", branch: BRANCH, saved: true })
			assert.isFalse(existsSync(cwd))
			assert.deepStrictEqual(yield* places.away, ["code_a"])
			const back = yield* makeSessionPlaces(here).restore("code_a")
			assert.deepInclude(back, { _tag: "Back", whole: true })
			assert.strictEqual(read(cwd, "api/a.txt"), "changed\n")
			assert.strictEqual(sh(join(cwd, "api"), "diff", "--cached", "--name-only"), "a.txt")
			assert.strictEqual(read(cwd, "web/new.txt"), "work\n")
			assert.strictEqual(read(cwd, "web/.env"), "KEY=mine\n")
			assert.deepStrictEqual(yield* places.away, [])
			assert.strictEqual(sh(api, "for-each-ref", "refs/kira/saved"), "")
		}),
	)

	it.effect("keeps what can't be saved where it is, and says why", () =>
		Effect.gen(function* () {
			const { places, cwd } = yield* going
			put(cwd, "api/a.txt", "changed\n")
			// in neither repository, so in nothing that is saved
			put(cwd, "notes.txt", "mine\n")
			yield* places.settle("code_a")
			assert.deepStrictEqual(yield* places.putAway("code_a"), {
				_tag: "Stays",
				why: "loose_files",
			})
			assert.deepStrictEqual(readdirSync(cwd), ["notes.txt"])
			const [unsaid] = yield* places.unsaid
			assert.deepInclude(unsaid?.place, { _tag: "Cleared", saved: true, stays: "loose_files" })
			// one repository half way through a merge stays, and the other is saved all the same
			yield* places.restore("code_a")
			const git = sh(join(cwd, "web"), "rev-parse", "--absolute-git-dir")
			writeFileSync(join(git, "MERGE_HEAD"), "")
			assert.deepStrictEqual(yield* places.putAway("code_a"), { _tag: "Stays", why: "half_done" })
			assert.deepStrictEqual(readdirSync(cwd).toSorted(), ["notes.txt", "web"])
			rmSync(join(git, "MERGE_HEAD"))
			assert.deepInclude(yield* places.restore("code_a"), { whole: true })
			assert.strictEqual(read(cwd, "api/a.txt"), "changed\n")
			assert.strictEqual(read(cwd, "notes.txt"), "mine\n")
		}),
	)

	it.effect("is forgotten whole once its person deletes it", () =>
		Effect.gen(function* () {
			const { api, web, places, cwd } = yield* going
			put(cwd, "web/new.txt", "work\n")
			yield* places.turnBegins("code_a", 1)
			assert.deepStrictEqual(yield* places.forget("code_a"), [])
			assert.isFalse(has(api, BRANCH) || has(web, BRANCH))
			assert.strictEqual(sh(web, "for-each-ref", "refs/kira"), "")
			assert.deepStrictEqual(kept(), [])
			assert.strictEqual(read(web, "a.txt"), "web\n")
		}),
	)
})

it.effect("another begun from its turn has both as they were then", () =>
	Effect.gen(function* () {
		const { places, cwd } = yield* going
		put(cwd, "api/a.txt", "then\n")
		put(cwd, "web/new.txt", "then\n")
		yield* places.turnBegins("code_a", 3)
		put(cwd, "api/a.txt", "since\n")
		rmSync(join(cwd, "web/new.txt"))
		const forked = yield* places.fork("code_b", { session: "code_a", next: 3 })
		const other = forked?.cwd ?? ""
		assert.strictEqual(read(other, "api/a.txt"), "then\n")
		assert.strictEqual(read(other, "web/new.txt"), "then\n")
		assert.strictEqual(read(cwd, "api/a.txt"), "since\n")
		assert.strictEqual(sh(join(other, "web"), "symbolic-ref", "--short", "HEAD"), "kira/code_b")
	}),
)

it.effect(
	"another that goes on from it has its folder and both its branches, or none of them",
	() =>
		Effect.gen(function* () {
			const { api, web, places, cwd } = yield* going
			put(cwd, "api/a.txt", "work\n")
			put(cwd, "web/new.txt", "work\n")
			yield* places.settle("code_a")
			const taken = yield* places.takeUp("code_b", "code_a")
			assert.deepInclude(taken, { cwd })
			// asked again, as after a restart, it is the same
			assert.deepStrictEqual(yield* places.takeUp("code_b", "code_a"), taken)
			assert.deepStrictEqual(yield* places.open, ["code_b"])
			// the first holds nothing any more: forgetting it leaves all of it
			assert.deepStrictEqual(yield* places.forget("code_a"), [])
			assert.strictEqual(read(cwd, "api/a.txt"), "work\n")
			// archived and restored, it is back where it was
			yield* places.settle("code_b")
			assert.deepInclude(yield* places.putAway("code_b"), { _tag: "Cleared", saved: true })
			assert.isFalse(existsSync(cwd))
			assert.deepInclude(yield* places.restore("code_b"), { whole: true })
			assert.strictEqual(read(cwd, "web/new.txt"), "work\n")
			// one of the two gone, neither is taken
			rmSync(join(cwd, "web"), { recursive: true })
			assert.strictEqual(yield* places.takeUp("code_c", "code_b"), "gone")
			assert.strictEqual(read(cwd, "api/a.txt"), "work\n")
			assert.isTrue(has(api, BRANCH) && has(web, BRANCH))
		}),
)

it.effect("deleting the first leaves the work of one cut off as it took its folder over", () =>
	Effect.gen(function* () {
		const { api, web, places, cwd } = yield* going
		put(cwd, "api/a.txt", "work\n")
		put(cwd, "web/new.txt", "work\n")
		yield* places.settle("code_a")
		// what was written down of the first, before any of it was handed on
		const records = ["code_a.repos", "code_a@1.json", "code_a@2.json"].map(
			(name) => [name, read(worktreesPath(), name)] as const,
		)
		yield* places.takeUp("code_b", "code_a")
		const isWhole = (when: string) => {
			assert.strictEqual(read(cwd, "api/a.txt"), "work\n", when)
			assert.strictEqual(read(cwd, "web/new.txt"), "work\n", when)
			assert.isTrue(has(api, BRANCH) && has(web, BRANCH), when)
		}
		// cut off before the first one's own record went, with its repositories handed on or not
		for (const left of [records.slice(0, 1), records]) {
			for (const [name, text] of left) {
				put(worktreesPath(), name, text)
			}
			assert.deepStrictEqual(yield* places.forget("code_a"), [])
			isWhole(`${left.length} records`)
		}
		// and so it is with one worktree alone
		put(worktreesPath(), "code_c.json", read(worktreesPath(), "code_b@1.json"))
		assert.deepStrictEqual(yield* places.forget("code_c"), [])
		isWhole("one alone")
		// deleting the one that went on takes all of it, as nothing else holds it now
		assert.deepStrictEqual(yield* places.forget("code_b"), [])
		assert.isFalse(existsSync(cwd))
		assert.isFalse(has(api, BRANCH) || has(web, BRANCH))
	}),
)
