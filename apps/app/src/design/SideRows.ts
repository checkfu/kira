import * as stylex from "@stylexjs/stylex"
import { text } from "../text.stylex.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// The design page's side: its headings, its lists, and the two-line rows that Versions and
// what bots changed share, so the two read as one panel.

export const side = stylex.create({
	heading: {
		margin: 0,
		paddingInline: 8,
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: 1,
	},
	name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	/** a row of two lines and what can be done with it */
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: 28,
		paddingInline: 8,
		fontSize: text.base,
		color: color.muted,
	},
	/** the row's two lines, each whole however narrow the side */
	rowText: {
		display: "flex",
		flexDirection: "column",
		minWidth: 0,
		flexGrow: 1,
		paddingBlock: 2,
	},
	/** the second line: who */
	rowBy: { opacity: 0.7 },
	/** a word at the row's end in place of a button: Shown, Undone */
	rowEnd: { flexShrink: 0, paddingInline: 8 },
})

/** A time in the narrow side: the day and the hour. */
export const shortWhen = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	})
