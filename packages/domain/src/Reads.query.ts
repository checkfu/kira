import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { EventRow, EventsInput, readEvents } from "../../core/src/History/Events.read.ts"
import { readPulse } from "../../core/src/History/Pulse.read.ts"
import { readTrace, TraceInput, TraceStepRow } from "../../core/src/History/Trace.read.ts"
import { Membership } from "../../core/src/Person/Membership.middleware.ts"
import { ProjectCards } from "../../core/src/Project/ProjectCards.projection.ts"
import { ProjectRecords } from "../../core/src/Project/ProjectRecords.ts"
import { Pulse as PulseRow } from "../../core/src/Pulse.ts"
import { RecordFilter, RecordRow, RecordSources } from "../../core/src/Record/Record.ts"
import {
	readRecordCard,
	RecordCardInput,
	RecordCardRow,
} from "../../core/src/Record/RecordCard.read.ts"
import { readRecords, RecordCountRow, RecordsInput } from "../../core/src/Record/Records.read.ts"
import { Session } from "../../core/src/Session.middleware.ts"
import { TaskCards } from "../../tasks/src/TaskCards.projection.ts"
import { TaskRecords } from "../../tasks/src/TaskRecords.ts"
import { History } from "./History.projection.ts"

/**
 * The reads every app shares (spec §5 Reading): one input shape each, for
 * screens and the door. Their shapes and handlers are the core's; they are
 * declared here, beside the model, so each can wait on History and the card
 * tables it reads when a caller passes a write's receipt. Every record is
 * visible to every active person today; the check comes with audiences.
 */

/** What the record reads answer from: History and the card tables. */
const RECORD_READS = [History, TaskCards, ProjectCards] as const

const PAGES = { take: { default: 50, max: 200 } }

/** One record, live, by its id: null for a record nobody knows. */
export class RecordCard extends Domain.Query("RecordCard", {
	input: RecordCardInput,
	success: Schema.NullOr(RecordCardRow),
	waitsFor: RECORD_READS,
	middleware: [Session, Membership],
}) {}

/**
 * Records of one type: under a home (at any level), in a project, assigned
 * or handed to someone, in a status group or stage, touched from outside; in
 * a sort.
 */
export class Records extends Domain.Query("Records", {
	input: RecordsInput,
	success: RecordRow,
	paged: true,
	waitsFor: RECORD_READS,
	middleware: [Session, Membership],
}) {}

/** How many records the same filter finds: Records, just counted. */
export class RecordCount extends Domain.Query("RecordCount", {
	input: RecordFilter,
	success: RecordCountRow,
	waitsFor: RECORD_READS,
	middleware: [Session, Membership],
}) {}

/** Events, newest first, a page at a time, each with its opposite and what undid it. */
export class Events extends Domain.Query("Events", {
	input: EventsInput,
	success: EventRow,
	paged: true,
	waitsFor: [History],
	middleware: [Session, Membership],
}) {}

/** From one event, following cause, back or forward. */
export class Trace extends Domain.Query("Trace", {
	input: TraceInput,
	success: TraceStepRow,
	paged: true,
	waitsFor: [History],
	middleware: [Session, Membership],
}) {}

/** The asking member's pulse: what a page asks while its socket to the pulse room is down. */
export class Pulse extends Domain.Query("Pulse", {
	input: {},
	success: PulseRow,
	waitsFor: [History],
	middleware: [Session, Membership],
}) {}

/** Every app's records, by type: what RecordCard and Records read beside History. */
const RecordSourcesLive = Layer.effect(
	RecordSources,
	Effect.map(
		Effect.all([TaskRecords, ProjectRecords]),
		(sources) => new Map(sources.map((source) => [source.type, source] as const)),
	),
)

/** Every shared read's handler. */
export const ReadsLive = Layer.mergeAll(
	RecordCard.toLayer(readRecordCard),
	Records.toLayer(
		Effect.map(readRecords, (records) =>
			Effect.fn(function* ({ sort, ...filter }, page) {
				return yield* records.find(filter, sort ?? "newest", page)
			}),
		),
		PAGES,
	),
	RecordCount.toLayer(
		Effect.map(readRecords, (records) =>
			Effect.fn(function* (filter) {
				return { count: yield* records.count(filter) }
			}),
		),
	),
	Events.toLayer(readEvents, PAGES),
	Trace.toLayer(readTrace, PAGES),
	Pulse.toLayer(readPulse),
).pipe(Layer.provide(RecordSourcesLive))
