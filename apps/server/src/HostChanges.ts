import type { FilePatch } from "@kira/board/MachineWords"
import { holdsSecret } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Checkfu } from "./Checkfu.ts"
import { fileChange, runGoing } from "./HostWork.ts"
import type { HostFile, HostRun, HostRunDiff } from "./HostWork.ts"

// What a session on the agents' host changed, read from the host now and kept nowhere: for its
// changes page (CodeRoutes.ts), and for a review of it (CodeReviewing.ts).

/** What reading a session's changes asks of the host. */
export type ChangesHost = Pick<Checkfu, "hasRoute" | "runs" | "runDiff" | "workspaceFile">

/** What one run of a session changed, with which run it was. */
export type RunChange = HostRunDiff & { readonly run: string }

/** What each run of a session changed, oldest first: a run still going has saved nothing yet. */
export const diffsOf = (
	checkfu: Pick<ChangesHost, "runDiff">,
	run: string,
	runs: ReadonlyArray<HostRun>,
) =>
	Effect.forEach(
		runs.filter((each) => !runGoing(each)),
		(each) =>
			Effect.map(checkfu.runDiff(run, each.id), (diff): RunChange => ({ ...diff, run: each.id })),
		{ concurrency: 4 },
	)

/** A file of a session's workspace as the host read it now: its text (null when gone), or too large to read. */
type FileNow =
	| { readonly _tag: "Read"; readonly file: HostFile | null }
	| { readonly _tag: "Large" }

/**
 * One file's change over the runs up to `until` (every run, with none), oldest first in `diffs`: its
 * text before the session, and as the last of those runs left it.
 */
export const changeIn = (
	checkfu: Pick<ChangesHost, "workspaceFile">,
	run: string,
	path: string,
	diffs: ReadonlyArray<RunChange>,
	until: string | null = null,
) =>
	Effect.gen(function* () {
		// a secret by its name is never read, and a removed file has no text now
		const now: FileNow = holdsSecret(path)
			? { _tag: "Read", file: null }
			: yield* checkfu.workspaceFile(run, path).pipe(
					Effect.map((file): FileNow => ({ _tag: "Read", file: Option.getOrNull(file) })),
					// past the size the host reads a file at: too large to show
					Effect.catchIf(
						(error) => error.status === 400,
						(): Effect.Effect<FileNow> => Effect.succeed({ _tag: "Large" }),
					),
				)
		if (now._tag === "Large") {
			return { _tag: "TooLarge" } satisfies FilePatch
		}
		const last = until === null ? -1 : diffs.findIndex((diff) => diff.run === until)
		if (last === -1) {
			return fileChange(path, now.file, diffs.toReversed())
		}
		// what the runs after it did is undone first: the text as that run left it
		const later = fileChange(path, now.file, diffs.slice(last + 1).toReversed())
		return later._tag === "Shown"
			? fileChange(
					path,
					{ encoding: "utf8", content: later.before },
					diffs.slice(0, last + 1).toReversed(),
				)
			: later
	})
