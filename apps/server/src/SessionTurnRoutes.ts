import { SESSION_ENDED } from "@kira/board/CodeSessions"
import { filesBackIn } from "@kira/board/FilesBack"
import type { Board } from "@kira/board/Board"
import type { FilesBack, FilesBackDone, FilesBackOffer } from "@kira/board/FilesBack"
import { FilesName, TurnNumber } from "@kira/board/SessionTurns"
import type { NoTurn, TurnTold, TurnWant } from "@kira/board/SessionTurns"
import type { Actor } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { CANT_UNDO, FilesBackRequest, FilesBackUndo, NOTHING_CHANGED } from "./FilesBack.ts"
import { personsPress } from "./PullMerging.ts"
import { ForkRequest } from "./CodeRoutes.ts"
import type { LandAnswer } from "./Relay.ts"

/**
 * The turns of a session on a person's machine, for its owner alone, read from the machine now:
 *
 *   GET  /api/code/sessions/:id/turns                  → { turns }, the last first
 *   GET  /api/code/sessions/:id/turns/:turn            → the files that turn changed
 *   GET  /api/code/sessions/:id/turns/:turn/file?path= → one of them
 *
 * and its files put back to before one, asked for as a hosted session's are (CodeRoutes.ts), by where
 * in the session's events the turn ended:
 *
 *   GET  /api/code/sessions/:id/files-back?turn=…      → FilesBackOffer
 *   POST /api/code/sessions/:id/files-back  { turn, asked, key, now } → FilesBackDone
 *   POST /api/code/sessions/:id/files-back/undo  { key }              → FilesBackDone
 *
 * and a new session made from one, asked for as a hosted session's is (CodeRoutes.ts):
 *
 *   POST /api/code/sessions/:id/fork  { id, title, prompt, at, key } → { id }
 *
 * The machine keeps the files and tells its agent of it ahead of the next words. Nothing it answers is
 * kept or logged but that they were put back, and which checkpoint undoes it.
 */
const ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/turns(?:\/([1-9]\d{0,7})(\/file)?)?$/u
const BACK_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/files-back(\/undo)?$/u

const FORK_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/fork$/u

const PutBackRequest = Schema.Struct({ ...FilesBackRequest.fields, now: FilesName })
const turnNumber = Schema.decodeUnknownOption(TurnNumber)
const filesName = Schema.decodeUnknownOption(FilesName)

const WHY: Readonly<Record<NoTurn, string>> = {
	no_worktree: "This session has no worktree on its machine now.",
	gone: "Its machine no longer keeps the files from before that turn.",
	working: "Something is still running in this session. Stop it first.",
	changed:
		"The files changed since you looked, so nothing was done. Look at what would change again.",
	in_the_way:
		"A file git ignores stands where one would go back, so nothing was done. Move it on the machine first.",
	failed: "git couldn't do that on its machine, so look at the files there.",
}

/** Said where a session with several repositories was left with some of them changed. */
const leftWords = (left: ReadonlyArray<string>) =>
	`Files could not be put back in every repository, nor all be brought back as they were. These have files that changed all the same: ${left.join(", ")}. Put files back again from the same message to finish it.`

const not = (message: string, status = 409) => Effect.fail(new Answered({ status, message }))

/** The machine's answer, or why there is none. */
const told = (asked: LandAnswer<TurnTold>, want: TurnWant) => {
	switch (asked._tag) {
		case "Offline": {
			return not("Its machine is not connected right now. Run the kira connector there first.")
		}
		case "Outdated": {
			return not("Update the connector on that machine to see a session's turns.")
		}
		case "Unanswered": {
			return not(
				want._tag === "PutBack"
					? "Its machine did not answer in time, and the files may be back all the same. Load this page again to see."
					: "Its machine did not answer in time. Try again in a moment.",
			)
		}
		case "Answered": {
			const { outcome } = asked
			if (outcome._tag !== "Not") {
				return Effect.succeed(outcome)
			}
			const { left = [], why } = outcome
			return not(left.length > 0 ? leftWords(left) : WHY[why])
		}
	}
}

const FRESH = { headers: { "cache-control": "private, no-store" } }

export const makeSessionTurns = <R>(needs: {
	readonly board: Board
	/** the session's machine, once it is the caller's own session on their own machine, and who asks */
	readonly machineOf: (
		session: string,
	) => Effect.Effect<
		{ readonly machine: string; readonly over: boolean; readonly actor: () => Actor },
		Answered,
		R
	>
	readonly ask: (
		machine: string,
		session: string,
		want: TurnWant,
	) => Effect.Effect<LandAnswer<TurnTold>>
	/** has a machine look at its sessions now */
	readonly poke: (machine: string) => Effect.Effect<void>
}) => {
	const asking = (session: string, want: TurnWant) =>
		Effect.gen(function* () {
			const { machine } = yield* needs.machineOf(session)
			return yield* told(yield* needs.ask(machine, session, want), want)
		})
	const read = (session: string, want: TurnWant) =>
		Effect.map(asking(session, want), (outcome) => {
			switch (outcome._tag) {
				case "Read": {
					return HttpServerResponse.jsonUnsafe(outcome.work, FRESH)
				}
				case "File": {
					return HttpServerResponse.jsonUnsafe(outcome.patch, FRESH)
				}
				case "List": {
					return HttpServerResponse.jsonUnsafe(
						{ turns: outcome.turns, forks: outcome.forks },
						FRESH,
					)
				}
				// never answers to these
				case "Look":
				case "PutBack": {
					return HttpServerResponse.jsonUnsafe({}, FRESH)
				}
			}
		})
	const { board } = needs
	/** The caller, once the session is theirs and may go on: files are put back for an agent that goes on. */
	const going = (session: string) =>
		Effect.flatMap(needs.machineOf(session), ({ over, actor }) =>
			over ? not(SESSION_ENDED) : Effect.succeed(actor),
		)
	/** The checkpoint its machine keeps from before the turn that ended at a place. */
	const before = (session: string, turn: number) =>
		Effect.gen(function* () {
			const { said } = board.code.turnAt(session, turn)
			const listed = yield* asking(session, { _tag: "List" })
			const kept =
				said === null || listed._tag !== "List"
					? undefined
					: listed.turns.find((each) => each.said === said)
			return kept === undefined ? yield* not(WHY.gone) : kept.number
		})
	const offer = (session: string) =>
		Effect.gen(function* () {
			yield* going(session)
			const { url } = yield* HttpServerRequest
			const turn = Number(new URL(url, "http://kira").searchParams.get("turn") ?? "")
			if (!Number.isSafeInteger(turn) || turn < 1) {
				return yield* not("Say which turn to go back to before.", 400)
			}
			const offered = yield* before(session, turn).pipe(
				Effect.flatMap((number) => asking(session, { _tag: "Look", turn: number })),
				Effect.map((look): FilesBackOffer =>
					look._tag !== "Look" || look.work.files.length === 0
						? { _tag: "Cannot", why: NOTHING_CHANGED }
						: { _tag: "Offered", work: look.work, now: look.now },
				),
				// why its machine can't is for its person to read, where they asked
				Effect.catchIf(
					({ status }) => status === 409,
					({ message }) => Effect.succeed<FilesBackOffer>({ _tag: "Cannot", why: message }),
				),
			)
			return HttpServerResponse.jsonUnsafe(offered, FRESH)
		})
	/** Has the machine put a checkpoint's files back where they are still `now`, and keeps that it did. */
	const puts = (
		session: string,
		actor: () => Actor,
		{ number, now, key }: { readonly number: number; readonly now: string; readonly key: string },
		line: (kept: number) => Pick<FilesBack, "did" | "turn" | "was">,
	) =>
		Effect.gen(function* () {
			const done = yield* asking(session, { _tag: "PutBack", turn: number, now })
			if (done._tag === "PutBack") {
				const { last } = board.code.turnAt(session, 0)
				yield* askBoard(() =>
					board.code.filesPutBack(
						session,
						{ ...line(done.kept), after: last, run: done.now },
						actor(),
						key,
					),
				)
				board.beat()
			}
			return HttpServerResponse.jsonUnsafe(
				{ told: true } satisfies typeof FilesBackDone.Type,
				FRESH,
			)
		})
	const putBack = (session: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person puts files back from kira.")
			const actor = yield* going(session)
			const request = yield* HttpServerRequest
			const { turn, key, now } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(PutBackRequest)),
				() => new Answered({ status: 400, message: "Say which files you were shown" }),
			)
			const number = yield* before(session, turn)
			return yield* puts(session, actor, { number, now, key }, (kept) => ({
				did: "back",
				turn,
				was: String(kept),
			}))
		})
	/** Undoes the last time, while its files are still as that left them. */
	const undo = (session: string) =>
		Effect.gen(function* () {
			yield* personsPress("Only a person puts files back from kira.")
			const actor = yield* going(session)
			const request = yield* HttpServerRequest
			const { key } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(FilesBackUndo)),
				() => new Answered({ status: 400, message: "Say what to undo." }),
			)
			const last = filesBackIn(board.history("code_session", session)).at(-1)
			const number = turnNumber(Number(last?.did === "back" ? last.was : Number.NaN))
			const now = filesName(last?.run)
			if (last === undefined || Option.isNone(number) || Option.isNone(now)) {
				return yield* not(CANT_UNDO)
			}
			return yield* puts(session, actor, { number: number.value, now: now.value, key }, () => ({
				did: "undone",
				turn: last.turn,
				was: null,
			})).pipe(
				Effect.mapError((error) =>
					error.message === WHY.changed || error.message === WHY.gone
						? new Answered({ status: 409, message: CANT_UNDO })
						: error,
				),
			)
		})

	/**
	 * Makes a session from a turn: its machine is asked first whether it still keeps the files as they
	 * were when that turn ended, so none is made that could not begin.
	 */
	const fork = (session: string) =>
		Effect.gen(function* () {
			const { machine, actor } = yield* needs.machineOf(session)
			const request = yield* HttpServerRequest
			const { id, title, prompt, at, key } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(ForkRequest)),
				() => new Answered({ status: 400, message: "Say what to do from there." }),
			)
			const listed = yield* asking(session, { _tag: "List" })
			if (listed._tag !== "List" || listed.forks !== true) {
				return yield* not("Update the connector on that machine to fork a session.")
			}
			const next = board.code.turnAfter(session, at)
			if (next !== null && !listed.turns.some(({ said }) => said === next)) {
				return yield* not("Its machine no longer keeps the files from the end of that turn.")
			}
			const made = yield* askBoard(() =>
				board.code.fork({ id, title, prompt, from: { session, at } }, actor(), key),
			)
			board.beat()
			yield* needs.poke(machine)
			return HttpServerResponse.jsonUnsafe({ id: made.id })
		})

	/** The session a path is about and what answers it, or nothing when the path is not one of these. */
	return (path: string, method: string) => {
		const [, forking] = FORK_ROUTE.exec(path) ?? []
		if (forking !== undefined) {
			return method === "POST" ? { session: forking, answers: fork(forking) } : undefined
		}
		const [, putting, undoing] = BACK_ROUTE.exec(path) ?? []
		if (putting !== undefined) {
			const answers =
				method === "POST"
					? undoing === undefined
						? putBack(putting)
						: undo(putting)
					: method === "GET" && undoing === undefined
						? offer(putting)
						: undefined
			return answers === undefined ? undefined : { session: putting, answers }
		}
		const [, session, number, file] = ROUTE.exec(path) ?? []
		if (session === undefined || method !== "GET") {
			return undefined
		}
		const turn = Option.getOrUndefined(turnNumber(Number(number)))
		const answers =
			turn === undefined
				? read(session, { _tag: "List" })
				: file === undefined
					? read(session, { _tag: "Read", turn })
					: Effect.flatMap(HttpServerRequest, ({ url }) => {
							const named = new URL(url, "http://kira").searchParams.get("path") ?? ""
							return named === "" || named.length > 1024
								? not("Say which file to read", 400)
								: read(session, { _tag: "File", turn, path: named })
						})
		return { session, answers }
	}
}
