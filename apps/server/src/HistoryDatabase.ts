import * as Cloudflare from "@alchemy.run/cloudflare"
import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import { HistoryStore } from "@kira/core/History/HistoryStore"
import type { HistoryEvent, HistoryRecord, HistoryWrite } from "@kira/core/History/HistoryRow"
import type { Pulse } from "@kira/core/Pulse"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { run } from "./TextDatabase.ts"

/**
 * History's own D1 database (spec §3): the events of the last 90 days and one
 * current row per record. Its tables come from the files in history/, applied
 * in order by a deploy (and `bun run dev`) before any code runs against them.
 * Nothing is trimmed yet.
 */
export const HistoryDatabase = Cloudflare.D1.Database("History", {
	migrations: "apps/server/history",
})

/** One statement and the values it binds. */
export interface Statement {
	readonly sql: string
	readonly binds: ReadonlyArray<string | number | null>
}

const EVENT_COLUMNS = [
	"record",
	"seq",
	"id",
	"type",
	"name",
	"at",
	"shard",
	"position",
	"version",
	"stamp_by",
	"stamp_kind",
	"stamp_for",
	"session",
	"run",
	"cause",
	"door",
	"hops",
	"outside",
	"undoes",
	"top_job",
	"opposite",
	"payload",
	"problem",
] as const

const marks = (count: number) => Array.from({ length: count }, () => "?").join(", ")

/**
 * An event's row (mergeEvent): a repeat changes nothing; a newer version
 * records it again; a "could not record" row gives way to a recorded one and
 * never replaces it.
 */
const PUT_EVENT = `INSERT INTO history_events (${EVENT_COLUMNS.join(", ")})
	VALUES (${marks(EVENT_COLUMNS.length)})
	ON CONFLICT (record, seq) DO UPDATE SET ${EVENT_COLUMNS.flatMap((column) =>
		column === "record" || column === "seq" ? [] : [`${column} = excluded.${column}`],
	).join(", ")}
	WHERE excluded.problem IS NULL
		AND (history_events.problem IS NOT NULL OR excluded.version > history_events.version)`

/**
 * What undid an event: the first recorded event, by time and then id, whose
 * stamp names it. Worked out again for the event written and the one it
 * undoes, so it is the same whichever arrives first.
 */
const UNDONE_BY = `UPDATE history_events SET undone_by = (
		SELECT undoer.id FROM history_events AS undoer
		WHERE undoer.undoes = history_events.id AND undoer.problem IS NULL
		ORDER BY undoer.at, undoer.id LIMIT 1
	)
	WHERE id IN (?, ?)`

/**
 * A record's row (mergeRecord). Every expression reads the row as it was, so
 * each part moves only for a higher event number, or the same one folded by a
 * newer version. The project of record is never written here.
 */
const MOVES = `(excluded.seq > history_records.seq OR (excluded.seq = history_records.seq AND excluded.version > history_records.version))`
const CREATED = `(excluded.created_seq < history_records.created_seq OR (excluded.created_seq = history_records.created_seq AND excluded.version > history_records.version))`
const PROJECT = `(excluded.project_seq > history_records.project_seq OR (excluded.project_seq > 0 AND excluded.project_seq = history_records.project_seq AND excluded.version > history_records.version))`
const when = (condition: string, column: string) =>
	`${column} = CASE WHEN ${condition} THEN excluded.${column} ELSE history_records.${column} END`

const PUT_RECORD = `INSERT INTO history_records
	(record, type, top, seq, event, updated, created_seq, created, project, project_seq, project_of_record, version)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
	ON CONFLICT (record) DO UPDATE SET ${[
		...["type", "top", "seq", "event", "updated", "version"].map((column) => when(MOVES, column)),
		...["created_seq", "created"].map((column) => when(CREATED, column)),
		...["project", "project_seq"].map((column) => when(PROJECT, column)),
	].join(", ")}`

const eventBinds = (event: HistoryEvent): Statement["binds"] => {
	const stamp = event.stamp
	return [
		event.record,
		event.seq,
		event.id,
		event.type,
		event.name,
		event.at,
		event.shard,
		event.position,
		event.version,
		stamp?.by ?? null,
		stamp?.kind ?? null,
		stamp?.for ?? null,
		stamp?.session ?? null,
		stamp?.run ?? null,
		stamp?.cause ?? null,
		stamp?.door ?? null,
		stamp?.hops ?? null,
		stamp === null ? null : stamp.outside ? 1 : 0,
		stamp?.undoes ?? null,
		event.topJob,
		event.opposite,
		event.payload,
		event.problem,
	]
}

const recordBinds = (record: HistoryRecord): Statement["binds"] => [
	record.record,
	record.type,
	record.top,
	record.seq,
	record.event,
	record.updated,
	record.createdSeq,
	record.created,
	record.project,
	record.projectSeq,
	record.version,
]

/** The statements one write runs, in order. */
export const statementsOf = (write: HistoryWrite): ReadonlyArray<Statement> => [
	{ sql: PUT_EVENT, binds: eventBinds(write.event) },
	{ sql: UNDONE_BY, binds: [write.event.id, write.event.stamp?.undoes ?? write.event.id] },
	...(write.record === undefined ? [] : [{ sql: PUT_RECORD, binds: recordBinds(write.record) }]),
]

/** History's store over anything that runs a list of statements as one transaction. */
export const historyStoreOver = (
	transaction: (statements: ReadonlyArray<Statement>) => Effect.Effect<void>,
) =>
	HistoryStore.of({
		record: (writes) =>
			writes.length === 0 ? Effect.void : transaction(writes.flatMap(statementsOf)),
	})

/** History's store on its D1 database: each call one batch, which D1 runs as a transaction. */
export const HistoryStoreD1 = Layer.effect(
	HistoryStore,
	Effect.gen(function* () {
		const db = yield* Effect.flatMap(HistoryDatabase, (history) => QueryDatabase(history))
		return historyStoreOver((statements) =>
			run(
				db.batch(statements.map((statement) => db.prepare(statement.sql).bind(...statement.binds))),
			).pipe(Effect.asVoid),
		)
	}),
)

/**
 * How far History has come: the newest event row's place. Read in one step
 * of the table's own key, so its cost stays the same however long History
 * grows. The same for every member until audiences land (Q13: then counted
 * per reader, from rows the member may see).
 */
const PULSE = "SELECT COALESCE(MAX(rowid), 0) AS history FROM history_events"

/** Reads a member's pulse from History. */
export const readPulse = Effect.map(
	Effect.flatMap(HistoryDatabase, (history) => QueryDatabase(history)),
	(db) =>
		(_member: string): Effect.Effect<Pulse> =>
			run(db.prepare(PULSE).first<{ readonly history: number }>()).pipe(
				Effect.map((row) => ({ history: row?.history ?? 0 })),
			),
).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseBinding))
