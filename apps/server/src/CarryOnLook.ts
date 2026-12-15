import * as Effect from "effect/Effect"
import type { CheckfuError, HostTurn, makeCheckfu } from "./Checkfu.ts"

/** What carrying on found: the turn did not end at the cap, it was carried on, or it was carried on as often as it is. */
export type CarryingOn = "not" | "carried" | "limit"

type Host = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "capRead" | "carryOn">

/**
 * A turn the host ended at its own cap is carried on, as its person would say "continue": one
 * message for each such turn (the host takes its key once), `most` times in a row since a person
 * spoke. Any other end of a turn is left alone: done, a yes it waits for, spend, a refusal, or
 * repeated errors. Say who it is for before asking: a paused bot, or one its person stopped, is
 * not asked of.
 */
export const carryOn = (
	host: Host,
	run: string,
	turn: HostTurn,
	most: number,
): Effect.Effect<CarryingOn, CheckfuError> => {
	const ended = turn.endedAt
	if (turn.turn !== "ready" || turn.stopped !== "retries_exhausted" || ended === undefined) {
		return Effect.succeed("not")
	}
	return host.capRead(run).pipe(
		Effect.flatMap((read): Effect.Effect<CarryingOn, CheckfuError> => {
			if (!read.capped) {
				return Effect.succeed("not")
			}
			if (read.carried >= most) {
				return Effect.succeed("limit")
			}
			return Effect.as(host.carryOn(run, ended), "carried")
		}),
	)
}
