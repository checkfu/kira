import type * as Domain from "@alchemy.run/domain"
import type { Opposite } from "@kira/kit/Opposite"
import { Stamp } from "@kira/kit/Stamp"
import { digestIn } from "@kira/kit/Text"
import type * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import { ProjectId } from "../Project/Project.id.ts"

/**
 * History's rows (spec §5 Reading): one row per event, and one current row per
 * record. Both are keyed so a repeat changes nothing, and a records row moves
 * only for a higher event number (HistoryRowsOnlyMoveForward).
 */

/** The version History's rows are folded at. Bump it when a row changes: a replay rewrites every row. */
export const HISTORY_VERSION = 0

/**
 * One event, as History keeps it. A row History could not record keeps only
 * where the event sits and why (`problem`); every other field is null.
 */
export const HistoryEvent = Schema.Struct({
	/** The event's id: its stream and number, such as `Task/task_1:2`. What causes and undos name. */
	id: Schema.String,
	record: Schema.String,
	/** The event number: its place in the record's stream, from 1. */
	seq: Schema.Int,
	/** The record's type: its aggregate. */
	type: Schema.String,
	name: Schema.String,
	/** The commit time, in milliseconds. */
	at: Schema.Finite,
	/** The shard that recorded it, and its place in that shard's input. */
	shard: Schema.String,
	position: Schema.Int,
	version: Schema.Int,
	stamp: Schema.NullOr(Stamp),
	/** The run the event was made in, or else its session. */
	topJob: Schema.NullOr(Schema.String),
	/** The command that undoes it, or `cannot: why`. */
	opposite: Schema.NullOr(Schema.String),
	/** From, to and text references as JSON. Never text. */
	payload: Schema.NullOr(Schema.String),
	/** Why History could not record the event; null when it did. */
	problem: Schema.NullOr(Schema.String),
})
export type HistoryEvent = typeof HistoryEvent.Type

/** One record's current row. Each column moves only for a higher event number. */
export const HistoryRecord = Schema.Struct({
	record: Schema.String,
	type: Schema.String,
	/** The record at the top of its chain. Every record is its own top until homes land. */
	top: Schema.String,
	/** The highest event number folded, the event's name and time. */
	seq: Schema.Int,
	event: Schema.String,
	updated: Schema.Finite,
	/** The lowest event number folded, and its time. */
	createdSeq: Schema.Int,
	created: Schema.Finite,
	/** The record's own project field (read only on a top's row), and the event number that set it (0: none yet). */
	project: Schema.NullOr(Schema.String),
	projectSeq: Schema.Int,
	/** The project of its top, filled by the project-of-record reaction. History never writes it. */
	projectOfRecord: Schema.NullOr(Schema.String),
	version: Schema.Int,
})
export type HistoryRecord = typeof HistoryRecord.Type

/** What one event writes: its row, and the record's row (none when it could not be recorded). */
export interface HistoryWrite {
	readonly event: HistoryEvent
	readonly record: HistoryRecord | undefined
}

/** One input as the History projection is given it, whatever its source. */
export interface HistoryInput {
	readonly key: string
	readonly event: AnyEvent
	readonly envelope: {
		readonly id: string
		readonly stream: string
		readonly seq: number
		readonly at: DateTime.Utc
	}
	readonly position: number
}

/** An event's opposite, as History reads it: any event's. */
export type AnyOpposite = Opposite<AnyEvent>

/** What History needs to know of the model's events, worked out once from the model. */
export interface HistoryPlan {
	/** Each event's opposite, by tag. */
	readonly opposites: Readonly<Record<string, AnyOpposite>>
	/** The field that names the record's project, by event tag, for events that set it. */
	readonly projectFields: ReadonlyMap<string, string>
}

const schemaFieldsOf = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.PropertySignature> => {
	switch (ast._tag) {
		case "Objects":
			return ast.propertySignatures
		case "Declaration":
			return ast.typeParameters.flatMap(schemaFieldsOf)
		default:
			return []
	}
}

const isProject = (ast: SchemaAST.AST): boolean =>
	ast === ProjectId.ast || (ast._tag === "Union" && ast.types.some(isProject))

/**
 * The field of an event that names its record's project: `to` when the event
 * moves the record between projects, or the one project field it carries.
 */
export const projectFieldOf = (event: Domain.Event.Any): string | undefined => {
	const named = schemaFieldsOf(event.ast)
		.filter((field) => isProject(field.type))
		.map((field) => String(field.name))
	return named.includes("to") ? "to" : named.find((name) => name !== "from")
}

/** History's plan for a model's aggregates and their opposites. */
export const historyPlanOf = (
	aggregates: ReadonlyArray<Domain.Aggregate.Any>,
	opposites: Readonly<Record<string, AnyOpposite>>,
): HistoryPlan => {
	const projectFields = new Map<string, string>()
	for (const aggregate of aggregates) {
		for (const event of aggregate.definition.events) {
			const field = projectFieldOf(event)
			if (field !== undefined) {
				projectFields.set(event.tag, field)
			}
		}
	}
	return { opposites, projectFields }
}

const isSealed = (value: unknown): value is { readonly subject: string; readonly box: string } =>
	typeof value === "object" &&
	value !== null &&
	Object.keys(value).length === 2 &&
	"subject" in value &&
	"box" in value &&
	typeof value.box === "string"

/** A text reference: the sealed box's id, or null for a box that is not one (it would hold text). */
const referenceOf = (box: string) => (digestIn(box) === undefined ? null : box)

/** A value the payload keeps: an id, a choice, a number, a text's reference. Never text. */
export type PayloadValue = string | number | boolean | null

/** A from or to value as the payload keeps it: plain values, a text's reference, never text. */
const valueOf = (value: unknown): PayloadValue => {
	if (isSealed(value)) {
		return referenceOf(value.box)
	}
	return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
		? value
		: null
}

/** An event's fields by name, read without trusting their types. */
const fieldsOf = (event: AnyEvent): ReadonlyMap<string, unknown> =>
	new Map<string, unknown>(Object.entries(event))

/** An event of any record, as History reads it. */
export interface AnyEvent {
	readonly _tag: string
}

/** The payload of an event: its from and to, and the references of the texts it names. */
export const payloadOf = (event: AnyEvent): string => {
	const fields = fieldsOf(event)
	const texts = Object.fromEntries(
		[...fields].flatMap(([field, value]) =>
			field !== "from" && field !== "to" && isSealed(value)
				? [[field, referenceOf(value.box)] as const]
				: [],
		),
	)
	return JSON.stringify({
		...(fields.has("from") ? { from: valueOf(fields.get("from")) } : {}),
		...(fields.has("to") ? { to: valueOf(fields.get("to")) } : {}),
		...(Object.keys(texts).length > 0 ? { texts } : {}),
	})
}

const isStamp = Schema.is(Stamp)

/** Why an event cannot be recorded. Its message lands in the "could not record" row. */
export class CannotRecord extends Error {}

const where = (input: HistoryInput) => {
	const { envelope } = input
	return {
		id: `${envelope.stream}:${envelope.seq}`,
		record: envelope.id,
		seq: envelope.seq,
		type: envelope.stream.slice(0, Math.max(0, envelope.stream.indexOf("/"))),
		name: input.event._tag,
		at: envelope.at.epochMilliseconds,
		shard: input.key,
		position: input.position,
	}
}

/**
 * What one event writes to History. Throws CannotRecord (or whatever its
 * opposite throws) for an event History cannot record.
 */
export const historyWriteOf = (
	input: HistoryInput,
	plan: HistoryPlan,
	version: number,
): HistoryWrite => {
	const at = where(input)
	const event = input.event
	const fields = fieldsOf(event)
	const stamp = fields.get("stamp")
	if (!isStamp(stamp)) {
		throw new CannotRecord(`${at.name} has no stamp`)
	}
	const opposite = plan.opposites[at.name]
	if (opposite === undefined) {
		throw new CannotRecord(`${at.name} names no opposite`)
	}
	const projectField = plan.projectFields.get(at.name)
	const project = projectField === undefined ? undefined : fields.get(projectField)
	if (project !== undefined && project !== null && typeof project !== "string") {
		throw new CannotRecord(`${at.name}.${projectField} is not a project`)
	}
	return {
		event: {
			...at,
			version,
			stamp,
			topJob: stamp.run ?? stamp.session,
			opposite:
				opposite._tag === "UndoneBy"
					? opposite.undo(event, at.record)._tag
					: `cannot: ${opposite.why}`,
			payload: payloadOf(event),
			problem: null,
		},
		record: {
			record: at.record,
			type: at.type,
			top: at.record,
			seq: at.seq,
			event: at.name,
			updated: at.at,
			createdSeq: at.seq,
			created: at.at,
			project: project ?? null,
			projectSeq: project === undefined ? 0 : at.seq,
			projectOfRecord: null,
			version,
		},
	}
}

/** The "could not record" row of an event: where it sits, and why. */
export const notRecorded = (
	input: HistoryInput,
	version: number,
	problem: string,
): HistoryWrite => ({
	event: {
		...where(input),
		version,
		stamp: null,
		topJob: null,
		opposite: null,
		payload: null,
		problem,
	},
	record: undefined,
})

/**
 * The event row after a write: a recorded row stays, unless a newer version
 * records it again; a "could not record" row gives way to a recorded one.
 */
export const mergeEvent = (
	was: HistoryEvent | undefined,
	write: HistoryEvent,
): HistoryEvent | undefined => {
	if (was === undefined) {
		return write
	}
	if (write.problem !== null) {
		return was
	}
	return was.problem !== null || write.version > was.version ? write : was
}

/**
 * The record row after a write. Each part moves only for a higher event
 * number, or the same one folded by a newer version, so repeats and
 * reordering leave it as the events in order would (HistoryRowsOnlyMoveForward).
 * Every comparison reads the row as it was. The project of record is never
 * written here.
 */
export const mergeRecord = (
	was: HistoryRecord | undefined,
	write: HistoryRecord,
): HistoryRecord => {
	if (was === undefined) {
		return write
	}
	const newer = write.version > was.version
	const moves = write.seq > was.seq || (write.seq === was.seq && newer)
	const created =
		write.createdSeq < was.createdSeq || (write.createdSeq === was.createdSeq && newer)
	const project =
		write.projectSeq > was.projectSeq ||
		(write.projectSeq > 0 && write.projectSeq === was.projectSeq && newer)
	return {
		record: was.record,
		type: moves ? write.type : was.type,
		top: moves ? write.top : was.top,
		seq: moves ? write.seq : was.seq,
		event: moves ? write.event : was.event,
		updated: moves ? write.updated : was.updated,
		createdSeq: created ? write.createdSeq : was.createdSeq,
		created: created ? write.created : was.created,
		project: project ? write.project : was.project,
		projectSeq: project ? write.projectSeq : was.projectSeq,
		projectOfRecord: was.projectOfRecord,
		version: moves ? write.version : was.version,
	}
}
