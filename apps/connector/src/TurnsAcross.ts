import { createHash } from "node:crypto"
import { WORK_FILES_MOST } from "@kira/wire/MachineApi"
import type { NoTurn, SessionWork, TurnTold, TurnWant } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import type { Checkpoint, Moved, NotPut } from "./Checkpoints.ts"

/**
 * The turns of a session with several repositories, answered as one: each repository keeps its own
 * files before a turn (Checkpoints.ts), all under the turn's one number, and a file is named from the
 * session's folder.
 *
 * Putting files back is done in every repository or in none. Each is asked first whether anything
 * stands against it, then each keeps its files as they are, and only then does any change. If git stops
 * in one all the same, those before it are brought back, and one that can't be is named.
 */

/** One repository's turns. A state of its files is said by its tree. */
export interface RepoTurns {
	readonly name: string
	readonly list: Effect.Effect<ReadonlyArray<Checkpoint>>
	/** `until`: the number of the checkpoint a turn is read against, or null for the files as they are */
	readonly read: (want: TurnWant, until?: number | null) => Effect.Effect<TurnTold>
	readonly treeOf: (turn: number) => Effect.Effect<string | undefined>
	readonly treeNow: Effect.Effect<string | undefined>
	/** what stands against its files going from `shown` to `target` */
	readonly against: (target: string, shown: string) => Effect.Effect<NotPut | undefined>
	/** keeps files as they were when some were put back, under `as` or its next number */
	readonly keep: (tree: string, as?: number) => Effect.Effect<number | undefined>
	/** lets one of those go again */
	readonly unkeep: (number: number) => Effect.Effect<void>
	readonly move: (target: string, shown: string) => Effect.Effect<Moved>
}

const not = (
	why: NoTurn,
	left: ReadonlyArray<string> = [],
): Extract<TurnTold, { _tag: "Not" }> => ({
	_tag: "Not",
	why,
	...(left.length === 0 ? {} : { left }),
})

/** The files of every repository together, by one name. */
const nameOf = (trees: ReadonlyArray<string>) =>
	createHash("sha256").update(trees.join("\n")).digest("hex")

/** The first `most` of them, no repository's left out for another's having many. */
export const share = <A>(lists: ReadonlyArray<ReadonlyArray<A>>, most: number) => {
	const even = Math.floor(most / lists.length)
	let spare = most - lists.reduce((sum, list) => sum + Math.min(list.length, even), 0)
	return lists.map((list) => {
		const more = Math.min(Math.max(0, list.length - even), spare)
		spare -= more
		return list.slice(0, even + more)
	})
}

/** What changed in each repository as one list, each file named from the session's folder. */
export const workAcross = (
	each: ReadonlyArray<{ readonly name: string; readonly work: SessionWork }>,
): SessionWork => {
	const files = share(
		each.map(({ work }) => work.files),
		WORK_FILES_MOST,
	).flatMap((list, at) =>
		list.map((file) => ({
			...file,
			path: `${each[at]?.name}/${file.path}`,
			...(file.from === undefined ? {} : { from: `${each[at]?.name}/${file.from}` }),
		})),
	)
	const all = each.reduce((sum, { work }) => sum + work.files.length + work.more, 0)
	return { files, more: all - files.length }
}

/** The checkpoints every repository keeps, the last first: files go back to one in all of them or not at all. */
const kept = (repos: ReadonlyArray<RepoTurns>) =>
	Effect.map(
		Effect.forEach(repos, ({ list }) => list),
		([first = [], ...others]) =>
			first.filter(({ number }) =>
				others.every((list) => list.some((each) => each.number === number)),
			),
	)

/** What putting the files back would change in each, and each one's files as they are. */
const look = (repos: ReadonlyArray<RepoTurns>, turn: number) =>
	Effect.gen(function* () {
		const each: Array<{
			readonly repo: RepoTurns
			readonly name: string
			readonly work: SessionWork
			readonly from: string
		}> = []
		for (const repo of repos) {
			const told = yield* repo.read({ _tag: "Look", turn })
			if (told._tag !== "Look") {
				return told._tag === "Not" ? told : not("failed")
			}
			each.push({ repo, name: repo.name, work: told.work, from: told.now })
		}
		return {
			_tag: "Look",
			each,
			work: workAcross(each),
			now: nameOf(each.map(({ from }) => from)),
		} as const
	})

/** One repository's files, to go from one state to another. */
interface Move {
	readonly repo: RepoTurns
	readonly from: string
	readonly target: string
}

/**
 * Brings one back that git stopped in on its way: `untouched` where none of it had moved. What it had
 * come to is kept first.
 */
const mended = ({ repo, from }: Move) =>
	Effect.gen(function* () {
		const now = yield* repo.treeNow
		if (now === from) {
			return "untouched"
		}
		return now !== undefined &&
			(yield* repo.keep(now)) !== undefined &&
			(yield* repo.move(from, now))._tag === "Moved"
			? "back"
			: "left"
	})

/** Not to be cut off: once files change, it goes on to all of them or to none. */
const putBack = (repos: ReadonlyArray<RepoTurns>, turn: number, now: string) =>
	Effect.gen(function* () {
		const seen = yield* look(repos, turn)
		if (seen._tag === "Not") {
			return seen
		}
		if (seen.now !== now) {
			return not("changed")
		}
		const moves: Array<Move> = []
		for (const { repo, from } of seen.each) {
			const target = yield* repo.treeOf(turn)
			if (target === undefined) {
				return not("gone")
			}
			const against = yield* repo.against(target, from)
			if (against !== undefined) {
				return against
			}
			moves.push({ repo, from, target })
		}
		const last = yield* Effect.forEach(repos, ({ list }) => list)
		const number = Math.max(0, ...last.map(([newest]) => newest?.number ?? 0)) + 1
		/** Every file is as it was, so nothing is to say that files were put back. */
		const unkept = (all: ReadonlyArray<Move>) =>
			Effect.forEach(all, ({ repo }) => repo.unkeep(number), { discard: true })
		for (const { repo, from } of moves) {
			if ((yield* repo.keep(from, number)) === undefined) {
				yield* unkept(moves)
				return not("failed")
			}
		}
		const moved: Array<Move & { readonly now: string }> = []
		for (const move of moves) {
			const came = yield* move.repo.move(move.target, move.from)
			if (came._tag === "Moved") {
				moved.push({ ...move, now: came.now })
				continue
			}
			const left: Array<string> = []
			const stopped = came._tag === "Broke" ? yield* mended(move) : "untouched"
			if (stopped === "left") {
				left.push(move.repo.name)
			}
			for (const { repo, from, now: put } of moved) {
				// refused where they were written to since: that is not to be undone
				if ((yield* repo.move(from, put))._tag !== "Moved") {
					left.push(repo.name)
				}
			}
			if (left.length === 0) {
				// the one git stopped in keeps both: how it was, and what it had come to
				yield* unkept(stopped === "back" ? moves.filter((each) => each !== move) : moves)
			}
			return not(came._tag === "Not" ? came.why : "failed", left)
		}
		return {
			_tag: "PutBack",
			work: seen.work,
			kept: number,
			now: nameOf(moved.map((each) => each.now)),
		} as const
	}).pipe(Effect.uninterruptible)

export const turnsAcross = (
	repos: ReadonlyArray<RepoTurns>,
	want: TurnWant,
): Effect.Effect<TurnTold> =>
	Effect.gen(function* () {
		switch (want._tag) {
			case "List": {
				return { _tag: "List", turns: yield* kept(repos), forks: true }
			}
			case "Read":
			case "File": {
				const turns = yield* kept(repos)
				if (!turns.some(({ number }) => number === want.turn)) {
					return not("gone")
				}
				const until = turns.findLast(({ number }) => number > want.turn)?.number ?? null
				if (want._tag === "File") {
					const repo = repos.find(({ name }) => want.path.startsWith(`${name}/`))
					return repo === undefined
						? {
								_tag: "File",
								patch: {
									_tag: "Failed",
									why: "That is not a file in one of its repositories.",
								},
							}
						: yield* repo.read({ ...want, path: want.path.slice(repo.name.length + 1) }, until)
				}
				const each: Array<{ readonly name: string; readonly work: SessionWork }> = []
				for (const { name, read } of repos) {
					const told = yield* read(want, until)
					if (told._tag !== "Read") {
						return told._tag === "Not" ? told : not("failed")
					}
					each.push({ name, work: told.work })
				}
				return { _tag: "Read", work: workAcross(each) }
			}
			case "Look": {
				const seen = yield* look(repos, want.turn)
				return seen._tag === "Not" ? seen : { _tag: "Look", work: seen.work, now: seen.now }
			}
			case "PutBack": {
				return yield* putBack(repos, want.turn, want.now)
			}
		}
	})
