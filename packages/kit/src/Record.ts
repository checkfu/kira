import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Archived, Changed, NotAllowedHere, NotFound } from "./Refusal.ts"
import { CurrentStamp } from "./Stamp.ts"
import type { Stamp } from "./Stamp.ts"
import { TextReference } from "./Text.ts"

/**
 * The common part of every record. A record is one aggregate: this part and
 * its app's own, with one id, one stream and one version. It is Absent until
 * it is created, then Live, Archived (frozen), and at last Purged, when only
 * what says it was there is kept.
 *
 * Each type names these functions in full, in its own `decide`, `evolve`,
 * `invariants` and `transitions`: the verifier reads a rule where the type
 * names it, so a helper that added rules would hide them.
 */

/**
 * The fields every live or archived record has, for a type of record. Records
 * kept from before they had a type, a home or a count of changes read as this
 * type, with no home, changed at 0.
 */
export const common = <T extends string>(type: T) => ({
	/** The type of record: set when it is created, never changed (TypeNeverChanges). */
	type: Schema.Literal(type).pipe(Schema.withDecodingDefaultKey(Effect.succeed(type))),
	/** The record it lives in: none for a top record (TopsHaveNoHome). */
	home: Schema.Null.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	title: TextReference,
	description: TextReference,
	/** The version of the record's stream at its last event: what unlessChangedSince is held to. */
	changedAt: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})

/** What a purged record keeps: that it was there, of what type, and when it last changed. */
export const kept = <T extends string>(type: T) => {
	const { home, changedAt } = common(type)
	return { type: common(type).type, home, changedAt }
}

/** A record at any stage: the common part each stage has. */
export type Stage =
	| { readonly _tag: "Absent" }
	| {
			readonly _tag: "Live" | "Archived"
			readonly type: string
			readonly home: null
			readonly title: string
			readonly description: string
			readonly changedAt: number
	  }
	| {
			readonly _tag: "Purged"
			readonly type: string
			readonly home: null
			readonly changedAt: number
	  }

type LiveOf<S> = Extract<S, { readonly _tag: "Live" }>
type ArchivedOf<S> = Extract<S, { readonly _tag: "Archived" }>

/** Where an event sits in its record's stream. */
interface At {
	readonly seq: number
}

export const isLive = <S extends Stage>(record: S): record is LiveOf<S> => record._tag === "Live"

export const isArchived = <S extends Stage>(record: S): record is ArchivedOf<S> =>
	record._tag === "Archived"

/** The record, if an edit may change it: it exists and is neither archived nor purged (ArchivedIsFrozen). */
export const liveOr = <S extends Stage>(record: S): LiveOf<S> | NotFound | Archived =>
	isLive(record) ? record : record._tag === "Absent" ? new NotFound() : new Archived()

// decide

/** Rename a live record whose title is still `was`. The same title again changes nothing. */
export const rename = <E>(
	record: Stage,
	was: string,
	to: string,
	renamed: (from: string, stamp: Stamp) => E,
) =>
	Effect.gen(function* () {
		if (record._tag === "Absent") {
			return yield* new NotFound()
		}
		if (record._tag !== "Live") {
			return yield* new Archived()
		}
		if (record.title !== was) {
			return yield* new Changed({ found: record.title })
		}
		const stamp = yield* CurrentStamp
		return record.title === to ? [] : [renamed(record.title, stamp)]
	})

/** Describe a live record whose description is still `was`. The same description again changes nothing. */
export const describe = <E>(
	record: Stage,
	was: string,
	to: string,
	described: (from: string, stamp: Stamp) => E,
) =>
	Effect.gen(function* () {
		if (record._tag === "Absent") {
			return yield* new NotFound()
		}
		if (record._tag !== "Live") {
			return yield* new Archived()
		}
		if (record.description !== was) {
			return yield* new Changed({ found: record.description })
		}
		const stamp = yield* CurrentStamp
		return record.description === to ? [] : [described(record.description, stamp)]
	})

/**
 * Whether the record changed after `unlessChangedSince`, a version of its
 * stream: by the version it holds, or by its stream's (`version`, the
 * decision's), which a record kept from before it counted its changes still has.
 */
const changedSince = (changedAt: number, version: number, unlessChangedSince: number | undefined) =>
	unlessChangedSince !== undefined &&
	(changedAt > unlessChangedSince || version > unlessChangedSince)

/** Archive a live record, unless it changed since the version given. Sent again, it changes nothing. */
export const archive = <E>(
	record: Stage,
	unlessChangedSince: number | undefined,
	version: number,
	archived: (stamp: Stamp) => E,
) =>
	Effect.gen(function* () {
		if (record._tag === "Absent") {
			return yield* new NotFound()
		}
		if (record._tag === "Purged") {
			return yield* new Archived()
		}
		if (record._tag === "Archived") {
			return []
		}
		if (changedSince(record.changedAt, version, unlessChangedSince)) {
			return yield* new Changed({ found: null })
		}
		const stamp = yield* CurrentStamp
		return [archived(stamp)]
	})

/** Restore an archived record, unless it changed since the version given. Sent again, it changes nothing. */
export const restore = <E>(
	record: Stage,
	unlessChangedSince: number | undefined,
	version: number,
	restored: (stamp: Stamp) => E,
) =>
	Effect.gen(function* () {
		if (record._tag === "Absent") {
			return yield* new NotFound()
		}
		if (record._tag === "Purged") {
			return yield* new Archived()
		}
		if (record._tag === "Live") {
			return []
		}
		if (changedSince(record.changedAt, version, unlessChangedSince)) {
			return yield* new Changed({ found: null })
		}
		const stamp = yield* CurrentStamp
		return [restored(stamp)]
	})

/** Purge an archived record: only that it was there is kept. A live one is archived first. Sent again, it changes nothing. */
export const purge = <E>(record: Stage, purged: (stamp: Stamp) => E) =>
	Effect.gen(function* () {
		if (record._tag === "Absent") {
			return yield* new NotFound()
		}
		if (record._tag === "Purged") {
			return []
		}
		if (record._tag === "Live") {
			return yield* new NotAllowedHere()
		}
		const stamp = yield* CurrentStamp
		return [purged(stamp)]
	})

// evolve

/** A record created: live, of its type, with no home, changed at its first event. */
export const created = <T extends string, F extends object>(type: T, fields: F, at: At) => ({
	_tag: "Live" as const,
	type,
	home: null,
	...fields,
	changedAt: at.seq,
})

/** A live record with some of its fields changed. Any other stage stays as it was. */
export const edited = <S extends Stage>(record: S, change: Partial<LiveOf<S>>, at: At): S =>
	isLive(record) ? { ...record, ...change, changedAt: at.seq } : record

/** A live record archived, with every field kept. */
export const archived = <S extends Stage>(record: S, at: At) => {
	if (!isLive(record)) {
		return record
	}
	const { _tag, ...fields } = record
	return { ...fields, _tag: "Archived" as const, changedAt: at.seq }
}

/** An archived record live again, with every field kept. */
export const restored = <S extends Stage>(record: S, at: At) => {
	if (!isArchived(record)) {
		return record
	}
	const { _tag, ...fields } = record
	return { ...fields, _tag: "Live" as const, changedAt: at.seq }
}

/** An archived record purged: only its type, its home and when it changed are kept. */
export const purged = <S extends Stage, T extends string>(record: S, type: T, at: At) =>
	record._tag === "Archived"
		? { _tag: "Purged" as const, type, home: null, changedAt: at.seq }
		: record

// rules

/** One step of a record, as a transition is given it. */
export interface Step {
	readonly before: Stage
	readonly after: Stage
	readonly command: { readonly _tag: string; readonly unlessChangedSince?: number | undefined }
	readonly events: ReadonlyArray<unknown>
}

/** The commands of a type that move a record between stages. A type that cannot be purged yet has no purge. */
export interface Lifecycle {
	readonly archive: string
	readonly restore: string
	readonly purge?: string
}

/** A record that exists never goes back to absent (NothingIsLost). */
export const nothingIsLost = ({ before, after }: Step) =>
	before._tag === "Absent" || after._tag !== "Absent"

/** A record's type is the one it was created with (TypeNeverChanges). */
export const typeNeverChanges = ({ before, after }: Step) =>
	before._tag === "Absent" || after._tag === "Absent" || before.type === after.type

/** A top record has no home (TopsHaveNoHome). */
export const topsHaveNoHome = (record: Stage) => record._tag === "Absent" || record.home === null

/**
 * A record moves only Absent to Live, Live to Archived by archiving, Archived
 * to Live by restoring and Archived to Purged by purging (FollowsLifecycle).
 */
export const followsLifecycle = ({ before, after, command }: Step, lifecycle: Lifecycle) =>
	before._tag === after._tag ||
	(before._tag === "Absent" && after._tag === "Live") ||
	(before._tag === "Live" && after._tag === "Archived" && command._tag === lifecycle.archive) ||
	(before._tag === "Archived" && after._tag === "Live" && command._tag === lifecycle.restore) ||
	(before._tag === "Archived" && after._tag === "Purged" && command._tag === lifecycle.purge)

/** Nothing changes an archived record but restoring or purging it, and nothing a purged one (ArchivedIsFrozen). */
export const archivedIsFrozen = ({ before, command, events }: Step, lifecycle: Lifecycle) =>
	events.length === 0 ||
	before._tag === "Absent" ||
	before._tag === "Live" ||
	(before._tag === "Archived" &&
		(command._tag === lifecycle.restore || command._tag === lifecycle.purge))

/** A command that names a version writes nothing to a record changed after it (UnlessChangedSinceGuards). */
export const unlessChangedSinceGuards = ({ before, command, events }: Step) =>
	events.length === 0 ||
	before._tag === "Absent" ||
	command.unlessChangedSince === undefined ||
	before.changedAt <= command.unlessChangedSince
