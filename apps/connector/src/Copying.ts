import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { constants } from "node:fs"
import { copyFile, lstat, mkdir, realpath, rm } from "node:fs/promises"
import { basename, dirname, join, sep } from "node:path"
import type { Git } from "./Places.ts"

// What git ignores is not in a new worktree: no .env, so an agent there can run nothing. The files
// it needs are copied in from its person's own folder, as the worktree is made. Only ones git
// ignores in both: anything else is in the branch already, or is its person's own unfinished work.
// Nothing is read or written through a link, so nothing comes from outside the folder. What they
// hold is never read here, logged or sent.

/** The file in a repository's folder that names what is copied, as .gitignore names what is ignored. */
export const INCLUDE_FILE = ".worktreeinclude"
/** The most files copied: past this, what it names is more than a worktree should start with. */
const COPIED_MOST = 20_000

/** Without a file of their own: the ones named for an environment, not in a folder ignored whole. */
const byDefault = (path: string) => basename(path).startsWith(".env")

const attempt = <A>(work: () => Promise<A>) =>
	Effect.option(Effect.tryPromise({ try: work, catch: () => "failed" as const }))

const listed = (out: string): ReadonlyArray<string> => out.split("\0").filter((path) => path !== "")

/** Copies one file, if it is a file, to the same place in the worktree, if that place is in it. */
const copyOne = (from: string, to: string, path: string) =>
	attempt(async () => {
		const source = join(from, path)
		if (!(await lstat(source)).isFile()) {
			return undefined
		}
		const target = join(to, path)
		// a folder here may be a link in the branch: nothing is made or written past one
		let there = to
		for (const part of dirname(path).split("/")) {
			there = join(there, part)
			await mkdir(there).catch(() => undefined)
			const real = await realpath(there)
			if (real !== to && !real.startsWith(`${to}${sep}`)) {
				return undefined
			}
		}
		// what is there already is the branch's own
		await copyFile(source, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
		return path
	}).pipe(Effect.map(Option.getOrUndefined))

/**
 * Copies the ignored files a session needs from a repository's folder into its new worktree, and
 * answers how many. Nothing that goes wrong keeps the session from starting.
 */
export const copyIgnored = (run: Git, top: string, worktree: string): Effect.Effect<number> =>
	Effect.gen(function* () {
		const to = Option.getOrUndefined(yield* attempt(() => realpath(worktree)))
		// each ignored file, and each folder ignored whole as one name that ends in "/"
		const ignored = yield* run(top, [
			"ls-files",
			"-z",
			"--others",
			"--ignored",
			"--exclude-standard",
			"--directory",
		])
		if (to === undefined || ignored.code !== 0) {
			return 0
		}
		const alone = new Set(listed(ignored.out))
		const include = join(top, INCLUDE_FILE)
		const own = yield* attempt(async () => (await lstat(include)).isFile())
		let wanted: ReadonlyArray<string>
		if (Option.getOrElse(own, () => false)) {
			const named = yield* run(top, [
				"ls-files",
				"-z",
				"--others",
				"--ignored",
				`--exclude-from=${include}`,
			])
			const inIgnored = (path: string) => {
				const parts = path.split("/")
				return parts.some((_, at) => alone.has(`${parts.slice(0, at).join("/")}/`))
			}
			wanted =
				named.code === 0
					? listed(named.out).filter((path) => alone.has(path) || inIgnored(path))
					: []
		} else {
			wanted = [...alone].filter((path) => !path.endsWith("/") && byDefault(path))
		}
		if (wanted.length > COPIED_MOST) {
			return 0
		}
		const copied = new Set(
			yield* Effect.forEach(wanted, (path) => copyOne(top, to, path), { concurrency: 16 }),
		)
		// one the worktree does not ignore would end up in a commit
		const shown = yield* run(to, ["ls-files", "-z", "--others", "--exclude-standard"])
		const loose =
			shown.code === 0
				? listed(shown.out).filter((path) => copied.has(path))
				: [...copied].filter((path) => path !== undefined)
		yield* Effect.forEach(loose, (path) => attempt(() => rm(join(to, path), { force: true })), {
			concurrency: 16,
			discard: true,
		})
		copied.delete(undefined)
		return copied.size - loose.length
	})
