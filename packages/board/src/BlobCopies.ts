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

export const makeBlobCopies = (sql: Sql) => ({
	/** When the next file is to be looked at; null while none is. */
	nextDue: (): number | null =>
		rows(sql, Due, "SELECT min(due) AS due FROM blob_copies WHERE due IS NOT NULL")[0]?.due ?? null,
	due: (now: number, take: number): ReadonlyArray<Wanted> =>
		rows(
			sql,
			Wanted,
			// a copy's file has the first's bytes: either says what they are
			`SELECT c.blob, f.kind, f.size, f.digest FROM blob_copies c
			JOIN files f ON f.id = (SELECT min(id) FROM files WHERE blob = c.blob)
			WHERE c.due <= ? ORDER BY c.due LIMIT ?`,
			now,
			take,
		),
	/** Said only of a file that is still here: one purged meanwhile stays gone. */
	found: (blob: string, state: BlobFound, now: number): void =>
		sql.run(
			"UPDATE blob_copies SET state = ?, due = ? WHERE blob = ? AND state <> 'gone'",
			state,
			state === "kept" ? null : now + AGAIN[state],
			blob,
		),
	/** A bucket was lost and another took its place: every file is looked at again. */
	again: (now: number): void =>
		sql.run("UPDATE blob_copies SET state = 'new', due = ? WHERE state <> 'gone'", now),
	/**
	 * The purged files whose bytes no kept backup can name, `oldest` being when the oldest of them was
	 * left. One purged since the last call is counted from now, which is never too early.
	 */
	unnamed: (oldest: number, now: number): ReadonlyArray<string> =>
		sql.atomically(() => {
			sql.run("UPDATE blob_copies SET gone_at = ? WHERE state = 'gone' AND gone_at IS NULL", now)
			return rows(
				sql,
				Blob,
				"SELECT blob FROM blob_copies WHERE state = 'gone' AND gone_at < ? LIMIT 1000",
				oldest,
			).map(({ blob }) => blob)
		}),
	/** Their copies are deleted. */
	dropped: (blobs: ReadonlyArray<string>): void =>
		sql.run(
			"DELETE FROM blob_copies WHERE blob IN (SELECT value FROM json_each(?))",
			JSON.stringify(blobs),
		),
	/** The files that are in neither bucket. */
	lost: () =>
		rows(
			sql,
			Lost,
			`SELECT f.id, f.name, f.blob FROM blob_copies c JOIN files f ON f.blob = c.blob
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
	count: (): FileCopies => {
		const of = new Map(
			rows(sql, Counted, "SELECT state, count(*) AS count FROM blob_copies GROUP BY state").map(
				({ state, count }) => [state, count],
			),
		)
		const has = (state: string) => of.get(state) ?? 0
		return { kept: has("kept"), waiting: has("new") + has("failed"), missing: has("missing") }
	},
})
