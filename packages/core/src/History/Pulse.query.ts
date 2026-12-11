import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Membership } from "../Person/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { HistoryReader } from "./HistoryReader.ts"

/**
 * A person's pulse: one small row a page watches, reading its lists again
 * only when it moves. Only History is counted yet; the other parts stay zero
 * until notices, approvals, sessions and threads land.
 */
export const PulseRow = Schema.Struct({
	/** How far History has come: it only grows. */
	history: Schema.Int,
	notices: Schema.Int,
	approvals: Schema.Int,
	sessions: Schema.Int,
	unread: Schema.Int,
})
export type PulseRow = typeof PulseRow.Type

/** The asking member's pulse. */
export class Pulse extends Domain.Query("Pulse", {
	input: {},
	success: PulseRow,
	middleware: [Session, Membership],
}) {}

/** A pulse with History at `history`, and nothing else yet. */
export const pulseOf = (history: number): PulseRow => ({
	history,
	notices: 0,
	approvals: 0,
	sessions: 0,
	unread: 0,
})

export const PulseLive = Pulse.toLayer(
	Effect.gen(function* () {
		const history = yield* HistoryReader
		return Effect.fn(function* () {
			return pulseOf(yield* history.reached)
		})
	}),
)
