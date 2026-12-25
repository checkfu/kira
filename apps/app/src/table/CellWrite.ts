import type { Cells } from "@kira/board/DataTables"
import { REFUSALS } from "@kira/board/Refused"
import { Schema } from "effect"
import { Command } from "effect/ui"
import { failureText, SetCells } from "../Kira.ts"
import { lostWordsToast } from "../LostWords.ts"
import { cellOf, LostCell, notKept } from "./Cells.ts"

// A cell's write as the grid and a row's own page send it, once `writeOf` made it: what came of it,
// told back as each page's own message.

/**
 * What became of a cell's write: kept, not kept and why, or someone else's write landed first; or
 * its row or column went before it arrived, so no cell is left to say it in.
 */
export const CellWritten = Schema.Union([
	Schema.TaggedStruct("Kept", {}),
	Schema.TaggedStruct("NotKept", { reason: Schema.String }),
	Schema.TaggedStruct("Overtaken", {}),
	Schema.TaggedStruct("Gone", { lost: LostCell }),
])
export type CellWritten = typeof CellWritten.Type

/** Says what was typed in a cell that is gone, with a way to copy it. */
export const lostCellToast = (request: string, lost: LostCell) =>
	lostWordsToast({ id: `cell:${request}`, ...lost })

/** Sends a cell's write, and tells what came of it; `yours` is said back when it is not kept. */
export const sendCell = <M>(
	write: {
		readonly table: string
		readonly id: string
		readonly was: Cells
		readonly now: Cells
		readonly yours: unknown
		/** the cell, by its column's and its row's names */
		readonly what: string
	},
	told: (written: CellWritten) => M,
) =>
	SetCells.make({ table: write.table, id: write.id, was: write.was, now: write.now }).pipe(
		Command.match({
			onSuccess: () => told({ _tag: "Kept" }),
			onFailure: (failure) => {
				const yours = cellOf(write.yours)
				const tag = failure._tag === "Refused" ? failure.tag : null
				if (tag === "Changed") {
					return told({ _tag: "Overtaken" })
				}
				const reason = failureText(failure)
				return tag === "Archived" || tag === "NotFound"
					? told({
							_tag: "Gone",
							lost: {
								what: write.what,
								words: yours === null ? null : String(yours),
								// a retired column's refusal names it; a row's says only "This"
								reason:
									tag === "NotFound"
										? "That row is gone."
										: reason === REFUSALS.Archived
											? "That row was archived."
											: reason,
							},
						})
					: told({ _tag: "NotKept", reason: notKept(reason, yours) })
			},
		}),
	)
