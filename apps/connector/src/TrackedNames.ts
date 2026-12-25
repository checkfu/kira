import { trackedName, TRACKED_MOST } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import { paths } from "./Paths.ts"
import type { Git } from "./Places.ts"

const { join } = paths

/**
 * The files git tracks in a repository's folder whose path holds some letters: names only, and only
 * of files that are there. None once it takes too long, as somebody is typing.
 */
export const namesIn = (
	run: Git,
	files: FileSystem.FileSystem,
	folder: string,
	query: string,
): Effect.Effect<ReadonlyArray<string>> =>
	Effect.gen(function* () {
		// not its repository's top: a worktree that is gone, whose place is in another repository
		const prefix = yield* run(folder, ["rev-parse", "--show-prefix"])
		if (prefix.code !== 0 || prefix.out.trim() !== "") {
			return []
		}
		// Restrict git's output before it reaches the connector. A user's wildcard is a literal.
		const pattern = query.replaceAll(/[?*[]/gu, String.raw`\$&`)
		const listed = yield* run(folder, [
			"ls-files",
			"--cached",
			"-t",
			"-z",
			"--",
			`:(icase)*${pattern}*`,
		])
		if (listed.code !== 0) {
			return []
		}
		const names = new Set<string>()
		let bytes = 0
		let stats = 128
		outer: for (const marked of listed.out
			.slice(0, 256 * 1024)
			.split("\0")
			.slice(0, -1)) {
			// a letter and a space before each: S for one that is not checked out
			const path = marked.slice(2)
			if (marked.startsWith("S") || !trackedName(path, query) || names.has(path)) {
				continue
			}
			const parts = path.split("/")
			let at = folder
			for (const [index, part] of parts.entries()) {
				if (stats-- === 0) {
					break outer
				}
				at = join(at, part)
				const entry = yield* Effect.option(files.lstat(at))
				if (
					Option.isNone(entry) ||
					entry.value.type !== (index === parts.length - 1 ? "File" : "Directory")
				) {
					continue outer
				}
			}
			bytes += new TextEncoder().encode(path).length
			if (bytes > 8192) {
				break
			}
			names.add(path)
			if (names.size === TRACKED_MOST) {
				break
			}
		}
		return [...names]
	}).pipe(Effect.timeoutOrElse({ duration: "2 seconds", orElse: () => Effect.succeed([]) }))
