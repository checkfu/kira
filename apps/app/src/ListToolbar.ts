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
		columnGap: 8,
		rowGap: 4,
		minHeight: 44,
		// 10, not 12: at a phone's 390 the views, the filter and the layout then share one line
		paddingInline: 10,
		paddingBlock: 4,
		flexShrink: 0,
	},
	start: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 },
	end: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: 4,
		minWidth: 0,
		marginInlineStart: "auto",
	},
	// A narrow frame: one row, the tabs then Filter and Display as icons. It does not wrap: the
	// tabs give way first, and past their least they scroll sideways in their own box, never the page
	barNarrow: { flexWrap: "nowrap", columnGap: 4, paddingInline: 8 },
	startNarrow: {
		flexShrink: 1,
		overflowX: "auto",
		overscrollBehaviorX: "contain",
		scrollbarWidth: "none",
	},
	endNarrow: { flexWrap: "nowrap", flexShrink: 0, gap: 2 },
})

/**
 * Every menu trigger in that row (the saved views, Filter, Display) is this one kind of button:
 * the same size and emphasis, so the row speaks in one voice. It is quiet (dim) at rest, and bright
 * on hover, while its menu is open, and while what it holds is `set` (a filter, a saved view). A
 * test holds the three to it.
 */
export const toolbarTrigger = (set: boolean) =>
	({ size: "sm", emphasis: "ghost", quiet: !set }) as const
