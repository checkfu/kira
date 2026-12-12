import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { startRun } from "./CodeRuns.ts"

/** How many runs one look at the board may ask the host for. */
export const STARTS_A_TEND = 5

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
	board: Board,
	/** The host; with none set up there is nothing to tend, and the board is not read. */
	checkfu: Pick<Checkfu, "start" | "models" | "environments" | "vaults"> | undefined,
	later: (start: Effect.Effect<void>) => void,
	after: Effect.Effect<void> = Effect.void,
) => {
	if (checkfu === undefined) {
		return Effect.void
	}
	/** The sessions whose run is being asked for now. */
	const flying = new Set<string>()
	const tend: Effect.Effect<void> = Effect.gen(function* () {
		const room = STARTS_A_TEND - flying.size
		if (room <= 0) {
			return
		}
		const waiting = board.code
			.unstarted(STARTS_A_TEND + flying.size)
			.filter((session) => !flying.has(session.id))
			.slice(0, room)
		const at = yield* Clock.currentTimeMillis
		for (const session of waiting) {
			flying.add(session.id)
			later(
				// recorded as its owner's: the session is theirs, whoever asked for it
				startRun(board, checkfu, session, person(session.owner, at)).pipe(
					Effect.ensuring(Effect.sync(() => flying.delete(session.id))),
					Effect.andThen(after),
					// a start recorded is room for the next that waits: no other change is needed
					Effect.andThen(Effect.suspend(() => tend)),
				),
			)
		}
	})
	return tend
}
