import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import { paths } from "./Paths.ts"
import { BY_KIRA, isFiltered, withIndex } from "./Archiving.ts"
import type { Git, GitAnswer } from "./Places.ts"

const { join } = paths

/**
 * A session's worktree as it was before each of its agent's turns, so a turn can be read on its own
 * and taken back.
 *
 * A checkpoint is a commit of every file git does not ignore, under a ref of kira's own in the
 * worktree's repository. The branch and the index are never written.
 *
 * Files git ignores are in no checkpoint, and putting files back leaves them alone.
 */

/** How many turns are kept; older ones go. */
const TURNS_KEPT = 30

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
interface Checkpoint {
	readonly number: number
	/** when it was made, in milliseconds */
	readonly at: number
	readonly why: Why
	/** of a turn: the place in the session's events of the message it began with */
	readonly said?: number
}

/**
 * What putting files back came to. `changed`: the files are not what its person was shown any more;
 * `in_the_way`: a file git ignores now stands where one would go. Nothing was touched but by `Done`,
 * which names the checkpoint that takes it back, and the files as they are after it.
 */
export type PutBack =
	| { readonly _tag: "Done"; readonly kept: number; readonly now: string }
	| { readonly _tag: "Not"; readonly why: "changed" | "in_the_way" | "gone" | "failed" }

const not = (why: Extract<PutBack, { _tag: "Not" }>["why"]): PutBack => ({ _tag: "Not", why })

// a checkpoint's commit says what it is of, so nothing about it is kept anywhere else
const PUT_BACK = "Before files were put back"
const turnWords = (said: number) => `Before the turn of message ${said}`
const TURN = /^Before the turn of message (\d+)$/u

const line = (answer: GitAnswer) => answer.out.trim()

const refsOf = (session: string) => `refs/kira/turns/${session}`
// as many digits each, so their names sort as their numbers do
const turnRef = (session: string, number: number) =>
	`${refsOf(session)}/${String(number).padStart(8, "0")}`

export const makeCheckpoints = (run: Git, files: FileSystem.FileSystem) => {
	/**
	 * The tree of a worktree's files as they are now, in an index that is a copy of the worktree's:
	 * git then reads again only what changed since. The copy keeps the time of the original, to the
	 * second below, since by it git knows which files it can't trust to be unchanged.
	 */
	const treeIn = (path: string, env: Record<string, string>) =>
		Effect.gen(function* () {
			const gitDir = yield* run(path, ["rev-parse", "--absolute-git-dir"])
			const copied = yield* Effect.option(
				Effect.gen(function* () {
					const index = join(line(gitDir), "index")
					const copy = env["GIT_INDEX_FILE"] ?? ""
					const { mtime } = yield* files.stat(index)
					yield* files.copyFile(index, copy)
					const at = Math.floor(Option.getOrElse(mtime, () => new Date(0)).getTime() / 1000)
					yield* files.utimes(copy, at, at)
				}),
			)
			if (gitDir.code !== 0 || Option.isNone(copied)) {
				return undefined
			}
			// fails where a file's line endings would not come back as they are
			const added = yield* run(path, ["-c", "core.safecrlf=true", "add", "-A", "."], env)
			const tree = yield* run(path, ["write-tree"], env)
			return added.code === 0 && tree.code === 0 ? line(tree) : undefined
		})
	const treeNow = ({ path }: Tree) => withIndex(files, (env) => treeIn(path, env))
	/**
	 * Whether something no checkpoint holds, as git ignores it, stands where a file of `target` would
	 * go: git writes over it without a word. It may be the file itself, a file where the folder it is
	 * in goes, or what is in a folder that it takes the place of. `env` has the index of `now`.
	 */
	const standsInTheWay = (
		{ path: root }: Tree,
		now: string,
		target: string,
		env: Readonly<Record<string, string>>,
	) =>
		Effect.gen(function* () {
			const differing = yield* run(root, [
				"diff-tree",
				"-r",
				"-z",
				"--no-renames",
				"--name-status",
				"--diff-filter=AD",
				now,
				target,
			])
			if (differing.code !== 0) {
				return undefined
			}
			const said = differing.out.split("\0")
			const named = (how: string) =>
				said.flatMap((path, at) => (at % 2 === 1 && said[at - 1] === how ? [path] : []))
			const going = new Set(named("D"))
			const coming = named("A")
			const kindAt = (path: string) =>
				files.lstat(join(root, path)).pipe(
					Effect.map(({ type }) => type),
					Effect.orElseSucceed(() => undefined),
				)
			const folders = new Set(
				coming.flatMap((path) => {
					const steps = path.split("/")
					return steps.slice(1).map((_, at) => steps.slice(0, at + 1).join("/"))
				}),
			)
			for (const folder of folders) {
				const kind = yield* kindAt(folder)
				if (kind !== undefined && kind !== "Directory" && !going.has(folder)) {
					return true
				}
			}
			for (const path of coming) {
				const kind = yield* kindAt(path)
				if (kind === undefined) {
					continue
				}
				const others =
					kind === "Directory"
						? yield* run(root, ["ls-files", "--others", "-z", "--", `:(literal)${path}`], env)
						: undefined
				if (others === undefined || others.code !== 0 || others.out !== "") {
					return true
				}
			}
			return false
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
					const said = TURN.exec(words)?.[1]
					return number === undefined
						? []
						: [
								{
									number: Number(number),
									at: Number(at) * 1000,
									why: words === PUT_BACK ? "put_back" : "turn",
									...(said === undefined ? {} : { said: Number(said) }),
								},
							]
				}),
		)

	/** Keeps a tree as the next checkpoint, and lets the oldest go. Answers its number, where it is kept. */
	const keepNext = (at: Tree, session: string, tree: string, words: string) =>
		Effect.gen(function* () {
			const before = yield* list(at, session)
			const number = (before[0]?.number ?? 0) + 1
			const commit = yield* run(at.path, ["commit-tree", tree, "-p", "HEAD", "-m", words], BY_KIRA)
			if (
				commit.code !== 0 ||
				(yield* run(at.path, ["update-ref", turnRef(session, number), line(commit)])).code !== 0
			) {
				return undefined
			}
			for (const old of before.slice(TURNS_KEPT - 1)) {
				yield* run(at.top, ["update-ref", "-d", turnRef(session, old.number)])
			}
			return number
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

		/**
		 * The files as they were before the turn of the message at `said`, and the commit its branch was
		 * at; with none, as both are now.
		 */
		stoodAt: (at: Tree, session: string, said: number | null) =>
			Effect.gen(function* () {
				const kept =
					said === null
						? undefined
						: (yield* list(at, session)).find((each) => each.said === said)?.number
				if (said !== null && kept === undefined) {
					return undefined
				}
				const tree = yield* kept === undefined ? treeNow(at) : treeAt(at, turnRef(session, kept))
				const head = yield* run(at.path, [
					"rev-parse",
					"--verify",
					"-q",
					kept === undefined ? "HEAD^{commit}" : `${turnRef(session, kept)}^`,
				])
				return tree === undefined || head.code !== 0 ? undefined : { tree, head: line(head) }
			}),

		/**
		 * A turn begins, with the message at `said`: the files as they are now are kept, with what its
		 * person changed since the last one. Answers what its agent may have to be told: whether files were
		 * put back since the last turn, and are not again as that turn left them, and the commit that turn
		 * began at.
		 */
		begins: (at: Tree, session: string, said: number) =>
			Effect.gen(function* () {
				const tree = yield* treeNow(at)
				// what a filter takes out of a file would not come back
				if (tree === undefined || (yield* isFiltered(run, at.path))) {
					return { putBack: false, since: null }
				}
				const before = yield* list(at, session)
				const turn = before.findIndex(({ why }) => why === "turn")
				const left = before.slice(0, turn === -1 ? before.length : turn).at(-1)
				const putBack =
					left !== undefined && (yield* treeAt(at, turnRef(session, left.number))) !== tree
				const last = before[turn]
				const since =
					last === undefined
						? undefined
						: yield* run(at.path, ["rev-parse", `${turnRef(session, last.number)}^`])
				yield* keepNext(at, session, tree, turnWords(said))
				return { putBack, since: since?.code === 0 ? line(since) : null }
			}),

		/**
		 * Puts a worktree's files back to a checkpoint. `shown` is the tree its person was shown the
		 * changes of: if the files have changed since, nothing is done. The files as they are go into a
		 * checkpoint of their own first. The branch, its commits and what is staged stay.
		 */
		putBack: (at: Tree, session: string, number: number, shown: string): Effect.Effect<PutBack> =>
			withIndex(files, (env) =>
				Effect.gen(function* () {
					const target = yield* treeAt(at, turnRef(session, number))
					if (target === undefined) {
						return not("gone")
					}
					const now = yield* treeIn(at.path, env)
					if (now === undefined || (yield* isFiltered(run, at.path))) {
						return not("failed")
					}
					if (now !== shown) {
						return not("changed")
					}
					const inTheWay = yield* standsInTheWay(at, now, target, env)
					if (inTheWay !== false) {
						return not(inTheWay === undefined ? "failed" : "in_the_way")
					}
					const kept = yield* keepNext(at, session, now, PUT_BACK)
					if (kept === undefined) {
						return not("failed")
					}
					const put = yield* run(at.path, ["read-tree", "-m", "-u", now, target], env)
					if (put.code !== 0) {
						return not("failed")
					}
					// read again: another .gitignore came back with them, it may leave out other files
					return { _tag: "Done", kept, now: (yield* treeNow(at)) ?? target }
				}),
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
}
export type Checkpoints = ReturnType<typeof makeCheckpoints>
