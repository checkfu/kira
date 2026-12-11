import * as Cloudflare from "@alchemy.run/cloudflare"
import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import { pulseOf } from "@kira/core/History/Pulse.read"
import {
	HistoryReader,
	readTimeCursor,
	readTraceCursor,
	TRACE_DEPTH,
	timeCursor,
	traceCursor,
} from "@kira/core/History/HistoryReader"
import type {
	EventFilter,
	HistoryRecordFilter,
	TraceDirection,
	TraceStep,
} from "@kira/core/History/HistoryReader"
import type { HistoryRecord } from "@kira/core/History/HistoryRow"
import type { StoredHistoryEvent } from "@kira/core/History/HistoryStore"
import { SHARDS } from "@kira/kit/Reaction"
import { Stamp } from "@kira/kit/Stamp"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { HistoryDatabase } from "./HistoryDatabase.ts"
import { pageOfRows } from "./Rows.ts"
import { run } from "./TextDatabase.ts"

/**
 * History's reads in SQL: written once, for D1's SQLite, in SQL Postgres
 * runs too (recursive CTEs, COALESCE, CASE; no json or SQLite-only
 * functions). The reader in memory answers the same, and the tests hold the
 * two to it.
 */

type Bind = string | number | null

/** Runs one statement and answers its rows, unread. */
export type ReadRows = (
	sql: string,
	binds: ReadonlyArray<Bind>,
) => Effect.Effect<ReadonlyArray<unknown>>

const Text = Schema.NullOr(Schema.String)
const Count = Schema.NullOr(Schema.Finite)

/** An event's columns, as history_events keeps them. */
const EventColumns = Schema.Struct({
	record: Schema.String,
	seq: Schema.Finite,
	id: Schema.String,
	type: Schema.String,
	name: Schema.String,
	at: Schema.Finite,
	shard: Schema.String,
	position: Schema.Finite,
	version: Schema.Finite,
	stamp_by: Text,
	stamp_kind: Text,
	stamp_for: Text,
	session: Text,
	run: Text,
	cause: Text,
	door: Text,
	hops: Count,
	outside: Count,
	undoes: Text,
	top_job: Text,
	opposite: Text,
	undone_by: Text,
	payload: Text,
	problem: Text,
})
type EventColumns = typeof EventColumns.Type
const readEventColumns = Schema.decodeUnknownOption(EventColumns)

/** A record's columns, as history_records keeps them. */
const RecordColumns = Schema.Struct({
	record: Schema.String,
	type: Schema.String,
	top: Schema.String,
	seq: Schema.Finite,
	event: Schema.String,
	updated: Schema.Finite,
	created_seq: Schema.Finite,
	created: Schema.Finite,
	project: Text,
	project_seq: Schema.Finite,
	project_of_record: Text,
	version: Schema.Finite,
})
const readRecordColumns = Schema.decodeUnknownOption(RecordColumns)

const readDepth = Schema.decodeUnknownOption(Schema.Struct({ depth: Schema.Finite }))
const readTotal = Schema.decodeUnknownOption(Schema.Struct({ total: Schema.Finite }))

const decodeStamp = Schema.decodeUnknownOption(Stamp)

/** An event's stamp from its columns; null for a row History could not record. */
const stampOf = (row: EventColumns) =>
	row.stamp_by === null
		? null
		: Option.getOrNull(
				decodeStamp({
					by: row.stamp_by,
					kind: row.stamp_kind,
					for: row.stamp_for,
					session: row.session,
					run: row.run,
					cause: row.cause,
					door: row.door,
					hops: row.hops,
					outside: row.outside === 1,
					undoes: row.undoes,
				}),
			)

/** An event from its row; none for a row that is not one. */
export const eventOfRow = (row: unknown): Option.Option<StoredHistoryEvent> =>
	Option.map(readEventColumns(row), (event) => ({
		id: event.id,
		record: event.record,
		seq: event.seq,
		type: event.type,
		name: event.name,
		at: event.at,
		shard: event.shard,
		position: event.position,
		version: event.version,
		stamp: stampOf(event),
		topJob: event.top_job,
		opposite: event.opposite,
		payload: event.payload,
		problem: event.problem,
		undoneBy: event.undone_by,
	}))

/** A record's current row from its columns; none for a row that is not one. */
export const recordOfRow = (row: unknown): Option.Option<HistoryRecord> =>
	Option.map(readRecordColumns(row), (record) => ({
		record: record.record,
		type: record.type,
		top: record.top,
		seq: record.seq,
		event: record.event,
		updated: record.updated,
		createdSeq: record.created_seq,
		created: record.created,
		project: record.project,
		projectSeq: record.project_seq,
		projectOfRecord: record.project_of_record,
		version: record.version,
	}))

/** The conditions an event filter asks for, and the values they bind. */
const eventWhere = (filter: EventFilter) => {
	const where: Array<string> = []
	const binds: Array<Bind> = []
	const equals = (column: string, value: string | undefined) => {
		if (value !== undefined) {
			where.push(`${column} = ?`)
			binds.push(value)
		}
	}
	equals("record", filter.record)
	equals("session", filter.session)
	equals("run", filter.run)
	equals("undoes", filter.undoes)
	if (filter.member !== undefined) {
		where.push("(stamp_by = ? OR stamp_for = ?)")
		binds.push(filter.member, filter.member)
	}
	if (filter.from !== undefined) {
		where.push("at >= ?")
		binds.push(filter.from)
	}
	if (filter.to !== undefined) {
		where.push("at < ?")
		binds.push(filter.to)
	}
	if (filter.undo !== undefined) {
		where.push(filter.undo ? "undoes IS NOT NULL" : "stamp_by IS NOT NULL AND undoes IS NULL")
	}
	return { where, binds }
}

/** A record's project of record: the reaction's, or until it has run, the record's own on a top. */
const PROJECT_OF_RECORD = "COALESCE(project_of_record, CASE WHEN top = record THEN project END)"

/** Whether an event from outside touched the record. */
const TOUCHED_FROM_OUTSIDE =
	"EXISTS (SELECT 1 FROM history_events AS touched WHERE touched.record = history_records.record AND touched.outside = 1)"

const recordWhere = (filter: HistoryRecordFilter) => {
	const where: Array<string> = ["type = ?"]
	const binds: Array<Bind> = [filter.type]
	if (filter.home !== undefined) {
		where.push("top = ? AND record <> ?")
		binds.push(filter.home, filter.home)
	}
	if (filter.project === null) {
		where.push(`${PROJECT_OF_RECORD} IS NULL`)
	} else if (filter.project !== undefined) {
		where.push(`${PROJECT_OF_RECORD} = ?`)
		binds.push(filter.project)
	}
	if (filter.outside !== undefined) {
		where.push(filter.outside ? TOUCHED_FROM_OUTSIDE : `NOT ${TOUCHED_FROM_OUTSIDE}`)
	}
	return { where, binds }
}

const clause = (where: ReadonlyArray<string>) =>
	where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`

const TRACE_BACK = `WITH RECURSIVE chain (id, depth) AS (
		SELECT cause, 1 FROM history_events WHERE id = ? AND cause IS NOT NULL AND problem IS NULL
		UNION ALL
		SELECT step.cause, chain.depth + 1 FROM history_events AS step JOIN chain ON step.id = chain.id
		WHERE step.cause IS NOT NULL AND step.problem IS NULL AND chain.depth < ${TRACE_DEPTH}
	)`

const TRACE_FORWARD = `WITH RECURSIVE chain (id, depth) AS (
		SELECT id, 1 FROM history_events WHERE cause = ? AND problem IS NULL
		UNION ALL
		SELECT step.id, chain.depth + 1 FROM history_events AS step JOIN chain ON step.cause = chain.id
		WHERE step.problem IS NULL AND chain.depth < ${TRACE_DEPTH}
	)`

/** Every shard of History, by name. */
const SHARD_NAMES = Array.from({ length: SHARDS }, (_, shard) => `shard-${shard}`)

/**
 * How far History has come: each shard's highest place, added up. Each is
 * one step down the shard index, so the cost stays the same however long
 * History grows.
 */
export const REACHED = `SELECT ${SHARD_NAMES.map(
	() => "COALESCE((SELECT MAX(position) FROM history_events WHERE shard = ?), 0)",
).join(" + ")} AS total`

/** History's reader over anything that runs a statement and answers its rows. */
export const historyReaderOver = (all: ReadRows) =>
	HistoryReader.of({
		events: (filter, page) => {
			const { where, binds } = eventWhere(filter)
			const after = page.after === undefined ? undefined : readTimeCursor(page.after)
			if (after !== undefined) {
				where.push("(at < ? OR (at = ? AND id < ?))")
				binds.push(after.at, after.at, after.id)
			}
			return Effect.flatMap(
				all(`SELECT * FROM history_events ${clause(where)} ORDER BY at DESC, id DESC LIMIT ?`, [
					...binds,
					page.take + 1,
				]),
				(rows) =>
					pageOfRows("history_events", rows, page.take, eventOfRow, (event) =>
						timeCursor(event.at, event.id),
					),
			)
		},
		trace: (from: string, direction: TraceDirection, page) => {
			const where = ["found.problem IS NULL"]
			const binds: Array<Bind> = [from]
			const after = page.after === undefined ? undefined : readTraceCursor(page.after)
			if (after !== undefined) {
				where.push(
					"(chain.depth > ? OR (chain.depth = ? AND (found.at > ? OR (found.at = ? AND found.id > ?))))",
				)
				binds.push(after.depth, after.depth, after.at, after.at, after.id)
			}
			return Effect.flatMap(
				all(
					`${direction === "back" ? TRACE_BACK : TRACE_FORWARD}
					SELECT found.*, chain.depth AS depth FROM chain JOIN history_events AS found ON found.id = chain.id
					${clause(where)} ORDER BY chain.depth, found.at, found.id LIMIT ?`,
					[...binds, page.take + 1],
				),
				(rows) =>
					pageOfRows(
						"history_events",
						rows,
						page.take,
						(row): Option.Option<TraceStep> =>
							Option.flatMap(readDepth(row), ({ depth }) =>
								Option.map(eventOfRow(row), (event) => ({ depth, event })),
							),
						traceCursor,
					),
			)
		},
		record: (id) =>
			Effect.map(all("SELECT * FROM history_records WHERE record = ?", [id]), (rows) =>
				rows[0] === undefined ? Option.none() : recordOfRow(rows[0]),
			),
		records: (filter, page) => {
			const { where, binds } = recordWhere(filter)
			const column = filter.order === "created" ? "created" : "updated"
			const after = page.after === undefined ? undefined : readTimeCursor(page.after)
			if (after !== undefined) {
				where.push(`(${column} < ? OR (${column} = ? AND record < ?))`)
				binds.push(after.at, after.at, after.id)
			}
			return Effect.flatMap(
				all(
					`SELECT * FROM history_records ${clause(where)} ORDER BY ${column} DESC, record DESC LIMIT ?`,
					[...binds, page.take + 1],
				),
				(rows) =>
					pageOfRows("history_records", rows, page.take, recordOfRow, (record) =>
						timeCursor(column === "created" ? record.created : record.updated, record.record),
					),
			)
		},
		countRecords: (filter) => {
			const { where, binds } = recordWhere(filter)
			return Effect.map(
				all(`SELECT COUNT(*) AS total FROM history_records ${clause(where)}`, binds),
				(rows) =>
					Option.match(readTotal(rows[0]), { onNone: () => 0, onSome: ({ total }) => total }),
			)
		},
		reached: Effect.map(all(REACHED, SHARD_NAMES), (rows) =>
			Option.match(readTotal(rows[0]), { onNone: () => 0, onSome: ({ total }) => total }),
		),
	})

/** History's reader on its D1 database. */
const historyReaderD1 = Effect.gen(function* () {
	const db = yield* Effect.flatMap(HistoryDatabase, (history) => QueryDatabase(history))
	return historyReaderOver((sql, binds) =>
		run(
			db
				.prepare(sql)
				.bind(...binds)
				.all(),
		).pipe(Effect.map(({ results }) => results)),
	)
})

export const HistoryReaderD1 = Layer.effect(HistoryReader, historyReaderD1)

/**
 * Reads a member's pulse from History, the way the Pulse query does: for the
 * pulse room's pushes and a page's poll.
 */
export const readPulse = Effect.map(historyReaderD1, pulseOf).pipe(
	Effect.provide(Cloudflare.D1.QueryDatabaseBinding),
)
