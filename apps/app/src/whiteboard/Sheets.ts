import { Background } from "@kira/board/Whiteboards"
import { Schema } from "effect"
import { SHEET } from "../ui/uicontext/components/canvas/Color.ts"

// What a whiteboard is drawn on. The board keeps a name; its color in the light is here, and in
// the dark it is that color turned over, as the ink on it is (Color.ts inDark).

/** A background by its name, or null for the plain sheet. */
export const SheetName = Schema.NullOr(Background)
export type SheetName = typeof SheetName.Type

export const SHEETS: ReadonlyArray<{
	readonly name: SheetName
	readonly label: string
	readonly color: string
}> = [
	{ name: null, label: "Plain", color: SHEET.light },
	{ name: "gray", label: "Gray", color: "#F8F9FA" },
	{ name: "blue", label: "Blue", color: "#F5FAFF" },
	{ name: "yellow", label: "Yellow", color: "#FFFCE8" },
	{ name: "rose", label: "Rose", color: "#FDF8F6" },
]

/** A whiteboard's color in the light. */
export const sheetOf = (name: SheetName): string =>
	SHEETS.find((each) => each.name === name)?.color ?? SHEET.light

/** A name as the board answers it: one this page doesn't know is none. */
export const named = (name: string | undefined): SheetName =>
	SHEETS.find((each) => each.name === name)?.name ?? null
