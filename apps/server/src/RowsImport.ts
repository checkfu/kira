import type { Board } from "@kira/board/Board"
import { ROWS_A_BATCH } from "@kira/board/DataTables"
import { isRefused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { JobStore, Next } from "./ImportJob.ts"
import { keyName } from "./ImportJob.ts"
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

/** Why a refusal stops it, in its own words; anything else is not ours to tell. */
const said = (error: unknown, otherwise: string) => (isRefused(error) ? error.message : otherwise)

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
			const bytes = yield* Effect.orElseSucceed(held.read(blob), () => null)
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
				return yield* Effect.try({
					try: () => ({ why: null, total: board.tables.checkRows(target, read.list).length }),
					catch: (error) => said(error, NOT_ROWS),
				}).pipe(Effect.catch((error) => Effect.succeed({ why: error, total: 0 })))
			}),

		/** One batch, from where the import stands. It never fails: what stops it ends the import. */
		step: (id: string, at: number): Effect.Effect<Next> =>
			Effect.gen(function* () {
				const running = board.imports.get(id)
				if (running === undefined || running.state !== "running" || running.target === null) {
					return { _tag: "Idle" } as const
				}
				const end = (why: string) => {
					board.imports.finish(id, { why }, at)
					return { _tag: "Idle" } as const
				}
				const read = yield* rowsOf(id)
				if ("why" in read) {
					return end(read.why)
				}
				const total = read.list.length
				const batch = Math.floor(running.done / ROWS_A_BATCH)
				const from = batch * ROWS_A_BATCH
				const slice = read.list.slice(from, from + ROWS_A_BATCH)
				const target = running.target
				// each row is checked again: the table's fields may have changed since the start
				const stopped = yield* Effect.try({
					try: () => {
						const cells = board.tables.checkRows(target, slice)
						board.tables.addBatch(id, target, batch, cells, person(running.by, at))
						return null
					},
					catch: (error) => said(error, NOT_ROWS),
				}).pipe(Effect.catch((error) => Effect.succeed(error)))
				if (stopped !== null) {
					return end(`${stopped} The rows before it stay.`)
				}
				const done = Math.min(from + slice.length, total)
				board.imports.progress(id, done, total)
				if (done >= total) {
					board.imports.finish(id, { counts: { rows: total } }, at)
					return { _tag: "Idle" } as const
				}
				return { _tag: "Now" } as const
			}),
	}
}
export type RowsImport = ReturnType<typeof makeRowsImport>
