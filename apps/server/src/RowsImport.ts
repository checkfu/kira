import type { Board } from "@kira/board/Board"
import { ROWS_A_BATCH } from "@kira/board/DataTables"
import { isRefused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { JobStore, Next } from "./ImportJob.ts"
import { BACK_OFF, jobName, keyName } from "./ImportJob.ts"
import type { UploadUnread } from "./WorkspaceExport.ts"

// Rows for a table from the person's own upload: a JSON list of cells, each by field id. Every
// row is checked at the start, before any is written, so a bad file is refused whole with its
// first bad row named. Then the rows go in a batch per wake. Where the job is lives in the
// import's own `done`, a column of the board, so a restarted object goes on from the next batch;
// each batch's rows have ids and keys from their place, so a batch written again adds nothing.

/** An upload the import holds, as the job reads it. */
export interface HeldUpload {
	readonly blobOf: (file: string) => string | undefined
	readonly read: (blob: string) => Effect.Effect<Uint8Array | null, UploadUnread>
}

const UNREAD = "The upload couldn't be read. Upload it again."
const NOT_ROWS = "That upload isn't a list of rows."
const NO_TABLE = "The import names no table."

/** The board's work threw: a refusal's own words, or a fault with none. */
class BoardThrew extends Schema.TaggedError<BoardThrew, { readonly brand: unique symbol }>()(
	"BoardThrew",
	{ refused: Schema.NullOr(Schema.String), cause: Schema.Unknown },
) {}

const UNCHECKED = "The rows couldn't be checked. Try again."
const UNWRITTEN = "Some rows couldn't be written."

/**
 * Why the board's work stopped, as words for the person: a refusal in its own words. Anything
 * else is a fault of ours, not of the file: it is logged, and told as `otherwise`, never as a
 * bad file.
 */
const tried = <A>(work: () => A, what: string, otherwise: string) =>
	Effect.try({
		try: work,
		catch: (cause) => new BoardThrew({ refused: isRefused(cause) ? cause.message : null, cause }),
	}).pipe(
		Effect.catch((error) =>
			error.refused === null
				? Effect.as(Effect.logError(what, error.cause), { why: otherwise } as const)
				: Effect.succeed({ why: error.refused } as const),
		),
	)

/** How many reads in a row have failed, as the job's store holds it. */
const Failures = Schema.Struct({ failures: Schema.Int })
const failuresOf = (kept: unknown) => (Schema.is(Failures)(kept) ? kept.failures : 0)

const readList = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.Unknown)))

export const makeRowsImport = (board: Board, store: JobStore, held: HeldUpload) => {
	/** The rows an import's upload holds, or why they can't be read. */
	const rowsOf = (id: string) =>
		Effect.gen(function* () {
			const file = yield* store.get(keyName(id))
			const blob = typeof file === "string" ? held.blobOf(file) : undefined
			if (blob === undefined) {
				return { why: UNREAD } as const
			}
			// bytes that are not there are gone for good; a read that failed may work the next time
			const bytes = yield* Effect.orElseSucceed(held.read(blob), () => "failed" as const)
			if (bytes === "failed") {
				return { why: UNREAD, again: true } as const
			}
			if (bytes === null) {
				return { why: UNREAD } as const
			}
			const list = readList(new TextDecoder().decode(bytes))
			return list._tag === "Some" ? ({ list: list.value } as const) : ({ why: NOT_ROWS } as const)
		})

	return {
		/**
		 * At the start, before anything is written: every row checked against the table. Answers
		 * why it can't go in, the first bad row named, or null, with how many rows it holds.
		 */
		check: (id: string) =>
			Effect.gen(function* () {
				const target = board.imports.get(id)?.target ?? null
				if (target === null) {
					return { why: NO_TABLE, total: 0 }
				}
				const read = yield* rowsOf(id)
				if ("why" in read) {
					return { why: read.why, total: 0 }
				}
				const checked = yield* tried(
					() => ({ total: board.tables.checkRows(target, read.list).length }),
					`imports: the rows of ${id} could not be checked`,
					UNCHECKED,
				)
				return "why" in checked ? { why: checked.why, total: 0 } : { why: null, ...checked }
			}),

		/** One batch, from where the import stands. It never fails: what stops it ends the import. */
		step: (id: string, at: number): Effect.Effect<Next> =>
			Effect.gen(function* () {
				const running = board.imports.get(id)
				if (running?.state === "uploaded") {
					return { _tag: "Superseded" } as const
				}
				if (running === undefined || running.state !== "running" || running.target === null) {
					return { _tag: "Idle" } as const
				}
				const target = running.target
				const before = failuresOf(yield* store.get(jobName(id)))
				const read = yield* rowsOf(id)
				const failures = failuresOf(yield* store.get(jobName(id)))
				const result = yield* tried(
					() =>
						board.imports.commit(running, (): Next => {
							if (before !== failures) {
								return { _tag: "Superseded" }
							}
							if ("why" in read) {
								const wait = "again" in read ? BACK_OFF[failures] : undefined
								if (wait !== undefined) {
									return { _tag: "After", ms: wait }
								}
								board.imports.finish(id, { why: read.why }, at)
								return { _tag: "Idle" }
							}
							const total = read.list.length
							const batch = Math.floor(running.done / ROWS_A_BATCH)
							const from = batch * ROWS_A_BATCH
							const slice = read.list.slice(from, from + ROWS_A_BATCH)
							const cells = board.tables.checkRows(target, slice)
							board.tables.addBatch(id, target, batch, cells, person(running.by, at))
							const done = from + slice.length
							board.imports.progress(id, done, total)
							if (done >= total) {
								board.imports.finish(id, { counts: { rows: total } }, at)
								return { _tag: "Idle" }
							}
							return { _tag: "Now" }
						}),
					`imports: a batch of ${id} could not be written`,
					UNWRITTEN,
				)
				if ("why" in result) {
					const ended = board.imports.commit(running, () =>
						board.imports.finish(id, { why: `${result.why} The rows before it stay.` }, at),
					)
					return ended._tag === "Superseded" ? ended : ({ _tag: "Idle" } as const)
				}
				if (result._tag === "Terminal") {
					return { _tag: "Idle" } as const
				}
				if (result._tag === "Superseded") {
					return result
				}
				const next = result.value
				if (next._tag === "After") {
					yield* store.put(jobName(id), { failures: failures + 1 })
					yield* Effect.logWarning("imports: the upload could not be read", {
						import: id,
						failures: failures + 1,
					})
				} else if (next._tag !== "Superseded" && failures > 0) {
					yield* store.delete(jobName(id))
				}
				return next
			}),
	}
}
export type RowsImport = ReturnType<typeof makeRowsImport>
