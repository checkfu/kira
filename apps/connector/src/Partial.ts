import { folderRefused } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { Git, GitAnswer } from "./Places.ts"

// A worktree with only some of its repository's folders in it (git's sparse checkout, cone mode):
// those folders whole, and the files that lie directly in the ones above them. A file left out is
// still in the index, marked so, and in every commit. One outside the folders can still be written,
// and is work like any other: what reads or writes a whole worktree here never takes a file that was
// left out for a deleted one, nor passes over one that was written there.
//
// git keeps these settings in the worktree's own config, and turns on `extensions.worktreeConfig` in
// the repository's so that they are read from there. Nothing else of its person's folder changes.

const line = (answer: GitAnswer) => answer.out.trim()
/** The most paths given to git at once. */
const PATHS_MOST = 500
/** For a command that is to reach every file, those outside the chosen folders too. */
const EVERY_FILE = ["-c", "core.sparseCheckout=false"]

const isPartial = (run: Git, path: string) =>
	Effect.map(run(path, ["config", "--bool", "core.sparseCheckout"]), (set) => line(set) === "true")

/**
 * The folders a worktree has: null for all of them, and nothing where only a part is checked out in a
 * way that can't be asked for again (patterns of its person's own).
 */
export const foldersIn = (
	run: Git,
	path: string,
): Effect.Effect<ReadonlyArray<string> | null | undefined> =>
	Effect.gen(function* () {
		if (!(yield* isPartial(run, path))) {
			return null
		}
		const cone = yield* run(path, ["config", "--bool", "core.sparseCheckoutCone"])
		const listed = yield* run(path, ["-c", "core.quotePath=false", "sparse-checkout", "list"])
		const folders = listed.out.split("\n").filter((each) => each !== "")
		return line(cone) === "true" &&
			listed.code === 0 &&
			folders.every((folder) => folderRefused(folder) === null)
			? folders
			: undefined
	})

/** Fills a worktree made with nothing in it with these folders of its commit. Answers whether it is. */
export const fill = (run: Git, path: string, folders: ReadonlyArray<string>) =>
	Effect.gen(function* () {
		const set = yield* run(path, ["sparse-checkout", "set", "--cone", ...folders])
		return set.code === 0 && (yield* run(path, ["checkout", "-q", "-f"])).code === 0
	})

/** Fills one with everything, after `fill` could not. */
export const fillWhole = (run: Git, path: string) =>
	Effect.gen(function* () {
		yield* run(path, ["sparse-checkout", "disable"])
		return !(yield* isPartial(run, path)) && (yield* run(path, ["checkout", "-q", "-f"])).code === 0
	})

/**
 * Takes every file of a worktree that git does not ignore, as it is on disk, into an index of the
 * caller's. Fails where a file's line endings would not come back as they are.
 */
export const takeAll = (run: Git, path: string, env: Record<string, string>) =>
	Effect.gen(function* () {
		const safely = ["-c", "core.safecrlf=true"]
		if (!(yield* isPartial(run, path))) {
			return (yield* run(path, [...safely, "add", "-A", "."], env)).code === 0
		}
		// what is there, wherever it is; then what is gone, which git asks only of the chosen folders
		const written = yield* run(
			path,
			[...EVERY_FILE, ...safely, "add", "--ignore-removal", "."],
			env,
		)
		const removed = yield* run(path, [...safely, "add", "-u", "."], env)
		// one there that this index still has marked as left out: `add` passes over it
		const marked = yield* run(path, ["diff-files", "-z", "--name-only", "--diff-filter=d"], env)
		// one written outside the folders and then deleted: only the worktree's own index knows of it
		const deleted = yield* run(path, ["diff-files", "-z", "--name-only", "--diff-filter=D"])
		return (
			[written, removed, marked, deleted].every(({ code }) => code === 0) &&
			(yield* updated(run, path, [...safely, "update-index"], marked.out, env)) &&
			(yield* updated(run, path, ["update-index", "--force-remove"], deleted.out, env))
		)
	})

/** Has git take these paths, some at a time. Answers whether it took them all. */
const updated = (
	run: Git,
	path: string,
	args: ReadonlyArray<string>,
	listed: string,
	env?: Record<string, string>,
) =>
	Effect.gen(function* () {
		const paths = listed.split("\0").filter((each) => each !== "")
		for (let at = 0; at < paths.length; at += PATHS_MOST) {
			const some = paths.slice(at, at + PATHS_MOST)
			if ((yield* run(path, [...args, "--", ...some], env)).code !== 0) {
				return false
			}
		}
		return true
	})

/**
 * Makes a worktree's files go from one tree to another, writing over nothing that is not as the first
 * has it. A file that differs is written wherever it is; one left out that does not stays left out.
 */
export const goTo = (
	run: Git,
	path: string,
	from: string,
	to: string,
	env?: Readonly<Record<string, string>>,
) =>
	Effect.map(
		run(path, [...EVERY_FILE, "read-tree", "-m", "-u", from, to], env),
		({ code }) => code === 0,
	)

/** Restores the saved index after the working files are back. */
export const stage = (
	run: Git,
	path: string,
	{
		contents,
		staged,
		current,
	}: { readonly contents: string; readonly staged: string; readonly current: string },
) =>
	Effect.gen(function* () {
		if (!(yield* isPartial(run, path))) {
			return current === staged || (yield* run(path, ["read-tree", staged])).code === 0
		}
		const recover = (filter: "d" | "D", args: ReadonlyArray<string>) =>
			Effect.gen(function* () {
				const paths = yield* run(path, [
					"diff-tree",
					"-r",
					"--no-renames",
					"-z",
					"--name-only",
					`--diff-filter=${filter}`,
					staged,
					contents,
				])
				return paths.code === 0 && (yield* updated(run, path, args, paths.out))
			})
		if (current !== staged) {
			// A file reverted to HEAD outside the folders wasn't written by the tree transition.
			// Refresh its index entry so an interrupted checkout can be repeated without force.
			if (!(yield* recover("d", ["checkout-index", "-u", "--ignore-skip-worktree-bits"]))) {
				return false
			}
			if ((yield* run(path, ["reset", "-q", staged, "--", "."])).code !== 0) {
				return false
			}
		}
		// Reset marks a missing file outside the folders as skipped, even for an unstaged deletion.
		return yield* recover("D", ["update-index", "--no-skip-worktree"])
	})
