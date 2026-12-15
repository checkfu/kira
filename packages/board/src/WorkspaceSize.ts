import { Schema } from "effect"

// How much a workspace holds. One object keeps all of it in its own database, and the platform
// stops taking writes at 10 GB: said while there is still time to do something about it.

/** The most one workspace's database may hold, in bytes: past it, nothing more is saved. */
export const DATABASE_MOST = 10 * 1024 ** 3

/** From here it is said as a warning: half of the most. */
export const DATABASE_WARNS = DATABASE_MOST / 2

export const WorkspaceSize = Schema.Struct({
	/** null where the database doesn't say */
	bytes: Schema.NullOr(Schema.Int),
})
export type WorkspaceSize = typeof WorkspaceSize.Type
