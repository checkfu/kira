import { Identifier } from "@kira/kit/Identifier"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { EventRow, eventRowOf } from "./Events.read.ts"
import { HistoryReader } from "./HistoryReader.ts"
import type { PageRequest, TraceDirection } from "./HistoryReader.ts"

/** One step of a trace: an event, and how many steps of cause it is from the start. */
export const TraceStepRow = Schema.Struct({ depth: Schema.Int, event: EventRow })
export type TraceStepRow = typeof TraceStepRow.Type

/**
 * What Trace asks: from one event, following cause. `back` goes to what
 * caused it, then what caused that, nearest first; `forward` to every event
 * it caused, and what those caused, a level at a time. The event itself is
 * not in the trace.
 */
export const TraceInput = {
	event: Identifier,
	direction: Schema.Literals(["back", "forward"]),
}

/** Trace's handler. */
export const readTrace = Effect.map(
	Effect.service(HistoryReader),
	(history) =>
		(
			{ event, direction }: { readonly event: string; readonly direction: TraceDirection },
			page: PageRequest,
		) =>
			Effect.map(history.trace(event, direction, page), (found) => ({
				entries: found.entries.map((step) => ({
					depth: step.depth,
					event: eventRowOf(step.event),
				})),
				cursor: found.cursor,
			})),
)
