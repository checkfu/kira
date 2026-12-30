import { BackupKept } from "@kira/board/WorkspaceSize"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"

/**
 * How backing up goes: the last backup kept, and the tries since that have kept none. It is in the
 * object's key-value store, apart from the tables, so no backup holds it.
 */
const Going = Schema.Struct({
	last: Schema.NullOr(BackupKept),
	trying: Schema.NullOr(
		Schema.Struct({
			/** when the first of these tries began */
			since: Schema.Int,
			/** when the latest did */
			at: Schema.Int,
			/**
			 * how many failed; the latest is not among them until it ends. One that never ends went with
			 * its object: a deploy came meanwhile, or the workspace is too large to read in the time it has.
			 */
			failures: Schema.Int,
			ended: Schema.Boolean,
		}),
	),
})
export type Going = typeof Going.Type

/** What the record needs of the object's store. A `put` is on disk once it is done. */
interface RecordStore {
	/** what is stored, or none when there is nothing it can read */
	readonly get: Effect.Effect<Going | undefined>
	readonly put: (value: Going) => Effect.Effect<void>
}

export interface BackupRecord {
	readonly now: () => Going
	/** A backup is about to be read: written before it is, so a try that ends the object is known of after. */
	readonly began: (at: number) => Effect.Effect<void>
	readonly failed: Effect.Effect<void>
	readonly kept: (backup: Pick<BackupKept, "at" | "bytes">, copied: boolean) => Effect.Effect<void>
}

/** What was stored, read; undefined for nothing, or for a record this version can't read. */
export const readGoing = (stored: unknown): Going | undefined =>
	Option.getOrUndefined(Schema.decodeUnknownOption(Going)(stored))

/** The record as the store holds it; with none there it starts afresh, with a backup due at once. */
export const readBackupRecord = (store: RecordStore): Effect.Effect<BackupRecord> =>
	Effect.map(store.get, (stored) => {
		let going: Going = stored ?? { last: null, trying: null }
		const set = (next: Going) =>
			Effect.suspend(() => {
				going = next
				return store.put(next)
			})
		return {
			now: () => going,
			began: (at) =>
				Effect.suspend(() =>
					set({
						...going,
						trying: {
							since: going.trying?.since ?? at,
							at,
							failures: going.trying?.failures ?? 0,
							ended: false,
						},
					}),
				),
			failed: Effect.suspend(() =>
				going.trying === null
					? Effect.void
					: set({
							...going,
							trying: { ...going.trying, failures: going.trying.failures + 1, ended: true },
						}),
			),
			kept: ({ at, bytes }, copied) =>
				set({
					last: { at, bytes, secondAt: copied ? at : (going.last?.secondAt ?? null) },
					trying: null,
				}),
		}
	})
