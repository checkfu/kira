import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import { join } from "node:path"
import { BY_KIRA, isFiltered, isThere, withIndex } from "./Archiving.ts"
import type { Git, GitAnswer } from "./Places.ts"

/**
 * A session's worktree as it was before each of its agent's turns, so a turn can be read on its own
 * and taken back.
 *
 * A checkpoint is a commit of every file git does not ignore, under a ref of Kira's own in the
 * worktree's repository. The branch and the index are never written. Besides one for each turn there
 * is `rest`: the files as the last turn left them. It stands in for a turn whose start this program
 * saw too late, when its agent may have changed something already.
 *
 * Files git ignores are in no checkpoint, and putting files back leaves them alone.
 */

/** How many turns are kept; older ones go. */
export const TURNS_KEPT = 30

/** A worktree: its repository and its folder. */
interface Tree {
	readonly top: string
	readonly path: string
}

/**
 * - `turn`: the files before a turn.
 * - `put_back`: the files as they were when some were put back, so that can be taken back too.
 */
export type Why = "turn" | "put_back"
export interface Checkpoint {
	readonly number: number
	/** when it was made, in milliseconds */
	readonly at: number
	readonly why: Why
}

/**
 * What putting files back came to. `changed`: the files are not what its person was shown any more;
 * `in_the_way`: a file git ignores now stands where one would go. Nothing was touched but by `done`.
 */
export type PutBack = "done" | "changed" | "in_the_way" | "gone" | "failed"

const WORDS: Readonly<Record<Why, string>> = {
	turn: "Before a turn",
	put_back: "Before files were put back",
}

const line = (answer: GitAnswer) => answer.out.trim()

const refsOf = (session: string) => `refs/kira/turns/${session}`
// as many digits each, so their names sort as their numbers do
const turnRef = (session: string, number: number) =>
	`${refsOf(session)}/${String(number).padStart(8, "0")}`
const restRef = (session: string) => `${refsOf(session)}/rest`

export const makeCheckpoints = Effect.fnUntraced(function* (run: Git) {
	const files = yield* FileSystem.FileSystem
	const here = Effect.provideService(FileSystem.FileSystem, files)
	/**
	 * The tree of a worktree's files as they are now, in an index that is a copy of the worktree's:
	 * git then reads again only what changed since. The copy keeps the time of the original, to the
	 * second below, since by it git knows which files it can't trust to be unchanged.
	 */
	const treeIn = (path: string, env: Record<string, string>) =>
		Effect.gen(function* () {
			const gitDir = yield* run(path, ["rev-parse", "--absolute-git-dir"])
			const copied = yield* Effect.gen(function* () {
				const index = join(line(gitDir), "index")
				const copy = env["GIT_INDEX_FILE"] ?? ""
				const { mtime } = yield* files.stat(index)
				yield* files.copyFile(index, copy)
				const at = Option.match(mtime, {
					onNone: () => 0,
					onSome: (when) => Math.floor(when.getTime() / 1000),
				})
				yield* files.utimes(copy, at, at)
			}).pipe(Effect.isSuccess)
			if (gitDir.code !== 0 || !copied) {
				return undefined
			}
			// fails where a file's line endings would not come back as they are
			const added = yield* run(path, ["-c", "core.safecrlf=true", "add", "-A", "."], env)
			const tree = yield* run(path, ["write-tree"], env)
			return added.code === 0 && tree.code === 0 ? line(tree) : undefined
		})
	const treeNow = ({ path }: Tree) => here(withIndex((env) => treeIn(path, env)))

	/** Keeps a tree under a ref. Answers whether it is kept. */
	const keep = ({ path }: Tree, ref: string, tree: string, why: Why) =>
		Effect.gen(function* () {
			const commit = yield* run(
				path,
				["commit-tree", tree, "-p", "HEAD", "-m", WORDS[why]],
				BY_KIRA,
			)
			return commit.code === 0 && (yield* run(path, ["update-ref", ref, line(commit)])).code === 0
		})

	/** The checkpoints kept, the last first. */
	const list = ({ top }: Tree, session: string) =>
		Effect.map(
			run(top, [
				"for-each-ref",
				"--sort=-refname",
				"--format=%(refname)%09%(committerdate:unix)%09%(contents:subject)",
				refsOf(session),
			]),
			({ out }): ReadonlyArray<Checkpoint> =>
				out.split("\n").flatMap((each) => {
					const [ref = "", at = "", words = ""] = each.split("\t")
					const number = /\/(\d{8})$/u.exec(ref)?.[1]
					return number === undefined
						? []
						: [
								{
									number: Number(number),
									at: Number(at) * 1000,
									why: words === WORDS.put_back ? "put_back" : "turn",
								},
							]
				}),
		)

	/** Keeps a tree as the next checkpoint, and lets the oldest go. */
	const keepNext = (at: Tree, session: string, tree: string, why: Why) =>
		Effect.gen(function* () {
			const before = yield* list(at, session)
			const kept = yield* keep(at, turnRef(session, (before[0]?.number ?? 0) + 1), tree, why)
			for (const { number } of before.slice(TURNS_KEPT - 1)) {
				yield* run(at.top, ["update-ref", "-d", turnRef(session, number)])
			}
			return kept
		})

	const treeAt = ({ top }: Tree, ref: string) =>
		Effect.map(run(top, ["rev-parse", "--verify", "-q", `${ref}^{tree}`]), (found) =>
			found.code === 0 ? line(found) : undefined,
		)

	/** What a checkpoint is read against: the one after it, or the files as they are now. */
	const spanOf = (at: Tree, session: string, number: number) =>
		Effect.gen(function* () {
			const from = yield* treeAt(at, turnRef(session, number))
			const next = (yield* list(at, session)).findLast((each) => each.number > number)
			const to =
				next === undefined ? yield* treeNow(at) : yield* treeAt(at, turnRef(session, next.number))
			return from === undefined || to === undefined ? undefined : { from, to }
		})

	return {
		list,
		spanOf,
		treeNow,
		/** The files of a checkpoint, by their tree. */
		treeOf: (at: Tree, session: string, number: number) => treeAt(at, turnRef(session, number)),

		/** The agent came to rest: its files as they are. Answers whether they are kept. */
		rests: (at: Tree, session: string) =>
			Effect.gen(function* () {
				// what a filter takes out of a file would not come back
				if (yield* isFiltered(run, at.path)) {
					return false
				}
				const tree = yield* treeNow(at)
				return tree !== undefined && (yield* keep(at, restRef(session), tree, "turn"))
			}),

		/**
		 * A turn begins. Seen at once, the files as they are now are kept, with what its person changed
		 * since the last one. Seen late, the files as the last turn left them are; and when there are
		 * none, this turn was seen before and has its checkpoint.
		 */
		begins: (at: Tree, session: string, seen: "at_once" | "late") =>
			Effect.gen(function* () {
				// the files first: the agent is at work already
				const tree = yield* seen === "late" ? treeAt(at, restRef(session)) : treeNow(at)
				if (tree === undefined || (yield* isFiltered(run, at.path))) {
					return false
				}
				const kept = yield* keepNext(at, session, tree, "turn")
				yield* run(at.top, ["update-ref", "-d", restRef(session)])
				return kept
			}),

		/**
		 * Puts a worktree's files back to a checkpoint. `shown` is the tree its person was shown the
		 * changes of: if the files have changed since, nothing is done. The files as they are go into a
		 * checkpoint of their own first. The branch, its commits and what is staged stay.
		 */
		putBack: (at: Tree, session: string, number: number, shown: string): Effect.Effect<PutBack> =>
			here(
				withIndex((env) =>
					Effect.gen(function* () {
						const target = yield* treeAt(at, turnRef(session, number))
						if (target === undefined) {
							return "gone"
						}
						const now = yield* treeIn(at.path, env)
						if (now === undefined || (yield* isFiltered(run, at.path))) {
							return "failed"
						}
						if (now !== shown) {
							return "changed"
						}
						const coming = yield* run(at.path, [
							"diff-tree",
							"-r",
							"-z",
							"--no-renames",
							"--name-only",
							"--diff-filter=A",
							now,
							target,
						])
						if (coming.code !== 0) {
							return "failed"
						}
						// git would write over a file it ignores: one is there that no checkpoint holds
						for (const path of coming.out.split("\0")) {
							if (path !== "" && (yield* isThere(join(at.path, path)))) {
								return "in_the_way"
							}
						}
						if (!(yield* keepNext(at, session, now, "put_back"))) {
							return "failed"
						}
						const put = yield* run(at.path, ["read-tree", "-m", "-u", now, target], env)
						if (put.code !== 0) {
							return "failed"
						}
						yield* keep(at, restRef(session), target, "turn")
						return "done"
					}),
				),
			),

		/** Lets all of a session's checkpoints go: its worktree does. */
		drop: ({ top }: Pick<Tree, "top">, session: string) =>
			Effect.gen(function* () {
				const { out } = yield* run(top, ["for-each-ref", "--format=%(refname)", refsOf(session)])
				for (const ref of out.split("\n")) {
					if (ref !== "") {
						yield* run(top, ["update-ref", "-d", ref])
					}
				}
			}),
	}
})
export type Checkpoints = Effect.Success<ReturnType<typeof makeCheckpoints>>
