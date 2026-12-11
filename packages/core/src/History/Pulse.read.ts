import { CurrentStamp } from "@kira/kit/Stamp"
import * as Effect from "effect/Effect"
import type { Pulse } from "../Pulse.ts"
import { HistoryReader } from "./HistoryReader.ts"

/**
 * A member's pulse, read from History: the one read of it, for the pulse
 * room's pushes, a page's poll and the Pulse query alike. Every member sees
 * every record until audiences land, so for now it is how far History has
 * come, whoever asks.
 */
export const pulseOf =
	(history: HistoryReader["Service"]) =>
	(_member: string): Effect.Effect<Pulse> =>
		Effect.map(history.reached, (reached) => ({ history: reached }))

/** The Pulse query's handler: the asking member's pulse. */
export const readPulse = Effect.map(
	Effect.service(HistoryReader),
	(history) => () =>
		Effect.gen(function* () {
			const stamp = yield* CurrentStamp
			return yield* pulseOf(history)(stamp.for ?? stamp.by)
		}),
)
