import type { Cells } from "@kira/board/DataTables"
import { Schema } from "effect"
import { Command } from "effect/ui"
import { failureText, SetCells } from "../Kira.ts"
import { cellOf, notKept } from "./Cells.ts"

// A cell's write as the grid and a row's own page send it, once `writeOf` made it: what came of it,
// told back as each page's own message.

/** What became of a cell's write: kept, not kept and why, or someone else's write landed first. */
export const CellWritten = Schema.Union([
	Schema.TaggedStruct("Kept", {}),
	Schema.TaggedStruct("NotKept", { reason: Schema.String }),
	Schema.TaggedStruct("Overtaken", {}),
])
export type CellWritten = typeof CellWritten.Type

/** Sends a cell's write, and tells what came of it; `yours` is said back when it is not kept. */
export const sendCell = <M>(
	write: {
		readonly table: string
		readonly id: string
		readonly was: Cells
		readonly now: Cells
		readonly yours: unknown
	},
	told: (written: CellWritten) => M,
) =>
	SetCells.make({ table: write.table, id: write.id, was: write.was, now: write.now }).pipe(
		Command.match({
			onSuccess: () => told({ _tag: "Kept" }),
			onFailure: (failure) =>
				told(
					failure._tag === "Refused" && failure.tag === "Changed"
						? { _tag: "Overtaken" }
						: { _tag: "NotKept", reason: notKept(failureText(failure), cellOf(write.yours)) },
				),
		}),
	)
