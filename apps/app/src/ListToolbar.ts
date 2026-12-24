import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { color, corner, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import { tint } from "./ui/uicontext/components/tints.stylex.ts"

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
		minHeight: density.header,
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
	// A narrow frame: the tabs then Filter and Display as icons, on one row when they fit. When the
	// tabs and the icons do not share a line, the icons drop under them (so the first tab is never
	// cut off at the start of a row that opened scrolled); past even that the tabs scroll sideways in
	// their own box, never the page
	barNarrow: { flexWrap: "wrap", columnGap: 4, paddingInline: 8 },
	startNarrow: {
		flexShrink: 1,
		overflowX: "auto",
		// a box that scrolls clips what reaches past it: on a touch screen it is as tall as the taps
		// its tabs take, so a tab's reach (44px) is not cut to its look (28px)
		minBlockSize: { default: null, "@media (pointer: coarse)": density.control },
		// and as wide: the first and last tabs' taps reach up to 22px past them, and the box's own
		// edge would cut them. The padding is taken back by a negative margin, so nothing moves
		paddingInline: { default: null, "@media (pointer: coarse)": 22 },
		marginInline: { default: null, "@media (pointer: coarse)": -22 },
		overscrollBehaviorX: "contain",
		scrollbarWidth: "none",
	},
	// on a touch screen the gap holds the round buttons' reach, so none takes its neighbour's taps
	endNarrow: {
		flexWrap: "nowrap",
		flexShrink: 0,
		gap: { default: 2, "@media (pointer: coarse)": 8 },
	},
})

/**
 * Every menu trigger in that row (the saved views, Filter, Display) is this one kind of button:
 * the same size and emphasis, so the row speaks in one voice. It is quiet (dim) at rest, and bright
 * on hover, while its menu is open, and while what it holds is `set` (a filter, a saved view). A
 * test holds the three to it.
 */
export const toolbarTrigger = (set: boolean) =>
	({ size: "sm", emphasis: "ghost", quiet: !set }) as const

const newStyles = stylex.create({
	button: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
})

/**
 * A list page's "New x" in its header, one kind of button on every list page: small, quiet (dim
 * until pointed at), its words after a plus (`newInHeaderLabel`). Opening a dialog, it goes
 * through the dialog's trigger first: `dialog.trigger(NewInHeader(h)).children(...)`.
 */
export const NewInHeader = <M>(h: Html.H<M>) =>
	Button(h, { size: "sm", emphasis: "ghost", style: newStyles.button })

/** What NewInHeader says: a plus, then its words ("New issue"). */
export const newInHeaderLabel = <M>(h: Html.H<M>, label: string) =>
	[FrameIcon(h, "plus"), label] as const

/**
 * The toolbar's buttons at its end (Filter, Display) are round, one size, outlined, their mark alone;
 * lit while what they open is open. A finger gets 44px around their middle. A dot on a corner says it holds a choice other than the list's own.
 */
export const roundButton = stylex.create({
	base: {
		position: "relative",
		display: "inline-grid",
		placeItems: "center",
		flexShrink: 0,
		boxSizing: "border-box",
		width: { default: 30, "@media (pointer: coarse)": 36 },
		height: { default: 30, "@media (pointer: coarse)": 36 },
		margin: 0,
		padding: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.line, ":hover": color.lineStrong },
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: 2,
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	lit: { backgroundColor: tint.fgSoft, borderColor: color.lineStrong, color: color.fg },
	dot: {
		position: "absolute",
		insetBlockStart: -1,
		insetInlineEnd: -1,
		width: 9,
		height: 9,
		borderRadius: corner.pill,
		backgroundColor: color.accent,
		borderWidth: 2,
		borderStyle: "solid",
		borderColor: color.panel,
		pointerEvents: "none",
	},
})
