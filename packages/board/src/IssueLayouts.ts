import { Schema } from "effect"

// How an issue list is laid out: one table, read by the saved views that keep a layout (Views.ts),
// the address that carries it and the page that offers it (apps/app ListDisplay.ts).

/** The layouts, in the order they are offered: rows, a column per status, a month by due day. */
export const ISSUE_LAYOUT_KEYS = ["list", "board", "calendar"] as const

export const ViewLayout = Schema.Literals(ISSUE_LAYOUT_KEYS)
export type ViewLayout = typeof ViewLayout.Type

/** What each layout is called where it is offered: one for each, or this does not type. */
export const LAYOUT_LABELS = {
	list: "List",
	board: "Board",
	calendar: "Calendar",
} as const satisfies Readonly<Record<ViewLayout, string>>

/** The layouts a person can put in an address: the list is the one with none. */
export const LAYOUTS_IN_ADDRESS = ["board", "calendar"] as const satisfies ReadonlyArray<ViewLayout>
