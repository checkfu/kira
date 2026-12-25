import { liveRunIn, SAY_WAITS } from "@kira/board/CodeSessions"
import type { Unsaid } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import type { ChangesHost } from "./HostChanges.ts"
import { stand, startRun } from "./CodeRuns.ts"
import type { Board as TheBoard } from "@kira/board/Board"
import { Board, Pulse } from "./Services.ts"

/** What the host answers for a session that cannot hear anything more. */
const GONE = new Set([404, 409, 410])

/** How many runs one look at the board may ask the host for. */
export const STARTS_A_TEND = 5

/** What tending asks of the host. */
type Tended = Pick<
	Checkfu,
	| "start"
	| "startedFor"
	| "fork"
	| "end"
	| "models"
	| "environments"
	| "vaults"
	| "message"
	| "credentials"
> &
	ChangesHost

/**
 * Keeps the host in step with the board, read after every change so it holds
 * however the change was made: by a person on a screen, by a bot at the door,
 * by a person's yes to a bot.
 *
 * A hosted session that waits for a run has one asked for, a few sessions at
 * a time and never twice at once for the same session. What the host answers
 * is recorded on the session: its run, or why it did not start. A start that
 * failed is left alone until its owner tries again, so a host that is down
 * is not asked on every change.
 *
 * `later` runs a start behind the answer to whatever changed the board, and
 * `after` runs once each start has been recorded.
 */
export const makeRunTending = (
	/** The host; with none set up there is nothing to tend, and the board is not read. */
	checkfu: Tended | undefined,
	later: (start: Effect.Effect<void>) => Effect.Effect<void>,
) =>
	Effect.map(Effect.all([Board, Pulse]), ([board, { tell }]) =>
		tending(board, checkfu, later, tell),
	)

const tending = (
	board: TheBoard,
	checkfu: Tended | undefined,
	later: (start: Effect.Effect<void>) => Effect.Effect<void>,
	after: Effect.Effect<void>,
) => {
	if (checkfu === undefined) {
		return Effect.void
	}
	/** The sessions whose run is being asked for now. */
	const flying = new Set<string>()
	/** What is being sent to the host now. */
	const saying = new Set<string>()
	/**
	 * What a bot said to a session, sent to its run. Gone from the board as
	 * the host takes it; dropped, with a line saying so, once it is stale or
	 * its session cannot hear it. A host that cannot be reached leaves it to
	 * the next change: sent twice is better than lost.
	 */
	const send = (say: Unsaid, at: number): Effect.Effect<void> => {
		const session = board.code.get(say.session)
		const owner = person(session?.owner ?? "", at)
		const run = session === undefined ? null : liveRunIn(session.life)
		if (at - say.at > SAY_WAITS || session === undefined || session.archived || run === null) {
			return Effect.sync(() => board.code.dropped(say.id, owner))
		}
		// stopped at its spending limit, its agent would not read it: it waits here for its person
		if (session.limitStop !== null) {
			return Effect.void
		}
		// under its own name: sent again after a send that ran out of time, the host takes it once
		return checkfu.message(run, say.text, [], `kira-say-${say.id}`).pipe(
			// taken: gone from the board, and its agent at work on it
			Effect.andThen(
				Effect.sync(() => {
					board.code.sent(say.id)
					stand(board, say.session, "working", at)
				}),
			),
			Effect.catch((error) =>
				error._tag === "CheckfuError" && GONE.has(error.status)
					? Effect.sync(() => board.code.dropped(say.id, owner))
					: Effect.void,
			),
		)
	}
	const tend: Effect.Effect<void> = Effect.gen(function* () {
		const now = yield* Clock.currentTimeMillis
		for (const say of board.code.unsaid(STARTS_A_TEND).filter((each) => !saying.has(each.id))) {
			saying.add(say.id)
			yield* later(
				send(say, now).pipe(
					Effect.ensuring(Effect.sync(() => saying.delete(say.id))),
					Effect.andThen(after),
				),
			)
		}
		const room = STARTS_A_TEND - flying.size
		if (room <= 0) {
			return
		}
		const waiting = board.code
			.unstarted(STARTS_A_TEND + flying.size, now)
			.filter((session) => !flying.has(session.id))
			.slice(0, room)
		const at = yield* Clock.currentTimeMillis
		for (const session of waiting) {
			flying.add(session.id)
			yield* later(
				// recorded as its owner's: the session is theirs, whoever asked for it
				startRun(board, checkfu, session, person(session.owner, at)).pipe(
					Effect.ensuring(Effect.sync(() => flying.delete(session.id))),
					// a start recorded is room for the next that waits: no other change is needed. Not
					// after one whose session could not be written to at all: it would be asked for
					// again at once, round and round.
					Effect.flatMap((settled) =>
						settled
							? Effect.andThen(
									after,
									Effect.suspend(() => tend),
								)
							: Effect.void,
					),
				),
			)
		}
	})
	return tend
}
