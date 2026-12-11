import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import {
	eventsPageOf,
	HistoryReader,
	reachedOf,
	recordsPageOf,
	tracePageOf,
} from "./HistoryReader.ts"
import { historyWriteOf, mergeEvent, mergeRecord, notRecorded } from "./HistoryRow.ts"
import type {
	HistoryEvent,
	HistoryInput,
	HistoryPlan,
	HistoryRecord,
	HistoryWrite,
} from "./HistoryRow.ts"

/** An event row as a store keeps it: with the event that undid it, worked out by the store. */
export interface StoredHistoryEvent extends HistoryEvent {
	readonly undoneBy: string | null
}

/** Where History is kept: D1 on Cloudflare, memory in stories. */
export class HistoryStore extends Context.Service<
	HistoryStore,
	{
		/**
		 * Write events' rows and their records' rows, all or none. Each write
		 * follows mergeEvent and mergeRecord, so a repeat changes nothing.
		 */
		readonly record: (writes: ReadonlyArray<HistoryWrite>) => Effect.Effect<void>
	}
>()("Core/HistoryStore") {}

/**
 * Told after each write which shards of History moved. On Cloudflare the
 * pulse room listens, to push each open page its member's pulse; in memory
 * nobody does.
 */
export const HistoryMoved = Context.Reference<{
	readonly tell: (shards: ReadonlyArray<string>) => Effect.Effect<void>
}>("Core/HistoryMoved", { defaultValue: () => ({ tell: () => Effect.void }) })

const writeOf = (input: HistoryInput, plan: HistoryPlan, version: number) =>
	Effect.try({
		try: () => historyWriteOf(input, plan, version),
		catch: (error) => (error instanceof Error ? error.message : String(error)),
	}).pipe(
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("History could not record an event", input.envelope, error),
				notRecorded(input, version, error),
			),
		),
	)

/**
 * History's handler: every event of a batch written in one go. An event it
 * cannot record is written as "could not record", and the rest still are
 * (ABadEventNeverStopsHistory). If a write fails, each event is written on its
 * own, and the one that fails again is written as "could not record". Only a
 * store that cannot write even that holds History up, and is tried again.
 */
export const recordHistory = (plan: HistoryPlan, version: number) =>
	Effect.gen(function* () {
		const store = yield* HistoryStore
		const moved = yield* HistoryMoved
		const one = (input: HistoryInput, write: HistoryWrite) =>
			Effect.exit(store.record([write])).pipe(
				Effect.flatMap((exit) =>
					Exit.isSuccess(exit)
						? Effect.void
						: Effect.logWarning(
								"History could not write an event",
								input.envelope,
								exit.cause,
							).pipe(
								Effect.andThen(
									store.record([notRecorded(input, version, "the store refused its row")]),
								),
							),
				),
			)
		return Effect.fn("History.record")(function* (batch: ReadonlyArray<HistoryInput>) {
			if (batch.length === 0) {
				return
			}
			const writes = yield* Effect.forEach(batch, (input) =>
				Effect.map(writeOf(input, plan, version), (write) => ({ input, write })),
			)
			const exit = yield* Effect.exit(store.record(writes.map(({ write }) => write)))
			if (Exit.isFailure(exit)) {
				yield* Effect.forEach(writes, ({ input, write }) => one(input, write), { discard: true })
			}
			yield* moved.tell([...new Set(batch.map((input) => input.key))])
		})
	})

/** The event that undid an event: the first, by time and then id, of those that name it. */
const undoerOf = (events: Iterable<StoredHistoryEvent>, id: string) =>
	[...events]
		.filter((event) => event.problem === null && event.stamp?.undoes === id)
		.toSorted((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]?.id ?? null

const key = (event: HistoryEvent) => `${event.record}:${event.seq}`

/** History in memory, for stories and tests: the same rules the D1 store keeps in SQL. */
export const makeHistoryInMemory = () => {
	const events = new Map<string, StoredHistoryEvent>()
	const records = new Map<string, HistoryRecord>()
	const record = (writes: ReadonlyArray<HistoryWrite>) =>
		Effect.sync(() => {
			for (const write of writes) {
				const was = events.get(key(write.event))
				const row = mergeEvent(was, write.event)
				if (row !== undefined && row !== was) {
					events.set(key(row), { ...row, undoneBy: undoerOf(events.values(), row.id) })
				}
				const undoes = write.event.stamp?.undoes ?? null
				const undone = [...events.values()].find((event) => event.id === undoes)
				if (undone !== undefined) {
					events.set(key(undone), { ...undone, undoneBy: undoerOf(events.values(), undone.id) })
				}
				if (write.record !== undefined) {
					records.set(
						write.record.record,
						mergeRecord(records.get(write.record.record), write.record),
					)
				}
			}
		})
	const reader = HistoryReader.of({
		events: (filter, page) => Effect.sync(() => eventsPageOf(events.values(), filter, page)),
		trace: (from, direction, page) =>
			Effect.sync(() => tracePageOf(events.values(), from, direction, page)),
		record: (id) => Effect.sync(() => Option.fromUndefinedOr(records.get(id))),
		records: (filter, page) =>
			Effect.sync(() => recordsPageOf(records.values(), events.values(), filter, page)),
		countRecords: (filter) =>
			Effect.sync(
				() =>
					recordsPageOf(records.values(), events.values(), filter, {
						after: undefined,
						take: Number.MAX_SAFE_INTEGER,
					}).entries.length,
			),
		reached: Effect.sync(() => reachedOf(events.values())),
	})
	return { store: HistoryStore.of({ record }), reader, events, records }
}

/** History in memory, as a store and its reader over the same rows. */
export const historyLayerOf = (history: ReturnType<typeof makeHistoryInMemory>) =>
	Layer.mergeAll(
		Layer.succeed(HistoryStore, history.store),
		Layer.succeed(HistoryReader, history.reader),
	)

/** History in memory, written and read: for stories and local tools. */
export const HistoryInMemory = Layer.unwrap(
	Effect.sync(() => historyLayerOf(makeHistoryInMemory())),
)
