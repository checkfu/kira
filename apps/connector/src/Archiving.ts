import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type { PlatformError } from "effect/PlatformError"
import * as Schema from "effect/Schema"
import { basename, dirname, join } from "node:path"
import type { Stay } from "@kira/wire/MachineApi"
import type { Git, GitAnswer } from "./Places.ts"

/**
 * Putting a session's worktree away when the session is archived, and bringing it back.
 *
 * All that is in it is saved first, in its own repository and beside this machine's sign-in:
 *
 * - Its files as they are, and what was staged, as a commit under a ref of Kira's own. Not on the
 *   branch: a push of the branch never carries what its person had not committed. The branch and
 *   its commits stay as they are.
 * - The files git ignores (an .env, a local database) are moved to a folder beside the worktrees.
 *   Folders a tool fills again (`REBUILT`) are the one thing not saved.
 *
 * The folder is removed only after every file in it was seen to be in one of the two. Whatever can't
 * be saved whole (a merge half done, a repository inside it, more than is moved) keeps it in place.
 */

/** Folders that git ignores and an install or a build fills again. Any other is saved. */
export const REBUILT: ReadonlySet<string> = new Set([
	"node_modules",
	".venv",
	"__pycache__",
	".next",
	".turbo",
])
/** The most that ignored files may hold together; past it the worktree stays. */
export const IGNORED_MOST = 500 * 1024 * 1024

/** What was saved of a worktree: enough to make it again as it was. */
export const Saved = Schema.Struct({
	/** the branch it was on; null for none */
	on: Schema.NullOr(Schema.String),
	head: Schema.String,
	/** its files, as a commit whose second parent holds what was staged */
	commit: Schema.String,
	/** the ignored files and folders that were moved out */
	ignored: Schema.Array(Schema.String),
})
export type Saved = typeof Saved.Type

/** The worktree, as Places.ts keeps it. */
interface Tree {
	readonly top: string
	readonly path: string
	readonly branch: string
}

/** Named for the commit too, so a later one never takes the place of one that is still needed. */
export const savedRef = (session: string, commit: string) =>
	`refs/kira/saved/${session}/${commit.slice(0, 16)}`

/** Who the saved commit is by: this machine may have no name set for git, and it is nobody's commit. */
export const BY_KIRA = {
	GIT_AUTHOR_NAME: "Kira",
	GIT_AUTHOR_EMAIL: "kira@localhost",
	GIT_COMMITTER_NAME: "Kira",
	GIT_COMMITTER_EMAIL: "kira@localhost",
}

/** What a half-done merge, rebase, pick, revert or bisect leaves in a worktree's git folder, and a lock. */
const UNDER_WAY = [
	"MERGE_HEAD",
	"CHERRY_PICK_HEAD",
	"REVERT_HEAD",
	"BISECT_LOG",
	"rebase-merge",
	"rebase-apply",
	"locked",
]

/** Why a worktree stays where it is. */
export interface Stays {
	readonly _tag: "Stays"
	readonly why: Stay
}
export const stays = (why: Stay): Stays => ({ _tag: "Stays", why })

/** Whether anything is at a path, a link that leads nowhere included. */
export const isThere = (path: string) =>
	FileSystem.FileSystem.use((files) => Effect.isSuccess(files.lstat(path)))
const removeAll = (path: string) =>
	FileSystem.FileSystem.use((files) =>
		Effect.ignore(files.remove(path, { recursive: true, force: true })),
	)
const line = (answer: GitAnswer) => answer.out.trim()
const listed = (out: string) => out.split("\0").filter((path) => path !== "")
const isRebuilt = (path: string) => path.endsWith("/") && REBUILT.has(basename(path))

/** An index of our own, so the worktree's is never written; gone once the work is done. */
export const withIndex = <A, E, R>(use: (env: Record<string, string>) => Effect.Effect<A, E, R>) =>
	FileSystem.FileSystem.use((files) =>
		Effect.acquireUseRelease(
			Effect.orDie(files.makeTempDirectory({ prefix: "kira-index-" })),
			(dir) => use({ GIT_INDEX_FILE: join(dir, "index") }),
			removeAll,
		),
	)

/**
 * The tree of everything in a worktree git does not ignore, as it is on disk. Begun from a tree and
 * not from the worktree's own index: that one remembers which files it need not read again, and a
 * file changed in the same second could be missed.
 */
const treeNow = (run: Git, path: string, from: string, env: Record<string, string>) =>
	Effect.gen(function* () {
		const begun = yield* run(path, ["read-tree", from], env)
		// fails where a file's line endings would not come back as they are
		const added = yield* run(path, ["-c", "core.safecrlf=true", "add", "-A", "."], env)
		const tree = yield* run(path, ["write-tree"], env)
		return begun.code === 0 && added.code === 0 && tree.code === 0 ? line(tree) : undefined
	})

/** How much is under a path, counted no further than `most`. Links are not followed. */
const sizeOf = (
	path: string,
	most: number,
): Effect.Effect<number, PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const found = yield* files.lstat(path)
		if (found.type !== "Directory") {
			return Number(found.size)
		}
		let size = 0
		for (const name of yield* files.readDirectory(path)) {
			size += yield* sizeOf(join(path, name), most - size)
			if (size > most) {
				break
			}
		}
		return size
	})

/** Moves each of these from one folder to the other; answers the ones that could not be. */
const moveAll = (from: string, to: string, paths: ReadonlyArray<string>) =>
	Effect.map(
		Effect.forEach(paths, (path) =>
			Effect.gen(function* () {
				const source = join(from, path)
				const target = join(to, path)
				// moved before this program was cut off
				if (!(yield* isThere(source)) && (yield* isThere(target))) {
					return []
				}
				// nothing is written over
				if (yield* isThere(target)) {
					return [path]
				}
				const files = yield* FileSystem.FileSystem
				const moved = yield* files
					.makeDirectory(dirname(target), { recursive: true })
					.pipe(Effect.andThen(files.rename(source, target)), Effect.isSuccess)
				return moved ? [] : [path]
			}),
		),
		(left) => left.flat(),
	)

/**
 * Whether git passes any file of a worktree through a filter that may take something out of it on its
 * way in, which would not come back. lfs keeps it all. One that can't be asked counts as filtered.
 */
export const isFiltered = (run: Git, path: string) =>
	Effect.gen(function* () {
		const filters = yield* run(path, [
			"config",
			"--name-only",
			"--get-regexp",
			"^filter[.].*[.]clean$",
		])
		for (const each of filters.out.split("\n")) {
			const name = each.slice("filter.".length, -".clean".length)
			if (each === "" || name === "lfs") {
				continue
			}
			const through = yield* run(path, [
				"ls-files",
				"--cached",
				"--others",
				"--exclude-standard",
				"--",
				`:(attr:filter=${name})`,
			])
			if (through.code !== 0 || through.out !== "") {
				return true
			}
		}
		return false
	})

/** Saves what git can hold of a worktree, and says what else there is to move. */
export const save = (
	run: Git,
	session: string,
	{ path }: Tree,
): Effect.Effect<{ readonly _tag: "Saved"; readonly saved: Saved } | Stays> =>
	Effect.gen(function* () {
		const gitDir = yield* run(path, ["rev-parse", "--absolute-git-dir"])
		const head = yield* run(path, ["rev-parse", "--verify", "HEAD^{commit}"])
		if (gitDir.code !== 0 || head.code !== 0) {
			return stays("unread")
		}
		for (const name of UNDER_WAY) {
			if (yield* isThere(join(line(gitDir), name))) {
				return stays(name === "locked" ? "locked" : "half_done")
			}
		}
		const sparse = yield* run(path, ["config", "--bool", "core.sparseCheckout"])
		if (line(sparse) === "true") {
			return stays("partial")
		}
		const trees = yield* run(path, ["worktree", "list", "--porcelain"])
		const inside = trees.out.split("\n").some((each) => each.startsWith(`worktree ${path}/`))
		if (trees.code !== 0 || inside) {
			return stays("worktree_inside")
		}
		if (yield* isFiltered(run, path)) {
			return stays("filtered")
		}
		const on = yield* run(path, ["symbolic-ref", "--short", "-q", "HEAD"])
		// fails while files have conflicts
		const staged = yield* run(path, ["write-tree"])
		if (staged.code !== 0 || (on.code !== 0 && on.code !== 1)) {
			return stays("staged_unsaved")
		}
		const tree = yield* withIndex((env) => treeNow(run, path, line(staged), env))
		if (tree === undefined) {
			return stays("files_unsaved")
		}
		// a repository inside this one is saved by its address alone, never its files
		const modes = yield* run(path, ["ls-tree", "-r", "--format=%(objectmode)", tree])
		if (modes.code !== 0 || modes.out.includes("160000")) {
			return stays("repository_inside")
		}
		const ignored = yield* run(path, [
			"ls-files",
			"-z",
			"--others",
			"--ignored",
			"--exclude-standard",
			"--directory",
		])
		if (ignored.code !== 0) {
			return stays("ignored_unread")
		}
		const moving = listed(ignored.out).filter((each) => !isRebuilt(each))
		const size = yield* Effect.gen(function* () {
			let all = 0
			for (const each of moving) {
				all += yield* sizeOf(join(path, each), IGNORED_MOST - all)
				if (all > IGNORED_MOST) {
					break
				}
			}
			return all
		}).pipe(Effect.orElseSucceed(() => Number.POSITIVE_INFINITY))
		if (size > IGNORED_MOST) {
			return stays("ignored_large")
		}
		const index = yield* run(
			path,
			["commit-tree", line(staged), "-p", line(head), "-m", "Staged when Kira saved this"],
			BY_KIRA,
		)
		const commit =
			index.code === 0
				? yield* run(
						path,
						[
							"commit-tree",
							tree,
							"-p",
							line(head),
							"-p",
							line(index),
							"-m",
							"Saved by Kira on archive",
						],
						BY_KIRA,
					)
				: index
		if (commit.code !== 0) {
			return stays("files_unsaved")
		}
		const kept = yield* run(path, ["update-ref", savedRef(session, line(commit)), line(commit)])
		return kept.code === 0
			? {
					_tag: "Saved",
					saved: {
						on: on.code === 0 ? line(on) : null,
						head: line(head),
						commit: line(commit),
						ignored: moving,
					},
				}
			: stays("files_unsaved")
	})

/**
 * Moves the ignored files out, as they are and with their permissions, into a folder only its owner
 * opens: one may hold a secret. When one can't be moved, all of them go back. */
export const moveOut = (tree: Tree, aside: string, saved: Saved) =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const closed = yield* files
			.makeDirectory(aside, { recursive: true, mode: 0o700 })
			.pipe(Effect.andThen(files.chmod(aside, 0o700)), Effect.isSuccess)
		if (!closed) {
			return false
		}
		const left = yield* moveAll(tree.path, aside, saved.ignored)
		if (left.length > 0) {
			yield* moveAll(
				aside,
				tree.path,
				saved.ignored.filter((path) => !left.includes(path)),
			)
		}
		return left.length === 0
	})

/** Puts the ignored files back; answers whether all of them are there. Nothing is written over. */
export const moveBack = (tree: Tree, aside: string, saved: Saved) =>
	Effect.gen(function* () {
		const left = yield* moveAll(aside, tree.path, saved.ignored)
		if (left.length === 0) {
			yield* removeAll(aside)
		}
		return left.length === 0
	})

/**
 * Whether every file still in a worktree is in what was saved, read from disk now: the last thing
 * asked before it is removed.
 */
export const isAllSaved = (run: Git, { path }: Tree, { commit }: Saved) =>
	withIndex((env) =>
		Effect.gen(function* () {
			const wanted = yield* run(path, ["rev-parse", `${commit}^{tree}`])
			const now = yield* treeNow(run, path, commit, env)
			const others = yield* run(path, ["ls-files", "-z", "--others", "--directory"], env)
			if (wanted.code !== 0 || now !== line(wanted) || others.code !== 0) {
				return false
			}
			for (const each of listed(others.out)) {
				if (isRebuilt(each)) {
					continue
				}
				// a folder with nothing in it but folders holds no file
				if (yield* Effect.orElseSucceed(holdsFile(join(path, each)), () => true)) {
					return false
				}
			}
			return true
		}),
	)

const holdsFile = (path: string): Effect.Effect<boolean, PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		if ((yield* files.lstat(path)).type !== "Directory") {
			return true
		}
		for (const name of yield* files.readDirectory(path)) {
			if (!REBUILT.has(name) && (yield* holdsFile(join(path, name)))) {
				return true
			}
		}
		return false
	})

/** Removes the folder of a worktree that is saved whole, and git's note of it. Answers whether it is gone. */
export const remove = (run: Git, { top, path }: Tree) =>
	Effect.gen(function* () {
		yield* removeAll(path)
		if (yield* isThere(path)) {
			return false
		}
		yield* run(top, ["worktree", "remove", "--force", path])
		return true
	})

/**
 * Makes a worktree again as it was saved: its branch, its files, what was staged, and the ignored
 * files. A branch that has moved on since, or is checked out elsewhere, is left alone, and the
 * worktree gets one of its own where it was. What was saved is dropped only once all of it is back.
 */
export const bringBack = (
	run: Git,
	session: string,
	tree: Tree,
	aside: string,
	saved: Saved,
): Effect.Effect<
	{ readonly _tag: "Back"; readonly branch: string; readonly whole: boolean } | Stays
> =>
	Effect.gen(function* () {
		const { top, path } = tree
		const has = (branch: string) =>
			run(top, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])
		const add = (...args: ReadonlyArray<string>) =>
			Effect.map(run(top, ["worktree", "add", ...args]), ({ code }) => code === 0)
		/** The branch it is made on; undefined when git would not make it. */
		const made = Effect.gen(function* () {
			if (saved.on === null) {
				return (yield* add("--detach", path, saved.head)) ? tree.branch : undefined
			}
			const tip = yield* has(saved.on)
			if (tip.code !== 0 && (yield* add("-b", saved.on, path, saved.head))) {
				return saved.on
			}
			if (line(tip) === saved.head && (yield* add(path, saved.on))) {
				return saved.on
			}
			for (let at = 1; at < 100; at += 1) {
				const name = `${tree.branch}-restored${at === 1 ? "" : `-${at}`}`
				if ((yield* has(name)).code !== 0) {
					return (yield* add("-b", name, path, saved.head)) ? name : undefined
				}
			}
			return undefined
		})
		if ((yield* run(top, ["cat-file", "-e", `${saved.commit}^{commit}`])).code !== 0) {
			return stays("lost")
		}
		// made already, by a start of this program that was cut off: gone on with, never removed
		const there = yield* isThere(path)
		const on = there ? yield* run(path, ["symbolic-ref", "--short", "-q", "HEAD"]) : undefined
		const branch = on === undefined ? yield* made : on.code === 0 ? line(on) : tree.branch
		if (branch === undefined) {
			return stays("unmade")
		}
		const files = yield* run(path, ["read-tree", "--reset", "-u", `${saved.commit}^{tree}`])
		const staged = yield* run(path, ["read-tree", `${saved.commit}^2^{tree}`])
		yield* run(path, ["update-index", "-q", "--refresh"])
		const moved = yield* moveBack(tree, aside, saved)
		const whole =
			files.code === 0 && staged.code === 0 && moved && (yield* isBack(run, path, saved.commit))
		if (whole) {
			yield* run(top, ["update-ref", "-d", savedRef(session, saved.commit), saved.commit])
		}
		return { _tag: "Back", branch, whole }
	})

/** Whether the files that were saved are on disk as they were. */
const isBack = (run: Git, path: string, commit: string) =>
	withIndex((env) =>
		Effect.gen(function* () {
			const wanted = yield* run(path, ["rev-parse", `${commit}^{tree}`])
			return wanted.code === 0 && (yield* treeNow(run, path, commit, env)) === line(wanted)
		}),
	)
