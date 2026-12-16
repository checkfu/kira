import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
// The one place in the connector that imports node:fs (KIR-579 moved the rest onto Effect's
// FileSystem). Effect's FileSystem.copyFile passes node no flags, so it can neither clone nor refuse
// an existing target; a worktree that takes a big data folder from its repository would then cost
// its size in disk and time again for every session, where a clone of it costs neither.
import { constants } from "node:fs"
import { copyFile } from "node:fs/promises"

export class CloneError extends Data.TaggedError("CloneError")<{ readonly path: string }> {}

/**
 * Copies one file, as a clone where the file system can make one (copy-on-write) and as a plain
 * copy where it can't: `COPYFILE_FICLONE` without `_FORCE` falls back by itself. It fails where the
 * target is already there, so nothing is written over what a worktree has: the kernel's own guard,
 * beside the caller's look at the target first.
 */
export const cloneFile = (from: string, to: string): Effect.Effect<void, CloneError> =>
	Effect.tryPromise({
		try: () => copyFile(from, to, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE),
		catch: () => new CloneError({ path: to }),
	})
