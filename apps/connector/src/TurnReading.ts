import { holdsSecret, PATCH_MOST, SECRET_HIDDEN, WORK_FILES_MOST } from "@kira/wire/MachineApi"
import type { FilePatch, NoTurn, SessionWork, TurnTold, TurnWant } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { Checkpoints } from "./Checkpoints.ts"
import { filesOf, SAID_TOO_MUCH } from "./Differing.ts"
import type { Git } from "./Places.ts"

// Answers what its owner asks about a session's turns, from the checkpoints kept of its worktree
// (Checkpoints.ts): names and line counts of what changed, and one file's two texts when asked.

/** A worktree and its repository. */
interface Tree {
	readonly top: string
	readonly path: string
}
/** Two states of the files, each by its tree. */
interface Span {
	readonly from: string
	readonly to: string
}

const not = (why: NoTurn): TurnTold => ({ _tag: "Not", why })

export const makeTurnReading = (run: Git, checkpoints: Checkpoints) => {
	/** Every file that differs between two trees. */
	const differing = (path: string, { from, to }: Span) =>
		Effect.gen(function* () {
			const numstat = yield* run(path, ["diff", "--numstat", "-z", "-M", from, to])
			const names = yield* run(path, ["diff", "--name-status", "-z", "-M", from, to])
			return numstat.code === 0 && names.code === 0 ? filesOf(numstat.out, names.out) : undefined
		})
	const workOf = (path: string, span: Span) =>
		Effect.map(
			differing(path, span),
			(files): SessionWork | undefined =>
				files && {
					files: files.slice(0, WORK_FILES_MOST),
					more: Math.max(0, files.length - WORK_FILES_MOST),
				},
		)

	/** What a tree holds at a path, in full. */
	const textAt = (dir: string, tree: string, path: string) =>
		Effect.map(run(dir, ["show", `${tree}:${path}`]), ({ code, out }) =>
			code === SAID_TOO_MUCH
				? ({ _tag: "TooLarge" } as const)
				: code !== 0
					? ({ _tag: "Failed", why: "git could not read that file." } as const)
					: out.includes("\0")
						? ({ _tag: "Binary" } as const)
						: ({ _tag: "Text", text: out } as const),
		)
	const EMPTY = Effect.succeed({ _tag: "Text", text: "" } as const)

	/** One file of a turn. Only one that differs is read, and none whose name says it holds a secret. */
	const fileOf = (dir: string, span: Span, path: string): Effect.Effect<FilePatch> =>
		Effect.gen(function* () {
			const file = (yield* differing(dir, span))?.find((each) => each.path === path)
			if (file === undefined) {
				return { _tag: "Failed", why: "That turn did not change that file." }
			}
			const was = file.from ?? path
			if (holdsSecret(path) || holdsSecret(was)) {
				return { _tag: "Hidden", why: SECRET_HIDDEN }
			}
			const before = yield* file.kind === "added" ? EMPTY : textAt(dir, span.from, was)
			const after = yield* file.kind === "removed" ? EMPTY : textAt(dir, span.to, path)
			if (before._tag !== "Text") {
				return before
			}
			if (after._tag !== "Text") {
				return after
			}
			return before.text.length + after.text.length > PATCH_MOST
				? { _tag: "TooLarge" }
				: { _tag: "Shown", before: before.text, after: after.text }
		})

	/** What putting the files back to a checkpoint would change. */
	const look = (at: Tree, session: string, turn: number) =>
		Effect.gen(function* () {
			const to = yield* checkpoints.treeOf(at, session, turn)
			if (to === undefined) {
				return not("gone")
			}
			const now = yield* checkpoints.treeNow(at)
			const work = now === undefined ? undefined : yield* workOf(at.path, { from: now, to })
			return now === undefined || work === undefined
				? not("failed")
				: ({ _tag: "Look", work, now } as const)
		})

	/** `until`: which checkpoint one is read against, as `spanOf` takes it. */
	return (
		at: Tree,
		session: string,
		want: TurnWant,
		until?: number | null,
	): Effect.Effect<TurnTold> =>
		Effect.gen(function* () {
			switch (want._tag) {
				case "List": {
					return { _tag: "List", turns: yield* checkpoints.list(at, session), forks: true }
				}
				case "Read":
				case "File": {
					const span = yield* checkpoints.spanOf(at, session, want.turn, until)
					if (span === undefined) {
						return not("gone")
					}
					if (want._tag === "File") {
						return { _tag: "File", patch: yield* fileOf(at.path, span, want.path) }
					}
					const work = yield* workOf(at.path, span)
					return work === undefined ? not("failed") : { _tag: "Read", work }
				}
				case "Look": {
					return yield* look(at, session, want.turn)
				}
				case "PutBack": {
					const seen = yield* look(at, session, want.turn)
					if (seen._tag !== "Look") {
						return seen
					}
					const put = yield* checkpoints.putBack(at, session, want.turn, want.now)
					return put._tag === "Done"
						? { _tag: "PutBack", work: seen.work, kept: put.kept, now: put.now }
						: not(put.why)
				}
			}
		})
}
