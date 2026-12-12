import * as stylex from "@stylexjs/stylex"

/**
 * The one row under a list page's title: its views at the start, and what
 * narrows or lays out the list at the end. It wraps when it runs out of room.
 */
export const listToolbar = stylex.create({
	bar: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		columnGap: 12,
		rowGap: 4,
		minHeight: 44,
		paddingInline: 12,
		paddingBlock: 4,
		flexShrink: 0,
	},
	start: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 },
	end: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: 8,
		minWidth: 0,
		marginInlineStart: "auto",
	},
})
