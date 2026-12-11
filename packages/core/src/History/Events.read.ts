import { Identifier } from "@kira/kit/Identifier"
import { Stamp } from "@kira/kit/Stamp"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { HistoryReader } from "./HistoryReader.ts"
import type { EventFilter, PageRequest } from "./HistoryReader.ts"
import type { StoredHistoryEvent } from "./HistoryStore.ts"

/** The prefix History keeps before why an event cannot be undone. */
const CANNOT = "cannot: "

/**
 * One event as History reads it: where it sits, who did it and why, its
 * opposite command or why it has none, and the event that undid it.
 */
export const EventRow = Schema.Struct({
	/** Its stream and number, such as `Task/task_1:2`: what causes and undos name. */
	id: Identifier,
	record: Identifier,
	seq: Schema.Int,
	type: Schema.String,
	name: Schema.String,
	/** The commit time, in milliseconds. */
	at: Schema.Finite,
	stamp: Schema.NullOr(Stamp),
	/** The command that undoes it; null when it has none. */
	opposite: Schema.NullOr(Schema.String),
	/** Why it cannot be undone; null when it can. */
	cannot: Schema.NullOr(Schema.String),
	/** The event that undid it, if one has. */
	undoneBy: Schema.NullOr(Identifier),
	/** Its from, to and text references as JSON: ids only, never text. */
	payload: Schema.NullOr(Schema.String),
	/** Why History could not record it; null when it did. */
	problem: Schema.NullOr(Schema.String),
})
export type EventRow = typeof EventRow.Type

export const eventRowOf = (event: StoredHistoryEvent): EventRow => {
	const cannot = event.opposite?.startsWith(CANNOT) === true
	return {
		id: event.id,
		record: event.record,
		seq: event.seq,
		type: event.type,
		name: event.name,
		at: event.at,
		stamp: event.stamp,
		opposite: cannot ? null : event.opposite,
		cannot: cannot ? (event.opposite?.slice(CANNOT.length) ?? null) : null,
		undoneBy: event.undoneBy,
		payload: event.payload,
		problem: event.problem,
	}
}

/**
 * What Events asks: events of a record, a session, a run or a member, in a
 * time range, or the ones that undo an event. Every part given must hold.
 */
export const EventsInput = {
	record: Schema.optional(Identifier),
	session: Schema.optional(Identifier),
	run: Schema.optional(Identifier),
	/** Done by this member, or for them. */
	member: Schema.optional(Identifier),
	/** From this time, in milliseconds (included). */
	from: Schema.optional(Schema.Finite),
	/** Up to this time, in milliseconds (left out). */
	to: Schema.optional(Schema.Finite),
	/** The events that undo this event. */
	undoes: Schema.optional(Identifier),
	/** Only undos (true), or only events that undo nothing (false). */
	undo: Schema.optional(Schema.Boolean),
}

/** Events' handler: History's events, newest first, a page at a time. */
export const readEvents = Effect.map(
	Effect.service(HistoryReader),
	(history) => (filter: EventFilter, page: PageRequest) =>
		Effect.map(history.events(filter, page), (found) => ({
			entries: found.entries.map(eventRowOf),
			cursor: found.cursor,
		})),
)
