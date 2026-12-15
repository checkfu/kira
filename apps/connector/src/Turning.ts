import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Terminal } from "./Core.ts"
import type { Places } from "./Places.ts"
import { standingOf } from "./Standing.ts"

// Sees where an agent's turns begin and end, from how it stands, and has a checkpoint of its worktree
// kept at each (Checkpoints.ts). A turn begins when an agent at rest starts to work. One that waits on
// its person in the middle of its work, for a permission say, goes on with the same turn after.

/** How long after a turn began its files are still taken for the ones before it, in milliseconds. */
export const AT_ONCE = 3000

/** How an agent was last seen: at rest, or in a turn. */
type Seen = "rests" | "in_turn"

export const makeTurning = (places: Pick<Places, "turnBegins" | "turnEnds">) => {
	const seen = new Map<string, Seen>()
	/** Reads how the sessions' agents stand, each by its session. Called at once when one changes. */
	return (agents: ReadonlyArray<readonly [session: string, terminal: Terminal]>) =>
		Effect.gen(function* () {
			for (const session of seen.keys()) {
				if (!agents.some(([id]) => id === session)) {
					seen.delete(session)
				}
			}
			for (const [session, terminal] of agents) {
				const before = seen.get(session)
				switch (standingOf(terminal).state) {
					case "working": {
						if (before !== "in_turn") {
							seen.set(session, "in_turn")
							const since = terminal.status_ms ?? 0
							const late = (yield* Clock.currentTimeMillis) - since > AT_ONCE
							yield* places.turnBegins(session, late ? "late" : "at_once")
						}
						break
					}
					case "idle": {
						if (before !== "rests") {
							seen.set(session, "rests")
							yield* places.turnEnds(session)
						}
						break
					}
					case "waiting": {
						break
					}
					case "ended": {
						seen.delete(session)
						break
					}
				}
			}
		})
}
