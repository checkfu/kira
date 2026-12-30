import { Schema } from "effect"
import type { Sql } from "./Sql.ts"
import { any, rows } from "./Sql.ts"

/**
 * Whether each file's bytes are in both buckets: the one they are read from, and a second that is
 * there for when the first is lost. A trigger puts every file here, a minute after it is attached
 * and at once as a backup is restored, so what is not yet looked at is a row and never a guess. The server
 * (FileCopies.ts) moves the bytes and says here what it found.
 */

const HOUR = 3_600_000
/** When one is looked at again: what neither bucket has may be put back by whoever deploys kira. */
const AGAIN = { missing: 24 * HOUR, failed: HOUR } as const

/** What came of looking: in both buckets, in neither, or not to be told now. */
type BlobFound = "kept" | keyof typeof AGAIN
type WhichFiles = "seed" | "workspace"

const Wanted = Schema.Struct({
	blob: Schema.String,
	kind: Schema.String,
	size: Schema.Int,
	digest: Schema.String,
})
export type Wanted = typeof Wanted.Type

export const FileCopies = Schema.Struct({
	kept: Schema.Int,
	/** not looked at yet, or a bucket did not answer */
	waiting: Schema.Int,
	/** in neither bucket, or not the bytes they were */
	missing: Schema.Int,
})
export type FileCopies = typeof FileCopies.Type

const Blob = Schema.Struct({ blob: Schema.String })
const Due = Schema.Struct({ due: Schema.NullOr(Schema.Int) })
const Lost = Schema.Struct({ id: Schema.String, name: Schema.String, blob: Schema.String })
const Counted = Schema.Struct({ state: Schema.String, count: Schema.Int })

/** Remember how to verify a backup's pending attachments even if their last file is purged. */
export const holdPendingFiles = (sql: Sql): void =>
	sql.run(`INSERT OR IGNORE INTO backup_files_waiting (blob, kind, size, digest)
		SELECT f.blob, f.kind, f.size, f.digest FROM blob_copies c
		JOIN files f ON f.id = (SELECT min(id) FROM files WHERE blob = c.blob)
		WHERE c.due IS NOT NULL`)

const pendingCopies = (sql: Sql) => {
	// A manual backup may expire a file while its bytes are still on their way to the second bucket.
	const checking = new Set<string>()
	const due = (now: number, take: number): ReadonlyArray<Wanted> =>
		rows(
			sql,
			Wanted,
			// a copy's file has the first's bytes: either says what they are
			`SELECT c.blob, COALESCE(f.kind, b.kind) AS kind, COALESCE(f.size, b.size) AS size,
				COALESCE(f.digest, b.digest) AS digest FROM blob_copies c
			LEFT JOIN files f ON f.id = (SELECT min(id) FROM files WHERE blob = c.blob)
			LEFT JOIN backup_files_waiting b ON b.blob = c.blob
			WHERE c.due <= ? ORDER BY c.due LIMIT ?`,
			now,
			take,
		)

	return {
		due,
		start: (now: number, take: number) => {
			const files = due(now, take).filter(({ blob }) => !checking.has(blob))
			for (const file of files) {
				checking.add(file.blob)
			}
			return {
				files,
				close: () => {
					for (const file of files) {
						checking.delete(file.blob)
					}
				},
			}
		},
		/**
		 * The purged files whose bytes no kept backup can name, `oldest` being when the oldest of them was
		 * left. One purged since the last call is counted from now, which is never too early.
		 */
		unnamed: (oldest: number, now: number): ReadonlyArray<string> =>
			sql.atomically(() => {
				sql.run("UPDATE blob_copies SET gone_at = ? WHERE state = 'gone' AND gone_at IS NULL", now)
				const expired = rows(
					sql,
					Blob,
					"SELECT blob FROM blob_copies WHERE state = 'gone' AND gone_at < ? LIMIT 1000",
					oldest,
				).flatMap(({ blob }) => (checking.has(blob) ? [] : [blob]))
				if (expired.length > 0) {
					// Stop new checks before the server waits for the second bucket to delete the bytes.
					sql.run(
						"UPDATE blob_copies SET due = NULL WHERE blob IN (SELECT value FROM json_each(?))",
						JSON.stringify(expired),
					)
				}
				return expired
			}),
		/** Their copies are deleted. */
		dropped: (blobs: ReadonlyArray<string>): void =>
			sql.atomically(() => {
				const keys = JSON.stringify(blobs)
				sql.run(
					"DELETE FROM backup_files_waiting WHERE blob IN (SELECT value FROM json_each(?))",
					keys,
				)
				sql.run("DELETE FROM blob_copies WHERE blob IN (SELECT value FROM json_each(?))", keys)
			}),
	}
}

const counts = (sql: Sql, query: string) => {
	const of = new Map(rows(sql, Counted, query).map(({ state, count }) => [state, count]))
	const has = (state: string) => of.get(state) ?? 0
	return {
		kept: has("kept"),
		waiting: has("new") + has("failed"),
		missing: has("missing"),
		gone: has("gone"),
	}
}

export const makeBlobCopies = (sql: Sql) => ({
	...pendingCopies(sql),
	/** When the next file is to be looked at; null while none is. */
	nextDue: (): number | null =>
		rows(sql, Due, "SELECT min(due) AS due FROM blob_copies WHERE due IS NOT NULL")[0]?.due ?? null,
	/** A purged file stays out of workspace counts even while its backup is retried. */
	found: (blob: string, state: BlobFound, now: number): void =>
		sql.atomically(() => {
			sql.run(
				`UPDATE blob_copies SET state = CASE WHEN state = 'gone' THEN state ELSE ? END,
					due = ? WHERE blob = ? AND due IS NOT NULL`,
				state,
				state === "kept" ? null : now + AGAIN[state],
				blob,
			)
			if (state === "kept") {
				sql.run("DELETE FROM backup_files_waiting WHERE blob = ?", blob)
			}
		}),
	/** A bucket was lost and another took its place: every file is looked at again. */
	again: (now: number): void =>
		sql.atomically(() => {
			sql.run("UPDATE blob_copies SET state = 'new', due = ? WHERE state <> 'gone'", now)
			holdPendingFiles(sql)
		}),
	/** Taken inside the seed transaction. The workspace may change before the first alarm. */
	rememberSeed: (): void => {
		sql.run("DELETE FROM restore_files")
		sql.run(`INSERT INTO restore_files (id, blob, name)
			SELECT id, blob, name FROM files WHERE home IS NOT NULL`)
	},
	forgetSeed: (): void => sql.run("DELETE FROM restore_files"),
	lost: (which: WhichFiles = "workspace") =>
		rows(
			sql,
			Lost,
			which === "seed"
				? `SELECT f.id, f.name, f.blob FROM restore_files f LEFT JOIN blob_copies c ON c.blob = f.blob
					WHERE c.state IS NULL OR c.state IN ('gone', 'missing') ORDER BY f.name, f.id`
				: `SELECT f.id, f.name, f.blob FROM blob_copies c JOIN files f ON f.blob = c.blob
					WHERE c.state = 'missing' ORDER BY f.name, f.id`,
		),
	/** A purged blob is no longer missing, but was never recovered. */
	allKept: (blobs: ReadonlyArray<string>): boolean => {
		// Bound the size of each JSON bind even for a workspace with many missing files.
		for (let at = 0; at < blobs.length; at += 1000) {
			const missing = any(
				sql,
				`SELECT 1 FROM json_each(?) AS wanted WHERE NOT EXISTS (
					SELECT 1 FROM blob_copies WHERE blob = wanted.value AND state = 'kept'
				) LIMIT 1`,
				JSON.stringify(blobs.slice(at, at + 1000)),
			)
			if (missing) {
				return false
			}
		}
		return true
	},
	seedCounts: () =>
		counts(
			sql,
			`SELECT COALESCE(c.state, 'gone') AS state, count(*) AS count
		FROM (SELECT DISTINCT blob FROM restore_files) f
		LEFT JOIN blob_copies c ON c.blob = f.blob GROUP BY COALESCE(c.state, 'gone')`,
		),
	count: (): FileCopies => {
		const { kept, waiting, missing } = counts(
			sql,
			"SELECT state, count(*) AS count FROM blob_copies GROUP BY state",
		)
		return { kept, waiting, missing }
	},
})
