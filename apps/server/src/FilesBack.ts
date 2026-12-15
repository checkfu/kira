import type { FilesBackLine, FilesBackOffer } from "@kira/board/FilesBack"
import type { SessionWork, WorkFile } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { diffsOf } from "./HostChanges.ts"
import { RESTORE } from "./HostCan.ts"
import { runGoing, workOf } from "./HostWork.ts"
import type { HostRun } from "./HostWork.ts"

// What putting a hosted session's files back to before a turn would do (CODE-25), read from the
// host's own saves: the page asks before it offers it, and the same reading is what is then done.

export const STOP_IT_FIRST = "A turn is still going. Stop it first, then put the files back."
export const CANT_PUT_BACK = "The agent service can't put files back yet: it needs a newer release."
export const NOTHING_BEFORE =
	"Nothing was saved before this turn, so there is nothing to go back to."
export const NOTHING_CHANGED = "The files are already as they were before this turn."
export const NO_SUCH_TURN = "The agent service no longer has this turn."
export const CANT_UNDO = "This can't be undone any more: the session has gone on from these files."

/** What can be done, or the words for why not. */
export type PutBack =
	| {
			readonly _tag: "Can"
			/** the save to go back to, and the one the files stand at now */
			readonly to: string
			readonly was: string | null
			/** the session's newest run, and where its events stand */
			readonly run: string
			readonly after: number
			readonly work: SessionWork
	  }
	| { readonly _tag: "Cannot"; readonly why: string }

const cannot = (why: string): PutBack => ({ _tag: "Cannot", why })

/** The same change the other way: what was made goes, what was removed comes back. */
const takenBack = (work: SessionWork): SessionWork => ({
	...work,
	files: work.files.map((file): WorkFile => ({
		path: file.path,
		kind: file.kind === "added" ? "removed" : file.kind === "removed" ? "added" : file.kind,
		lines: file.lines === null ? null : { added: file.lines.removed, removed: file.lines.added },
	})),
})

/** The run a turn was: the first to reach where the turn ended in the session's events. */
const runAt = (runs: ReadonlyArray<HostRun>, turn: number) =>
	runs.findIndex((run) => (run.last_event_seq ?? 0) >= turn)

/** What putting the files back to before the turn that ended at `turn` would do now. */
export const putBackTo = (
	checkfu: Pick<Checkfu, "hasRoute" | "runs" | "runDiff">,
	session: string,
	turn: number,
) =>
	Effect.gen(function* () {
		if (!(yield* checkfu.hasRoute("POST", RESTORE))) {
			return cannot(CANT_PUT_BACK)
		}
		const runs = yield* checkfu.runs(session)
		const newest = runs.at(-1)
		if (runs.some(runGoing)) {
			return cannot(STOP_IT_FIRST)
		}
		const from = runAt(runs, turn)
		if (from === -1 || newest === undefined) {
			return cannot(NO_SUCH_TURN)
		}
		const diffs = yield* diffsOf(checkfu, session, runs.slice(from))
		const to = diffs[0]?.base_commit_id ?? null
		if (to === null) {
			return cannot(NOTHING_BEFORE)
		}
		const was = diffs.at(-1)?.commit_id ?? null
		const work = workOf(diffs)
		if (to === was || (work.files.length === 0 && work.more === 0)) {
			return cannot(NOTHING_CHANGED)
		}
		return {
			_tag: "Can",
			to,
			was,
			run: newest.id,
			after: newest.last_event_seq ?? turn,
			work: takenBack(work),
		} satisfies PutBack
	})

/** What undoing the last time would do: only while no run has begun since. */
export const undoOf = (
	checkfu: Pick<Checkfu, "runs">,
	session: string,
	last: FilesBackLine | undefined,
) =>
	Effect.map(checkfu.runs(session), (runs) => {
		const newest = runs.at(-1)
		return last === undefined ||
			last.did === "undone" ||
			last.was === null ||
			newest === undefined ||
			newest.id !== last.run
			? ({ _tag: "Cannot", why: CANT_UNDO } as const)
			: ({ _tag: "Can", to: last.was, after: newest.last_event_seq ?? last.after } as const)
	})

/** The page's own reading of it: the files, or why not. */
export const offered = (put: PutBack): FilesBackOffer =>
	put._tag === "Can" ? { _tag: "Offered", work: put.work } : put

/** A turn's first words, for the agent to know it by. */
const FIRST_WORDS = 120
const wordsOf = (asked: string) => {
	const line = asked.trim().split("\n")[0]?.trim() ?? ""
	return line.length > FIRST_WORDS ? `${line.slice(0, FIRST_WORDS - 1).trimEnd()}…` : line
}

/** What the agent is told: context for its next turn, and nothing for it to answer now. */
export const backWords = (asked: string, at: string) =>
	`At ${at} your person put the files in /workspace back to how they were before the turn that began ${JSON.stringify(wordsOf(asked))}. ` +
	"What you changed in that turn and after it is no longer in the files, though this conversation still tells of it. " +
	"Anything already pushed is still pushed. Read a file again before you rely on what it held."
export const undoneWords = (at: string) =>
	`At ${at} your person undid that: the files in /workspace are again as they were before they were put back.`
