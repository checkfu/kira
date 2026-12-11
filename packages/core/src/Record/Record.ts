import * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import type { HistoryRecord } from "../History/HistoryRow.ts"
import { projectOfRecord } from "../History/HistoryReader.ts"
import type { Page, PageRequest } from "../History/HistoryReader.ts"
import { ProjectId } from "../Project/Project.id.ts"

/**
 * Any record as lists and the live card read it: the part every record has,
 * and its own part. Every app maps its record onto it through a RecordSource.
 */

/** Where a status stands, whatever app's status it is. */
export const StatusGroup = Schema.Literals([
	"triage",
	"backlog",
	"unstarted",
	"started",
	"completed",
	"canceled",
])
export type StatusGroup = typeof StatusGroup.Type

/** Where a record is in its life: live, archived, or purged (History knows it, its app no longer does). */
export const Stage = Schema.Literals(["live", "archived", "purged"])
export type Stage = typeof Stage.Type

/** A value of a record's own part: an id, a choice, a number. Never text. */
export const OwnValue = Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null])
export type OwnValue = typeof OwnValue.Type

/**
 * One record as a list shows it. Every cell that names another record or a
 * person holds its id; the title is opened when read, so a renamed record
 * shows its new title.
 */
export const RecordRow = Schema.Struct({
	id: Schema.String,
	type: Schema.String,
	/** Its title, opened now; null for a record whose type has none, or one purged. */
	title: Schema.NullOr(Schema.String),
	stage: Stage,
	status: Schema.NullOr(Schema.String),
	statusGroup: Schema.NullOr(StatusGroup),
	assignee: Schema.NullOr(Email),
	/** The agent the work is handed to. No record has one yet. */
	delegate: Schema.NullOr(Schema.String),
	project: Schema.NullOr(ProjectId),
	/** When it began and when it last changed, in milliseconds. */
	created: Schema.Finite,
	updated: Schema.Finite,
	/** Its own fields, by name: what its app keeps beyond the common part. */
	own: Schema.Record(Schema.String, OwnValue),
})
export type RecordRow = typeof RecordRow.Type

/** How a list of records is sorted. `newest`: by when they began. `updated`: by their last change. `board`: by status group, then the app's own order. */
export const RecordSort = Schema.Literals(["newest", "updated", "board"])
export type RecordSort = typeof RecordSort.Type

/** Which records a list wants: one shape for screens and the door. Every part given must hold. */
export const RecordFilter = {
	/** The record type, such as Task or Project. */
	type: Schema.String,
	/** Under this record, at any level. */
	home: Schema.optional(Schema.String),
	/** In this project (its project of record), or null for none. */
	project: Schema.optional(Schema.NullOr(ProjectId)),
	/** Assigned to this person, or null for nobody. */
	assignee: Schema.optional(Schema.NullOr(Email)),
	/** Handed to this agent, or null for none. */
	delegate: Schema.optional(Schema.NullOr(Schema.String)),
	/** Any of these status groups. */
	statusGroups: Schema.optional(Schema.Array(StatusGroup)),
	/** Any of these stages. Leave it out for live records only. */
	stages: Schema.optional(Schema.Array(Stage)),
	/** Only records an event from outside touched (true), or only those none did (false). */
	outside: Schema.optional(Schema.Boolean),
}
const RecordFilterStruct = Schema.Struct(RecordFilter)
export type RecordFilter = typeof RecordFilterStruct.Type

/** Whether a row holds to the filter's own parts: those its app answers, not History. */
export const matchesOwn = (row: RecordRow, filter: RecordFilter) =>
	(filter.stages ?? ["live"]).includes(row.stage) &&
	(filter.assignee === undefined || row.assignee === filter.assignee) &&
	(filter.delegate === undefined || row.delegate === filter.delegate) &&
	(filter.statusGroups === undefined ||
		(row.statusGroup !== null && filter.statusGroups.includes(row.statusGroup))) &&
	(filter.project === undefined || row.project === filter.project)

/** A text a record keeps, as the vault seals it: what the live card opens the body's head from. */
export interface TextName {
	readonly subject: string
	readonly box: string
}

/** One record as its app keeps it now: its row, the number of its last event, and its body. */
export interface OwnRecord {
	readonly row: RecordRow
	readonly version: number
	readonly body: TextName | null
}

/**
 * How an app answers for its records: it reads its own tables. Each app
 * gives one per record type; the model gathers them into RecordSources.
 */
export interface RecordSource {
	readonly type: string
	/** The sorts `find` can answer. Others are answered through History. */
	readonly sorts: ReadonlyArray<RecordSort>
	readonly read: (id: string) => Effect.Effect<Option.Option<OwnRecord>>
	/** These records' rows, those it has, in any order. */
	readonly readMany: (ids: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<RecordRow>>
	/** Records by every part of the filter but `home` and `outside`, in a sort it names. */
	readonly find: (
		filter: RecordFilter,
		sort: RecordSort,
		page: PageRequest,
	) => Effect.Effect<Page<RecordRow>>
	/** How many records `find` would list. */
	readonly count: (filter: RecordFilter) => Effect.Effect<number>
}

/** Every app's record sources, by record type. */
export class RecordSources extends Context.Service<
	RecordSources,
	ReadonlyMap<string, RecordSource>
>()("Core/RecordSources") {}

const decodeProject = Schema.decodeUnknownOption(ProjectId)

/** A record History knows and no app answers for: its common part from History alone. */
export const rowOfHistory = (record: HistoryRecord, stage: Stage): RecordRow => ({
	id: record.record,
	type: record.type,
	title: null,
	stage,
	status: null,
	statusGroup: null,
	assignee: null,
	delegate: null,
	project: Option.getOrNull(decodeProject(projectOfRecord(record))),
	created: record.created,
	updated: record.updated,
	own: {},
})
