import { holdsSecret, PATCH_MOST } from "@kira/wire/MachineApi"
import type { SessionWork } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type { PlatformError } from "effect/PlatformError"
import { join } from "node:path"

// What is read of a worktree's files for its session's person: never through a link, and no more
// than is shown.

type WorkFile = SessionWork["files"][number]

/** The largest new file whose lines are counted. */
const COUNTED_MOST = 1024 * 1024

/** What one side of a file holds, as far as it is read: its text, or why its text is not read. */
export type Held =
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Binary" }
	| { readonly _tag: "TooLarge" }
export const NOTHING: Held = { _tag: "Text", text: "" }

export const makeReading = Effect.map(FileSystem.FileSystem, (files) => ({
	/** Whether anything is there, at the end of a link too. */
	isThere: (path: string) => Effect.isSuccess(files.stat(path)),

	/** How many lines a new file holds; null for one that is binary, too large, or cannot be read. */
	linesIn: (path: string) =>
		Effect.gen(function* () {
			if ((yield* files.stat(path)).size > COUNTED_MOST) {
				return null
			}
			const bytes = yield* files.readFile(path)
			if (bytes.includes(0)) {
				return null
			}
			let lines = 0
			for (const byte of bytes) {
				if (byte === 10) {
					lines += 1
				}
			}
			return bytes.length > 0 && bytes.at(-1) !== 10 ? lines + 1 : lines
		}).pipe(Effect.orElseSucceed(() => null)),

	/** What a file in the worktree holds now; nothing for one that is not there. */
	textNow: (path: string) =>
		Effect.gen(function* (): Effect.fn.Return<Held, PlatformError> {
			const found = yield* files.lstat(path)
			// a link is never followed out of the worktree, and a folder holds no text
			if (found.type !== "File") {
				return NOTHING
			}
			if (found.size > PATCH_MOST * 4) {
				return { _tag: "TooLarge" }
			}
			const bytes = yield* files.readFile(path)
			return bytes.includes(0)
				? { _tag: "Binary" }
				: { _tag: "Text", text: new TextDecoder().decode(bytes) }
		}).pipe(Effect.orElseSucceed(() => NOTHING)),

	/**
	 * A file with which version of it this is, so its person sees what changed since they looked: its
	 * size and when it was last written, never anything of what it holds. None for a file whose name
	 * says it holds a secret, or one that cannot be looked at.
	 */
	marked: (dir: string, file: WorkFile): Effect.Effect<WorkFile> =>
		holdsSecret(file.path)
			? Effect.succeed(file)
			: file.kind === "removed"
				? Effect.succeed({ ...file, mark: "removed" })
				: files.lstat(join(dir, file.path)).pipe(
						Effect.map(({ size, mtime }) => ({
							...file,
							mark: `${size}.${Option.match(mtime, { onNone: () => 0, onSome: (at) => at.getTime() })}`,
						})),
						Effect.orElseSucceed(() => file),
					),
}))
