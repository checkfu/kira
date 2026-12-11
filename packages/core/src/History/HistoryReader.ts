import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type { HistoryRecord } from "./HistoryRow.ts"
import type { StoredHistoryEvent } from "./HistoryStore.ts"

/**
 * Reading History: the lists screens and agents ask of it. The D1 reader and
 * the one in memory answer the same; History's tests hold them to it.
 */

/** The page a read is asked for: the cursor of the page before, and how many rows. */
export interface PageRequest {
	readonly after: string | undefined
	readonly take: number
}

/** A page of rows. `cursor` is null on the last page. */
export interface Page<Row> {
	readonly entries: ReadonlyArray<Row>
	readonly cursor: string | null
}

/** Which events a list wants. Every part given must hold. */
export interface EventFilter {
	readonly record?: string | undefined
	readonly session?: string | undefined
	readonly run?: string | undefined
	/** Done by this member, or for them. */
	readonly member?: string | undefined
	/** From this time, in milliseconds (included). */
	readonly from?: number | undefined
	/** Up to this time, in milliseconds (left out). */
	readonly to?: number | undefined
	/** The events that undo this event. */
	readonly undoes?: string | undefined
	/** Only events that undo another (true), or only those that do not (false). */
	readonly undo?: boolean | undefined
}

/** Which way a trace follows cause: to what caused the event, or to what it caused. */
export type TraceDirection = "back" | "forward"

/** One event of a trace, and how many steps of cause it is from where the trace started. */
export interface TraceStep {
	readonly depth: number
	readonly event: StoredHistoryEvent
}

/** The most steps of cause a trace follows. */
export const TRACE_DEPTH = 100

/** How History orders records: by their last change, or by when they began, newest first. */
export type HistoryRecordOrder = "updated" | "created"

/** Which records a list wants from History. Every part given must hold. */
export interface HistoryRecordFilter {
	readonly type: string
	/** Under this record, at any level: its top is this record, and it is not the record itself. */
	readonly home?: string | undefined
	/** Its project of record, or null for records in none. */
	readonly project?: string | null | undefined
	/** Only records an event from outside touched (true), or only those none did (false). */
	readonly outside?: boolean | undefined
	readonly order?: HistoryRecordOrder | undefined
}

export class HistoryReader extends Context.Service<
	HistoryReader,
	{
		/** Events, newest first. */
		readonly events: (
			filter: EventFilter,
			page: PageRequest,
		) => Effect.Effect<Page<StoredHistoryEvent>>
		/** The events cause leads to from an event, nearest first. The event itself is not one of them. */
		readonly trace: (
			from: string,
			direction: TraceDirection,
			page: PageRequest,
		) => Effect.Effect<Page<TraceStep>>
		readonly record: (id: string) => Effect.Effect<Option.Option<HistoryRecord>>
		readonly records: (
			filter: HistoryRecordFilter,
			page: PageRequest,
		) => Effect.Effect<Page<HistoryRecord>>
		readonly countRecords: (filter: HistoryRecordFilter) => Effect.Effect<number>
		/**
		 * How far History has come: every input it has taken, over all its
		 * shards. It only grows, so a page that saw it move knows to read again.
		 */
		readonly reached: Effect.Effect<number>
	}
>()("Core/HistoryReader") {}

/** A time in a cursor: padded, so cursors compare as their times do. */
const padded = (at: number) => String(Math.trunc(at)).padStart(15, "0")

/** The cursor of a row in a list newest first: its time, then its id. */
export const timeCursor = (at: number, id: string) => `${padded(at)}:${id}`

/** A time cursor's parts; undefined for one no list made. */
export const readTimeCursor = (cursor: string) => {
	const split = cursor.indexOf(":")
	const at = Number(cursor.slice(0, split))
	return split < 0 || !Number.isInteger(at) ? undefined : { at, id: cursor.slice(split + 1) }
}

/** The cursor of a trace's step: its depth, its time and its id. */
export const traceCursor = (step: TraceStep) =>
	`${String(step.depth).padStart(4, "0")}:${timeCursor(step.event.at, step.event.id)}`

/** A trace cursor's parts; undefined for one no trace made. */
export const readTraceCursor = (cursor: string) => {
	const split = cursor.indexOf(":")
	const depth = Number(cursor.slice(0, split))
	const rest = readTimeCursor(cursor.slice(split + 1))
	return split < 0 || !Number.isInteger(depth) || rest === undefined
		? undefined
		: { depth, ...rest }
}

const before = (a: { at: number; id: string }, b: { at: number; id: string }) =>
	a.at < b.at || (a.at === b.at && a.id < b.id)

const byNewest = (a: { at: number; id: string }, b: { at: number; id: string }) =>
	before(a, b) ? 1 : before(b, a) ? -1 : 0

const pageOf = <Row>(
	found: ReadonlyArray<Row>,
	take: number,
	cursorOf: (row: Row) => string,
): Page<Row> => {
	const entries = found.slice(0, take)
	const last = entries.at(-1)
	return {
		entries,
		cursor: found.length > take && last !== undefined ? cursorOf(last) : null,
	}
}

const eventCursor = (event: StoredHistoryEvent) => timeCursor(event.at, event.id)

const matchesEvent = (event: StoredHistoryEvent, filter: EventFilter) =>
	(filter.record === undefined || event.record === filter.record) &&
	(filter.session === undefined || event.stamp?.session === filter.session) &&
	(filter.run === undefined || event.stamp?.run === filter.run) &&
	(filter.member === undefined ||
		event.stamp?.by === filter.member ||
		event.stamp?.for === filter.member) &&
	(filter.from === undefined || event.at >= filter.from) &&
	(filter.to === undefined || event.at < filter.to) &&
	(filter.undoes === undefined || event.stamp?.undoes === filter.undoes) &&
	(filter.undo === undefined ||
		(event.stamp !== null && (event.stamp.undoes !== null) === filter.undo))

/** Events a filter wants, newest first, from any list of events: what the D1 reader's SQL does. */
export const eventsPageOf = (
	events: Iterable<StoredHistoryEvent>,
	filter: EventFilter,
	page: PageRequest,
): Page<StoredHistoryEvent> => {
	const after = page.after === undefined ? undefined : readTimeCursor(page.after)
	const found = [...events]
		.filter((event) => matchesEvent(event, filter))
		.filter((event) => after === undefined || before(event, after))
		.toSorted(byNewest)
	return pageOf(found, page.take, eventCursor)
}

const byTrace = (a: TraceStep, b: TraceStep) => a.depth - b.depth || -byNewest(a.event, b.event)

/** A trace from any list of events: what the D1 reader's SQL does. */
export const tracePageOf = (
	events: Iterable<StoredHistoryEvent>,
	from: string,
	direction: TraceDirection,
	page: PageRequest,
): Page<TraceStep> => {
	const all = [...events].filter((event) => event.problem === null)
	const byId = new Map(all.map((event) => [event.id, event]))
	const steps: Array<TraceStep> = []
	if (direction === "back") {
		let cause = byId.get(from)?.stamp?.cause ?? null
		for (let depth = 1; cause !== null && depth <= TRACE_DEPTH; depth++) {
			const event = byId.get(cause)
			if (event === undefined) {
				break
			}
			steps.push({ depth, event })
			cause = event.stamp?.cause ?? null
		}
	} else {
		let level = [from]
		for (let depth = 1; level.length > 0 && depth <= TRACE_DEPTH; depth++) {
			const causes = new Set(level)
			const next = all.filter((event) => causes.has(event.stamp?.cause ?? ""))
			steps.push(...next.map((event) => ({ depth, event })))
			level = next.map((event) => event.id)
		}
	}
	const after = page.after === undefined ? undefined : readTraceCursor(page.after)
	const found = steps
		.filter(
			(step) =>
				after === undefined ||
				step.depth > after.depth ||
				(step.depth === after.depth && before(after, step.event)),
		)
		.toSorted(byTrace)
	return pageOf(found, page.take, traceCursor)
}

/** Where a record sits in an order: the time it is ordered by. */
export const recordTime = (record: HistoryRecord, order: HistoryRecordOrder) =>
	order === "created" ? record.created : record.updated

/** A record's project of record: the reaction's, or until it has run, the record's own on a top. */
export const projectOfRecord = (record: HistoryRecord) =>
	record.projectOfRecord ?? (record.top === record.record ? record.project : null)

const matchesRecord = (
	record: HistoryRecord,
	filter: HistoryRecordFilter,
	touchedFromOutside: (id: string) => boolean,
) =>
	record.type === filter.type &&
	(filter.home === undefined || (record.top === filter.home && record.record !== filter.home)) &&
	(filter.project === undefined || projectOfRecord(record) === filter.project) &&
	(filter.outside === undefined || touchedFromOutside(record.record) === filter.outside)

/** Records a filter wants, newest first in its order, from History in memory. */
export const recordsPageOf = (
	records: Iterable<HistoryRecord>,
	events: Iterable<StoredHistoryEvent>,
	filter: HistoryRecordFilter,
	page: PageRequest,
): Page<HistoryRecord> => {
	const order = filter.order ?? "updated"
	const outside = new Set(
		[...events].flatMap((event) => (event.stamp?.outside === true ? [event.record] : [])),
	)
	const at = (record: HistoryRecord) => ({ at: recordTime(record, order), id: record.record })
	const after = page.after === undefined ? undefined : readTimeCursor(page.after)
	const found = [...records]
		.filter((record) => matchesRecord(record, filter, (id) => outside.has(id)))
		.filter((record) => after === undefined || before(at(record), after))
		.toSorted((a, b) => byNewest(at(a), at(b)))
	return pageOf(found, page.take, (record) => timeCursor(recordTime(record, order), record.record))
}

/** How far History in memory has come: the highest place taken in each shard, added up. */
export const reachedOf = (events: Iterable<StoredHistoryEvent>) => {
	const shards = new Map<string, number>()
	for (const event of events) {
		shards.set(event.shard, Math.max(shards.get(event.shard) ?? 0, event.position))
	}
	return [...shards.values()].reduce((sum, position) => sum + position, 0)
}
