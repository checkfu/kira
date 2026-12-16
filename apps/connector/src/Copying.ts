import { copiesIn, copyRefused } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import { cloneFile } from "./CloneFile.ts"
import { paths } from "./Paths.ts"
import type { Git } from "./Places.ts"

const { basename, dirname, join, sep } = paths

// What git ignores is not in a new worktree: no .env, so an agent there can run nothing. The files
// it needs are copied in from its person's own folder, before its agent starts. Only ones git
// ignores in both: anything else is in the branch already, or is its person's own unfinished work.
// Nothing is read or written through a link, so nothing comes from outside the folder. What they
// hold is never read here, logged or sent.

/** The file in a repository's folder that names what is copied, as .gitignore names what is ignored. */
export const INCLUDE_FILE = ".worktreeinclude"
/** The most files copied: past this, what it names is more than a worktree should start with. */
const COPIED_MOST = 20_000

/** Without any names: the ones named for an environment, not in a folder ignored whole. */
const byDefault = (path: string) => basename(path).startsWith(".env")

const attempt = <A, E>(work: Effect.Effect<A, E>) => Effect.option(work)

const listed = (out: string): ReadonlyArray<string> => out.split("\0").filter((path) => path !== "")

/** Copies one file, if it is a file, to the same place in the worktree, if that place is in it. */
const copyOne = (files: FileSystem.FileSystem, from: string, to: string, path: string) =>
	attempt(
		Effect.gen(function* () {
			const source = join(from, path)
			const found = yield* files.lstat(source)
			if (found.type !== "File" || (yield* files.realPath(source)) !== source) {
				return undefined
			}
			const target = join(to, path)
			// a folder here may be a link in the branch: nothing is made or written past one
			let there = to
			for (const part of dirname(path).split("/")) {
				there = join(there, part)
				yield* Effect.ignore(files.makeDirectory(there))
				const real = yield* files.realPath(there)
				if (real !== to && !real.startsWith(`${to}${sep}`)) {
					return undefined
				}
			}
			// what is there already is the branch's own, a link too: nothing is written over or through it
			if (Option.isSome(yield* Effect.option(files.lstat(target)))) {
				return undefined
			}
			// cloned where the file system can, and never over what is there; not read here, so a big file
			// is not held in memory, and its mode is kept
			yield* cloneFile(source, target)
			return path
		}),
	).pipe(Effect.map(Option.getOrUndefined))

/**
 * Copies the ignored files a session needs from a repository's folder into its new worktree, and
 * answers which. `names` are the ones its project has, agreed to by this machine's owner; a
 * `.worktreeinclude` of the folder's own goes before them. A name that could lead out of the folder
 * is not used, though Kira takes none. Nothing that goes wrong keeps the session from starting.
 */
export const copyIgnored = (
	run: Git,
	files: FileSystem.FileSystem,
	folder: string,
	worktree: string,
	names: string | null = null,
): Effect.Effect<ReadonlyArray<string>> =>
	Effect.gen(function* () {
		const top = Option.getOrElse(yield* attempt(files.realPath(folder)), () => folder)
		const to = Option.getOrUndefined(yield* attempt(files.realPath(worktree)))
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
			return []
		}
		const alone = new Set(listed(ignored.out))
		const include = join(top, INCLUDE_FILE)
		const own = yield* attempt(Effect.map(files.lstat(include), (info) => info.type === "File"))
		const patterns = Option.getOrElse(own, () => false)
			? [`--exclude-from=${include}`]
			: names === null
				? null
				: copiesIn(names).flatMap((name) =>
						copyRefused(name) === null ? [`--exclude=${name}`] : [],
					)
		let wanted: ReadonlyArray<string>
		if (patterns === null) {
			wanted = [...alone].filter((path) => !path.endsWith("/") && byDefault(path))
		} else if (patterns.length === 0) {
			wanted = []
		} else {
			const named = yield* run(top, ["ls-files", "-z", "--others", "--ignored", ...patterns])
			const inIgnored = (path: string) => {
				const parts = path.split("/")
				return parts.some((_, at) => alone.has(`${parts.slice(0, at).join("/")}/`))
			}
			wanted =
				named.code === 0
					? listed(named.out).filter((path) => alone.has(path) || inIgnored(path))
					: []
		}
		if (wanted.length > COPIED_MOST) {
			return []
		}
		const copied = new Set(
			(yield* Effect.forEach(wanted, (path) => copyOne(files, top, to, path), {
				concurrency: 16,
			})).flatMap((path) => (path === undefined ? [] : [path])),
		)
		// one the worktree does not ignore would end up in a commit
		const shown = yield* run(to, ["ls-files", "-z", "--others", "--exclude-standard"])
		const loose =
			shown.code === 0 ? listed(shown.out).filter((path) => copied.has(path)) : [...copied]
		yield* Effect.forEach(loose, (path) => attempt(files.remove(join(to, path), { force: true })), {
			concurrency: 16,
			discard: true,
		})
		const left = new Set(loose)
		return [...copied].filter((path) => !left.has(path))
	})
