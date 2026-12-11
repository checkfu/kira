import * as Domain from "@alchemy.run/domain"
import { Identifier } from "@kira/kit/Identifier"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Membership } from "../Person/Membership.middleware.ts"
import { Session } from "../Session.middleware.ts"
import { EventRow, eventRowOf } from "./Events.query.ts"
import { HistoryReader } from "./HistoryReader.ts"

/** One step of a trace: an event, and how many steps of cause it is from the start. */
export const TraceStepRow = Schema.Struct({ depth: Schema.Int, event: EventRow })
export type TraceStepRow = typeof TraceStepRow.Type

/**
 * From one event, following cause: `back` to what caused it, then what caused
 * that, nearest first; `forward` to every event it caused, and what those
 * caused, a level at a time. The event itself is not in the trace.
 */
export class Trace extends Domain.Query("Trace", {
	input: {
		event: Identifier,
		direction: Schema.Literals(["back", "forward"]),
	},
	success: TraceStepRow,
	paged: true,
	middleware: [Session, Membership],
}) {}

export const TraceLive = Trace.toLayer(
	Effect.gen(function* () {
		const history = yield* HistoryReader
		return Effect.fn(function* ({ event, direction }, page) {
			const found = yield* history.trace(event, direction, page)
			return {
				entries: found.entries.map((step) => ({
					depth: step.depth,
					event: eventRowOf(step.event),
				})),
				cursor: found.cursor,
			}
		})
	}),
	{ take: { default: 50, max: 200 } },
)
