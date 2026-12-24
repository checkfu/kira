import { Effect, Schema } from "effect"

// How much a workspace holds. One object keeps all of it in its own database, and the platform
// stops taking writes at 10 GB: said while there is still time to do something about it.

/** The most one workspace's database may hold, in bytes: past it, nothing more is saved. */
export const DATABASE_MOST = 10 * 1024 ** 3

/** From here it is said as a warning: half of the most. */
export const DATABASE_WARNS = DATABASE_MOST / 2

/**
 * From here a backup may not fit: one is built whole in the object's memory, which is 128 MB for
 * the rows and their text together.
 */
export const BACKUP_WARNS = 32 * 1024 ** 2

/** A backup of the whole workspace, kept in its bucket: when, and how large it is. */
export const BackupKept = Schema.Struct({ at: Schema.Int, bytes: Schema.Int })
export type BackupKept = typeof BackupKept.Type

export const WorkspaceSize = Schema.Struct({
	/** null where the database doesn't say */
	bytes: Schema.NullOr(Schema.Int),
	/** the last backup kept; null for none, and from a server before it was answered */
	backup: Schema.NullOr(BackupKept).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type WorkspaceSize = typeof WorkspaceSize.Type
