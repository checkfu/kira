import * as Effect from "effect/Effect"
import type { CheckfuError, FailedTurn, HostTurn, makeCheckfu } from "./Checkfu.ts"

/** What carrying on found: the turn did not end at the cap, it was carried on, or it was carried on as often as it is. */
export type CarryingOn = "not" | "carried" | "limit"

type Host = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "capRead" | "carryOn">

/**
 * A turn the host ended at its own cap is carried on, as its person would say "continue": one
 * message for each such turn (the host takes its key once), `most` times in a row since a person
 * spoke. Any other end of a turn is left alone: done, a yes it waits for, spend, a refusal, or
 * repeated errors. Say who it is for before asking: a paused bot, or one its person stopped, is
 * not asked of. `orElse` is asked of a turn that ended in an error, not at the cap, by its place.
 */
export const carryOn = (
	host: Host,
	run: string,
	turn: HostTurn,
	most: number,
	orElse?: (failed: FailedTurn, ended: number) => Effect.Effect<CarryingOn, CheckfuError>,
): Effect.Effect<CarryingOn, CheckfuError> => {
	const ended = turn.endedAt
	if (turn.turn !== "ready" || turn.stopped !== "retries_exhausted" || ended === undefined) {
		return Effect.succeed("not")
	}
	return host.capRead(run).pipe(
		Effect.flatMap((read): Effect.Effect<CarryingOn, CheckfuError> => {
			if (!read.capped) {
				return read.failed === undefined || orElse === undefined
					? Effect.succeed("not")
					: orElse(read.failed, ended)
			}
			if (read.carried >= most) {
				return Effect.succeed("limit")
			}
			return Effect.as(host.carryOn(run, ended), "carried")
		}),
	)
}
