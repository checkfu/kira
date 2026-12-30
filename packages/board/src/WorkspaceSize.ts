import { Effect, Schema } from "effect"
import { FileCopies } from "./BlobCopies.ts"

// How much a workspace holds. One object keeps all of it in its own database, and the platform
// stops taking writes at 10 GB: said while there is still time to do something about it.

/** The most one workspace's database may hold, in bytes: past it, nothing more is saved. */
export const DATABASE_MOST = 10 * 1024 ** 3

/** From here it is said as a warning: half of the most. */
export const DATABASE_WARNS = DATABASE_MOST / 2

/** A backup of the whole workspace, kept in its bucket: when, and how large it is. */
export const BackupKept = Schema.Struct({
	at: Schema.Int,
	bytes: Schema.Int,
	/** The newest backup confirmed copied to the second bucket. Null if none, absent in older records. */
	secondAt: Schema.optionalKey(Schema.NullOr(Schema.Int)),
})
export type BackupKept = typeof BackupKept.Type

export const WorkspaceSize = Schema.Struct({
	/** null where the database doesn't say */
	bytes: Schema.NullOr(Schema.Int),
	/** the last backup kept; null for none, and from a server before it was answered */
	backup: Schema.NullOr(BackupKept).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** how many files are in both buckets; null from a server before there were two */
	files: Schema.NullOr(FileCopies).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type WorkspaceSize = typeof WorkspaceSize.Type
