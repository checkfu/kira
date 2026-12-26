import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { Button } from "./ui/uicontext/components/Button.ts"

// Under a record's description: what can be put on it. A part that holds nothing is one small
// control in a row of them; a part that holds something, or is being filled in, takes a line of
// its own above the row, under its heading.

export const quiet = stylex.create({
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 20 },
	/** a part that decides by what it holds: a list or an open form is a line of its own */
	part: {
		order: { default: 1, ":has(ul, form)": 0 },
		flexBasis: { default: "auto", ":has(ul, form)": "100%" },
		minWidth: 0,
	},
	/** a part that holds something */
	full: { order: 0, flexBasis: "100%", minWidth: 0 },
	/** a part with nothing in it: its one control */
	small: { order: 1, minWidth: 0 },
	/** a small control: dim at rest, the text's own color on hover and keyboard focus */
	control: {
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
			":focus-visible": color.fg,
		},
	},
	/** a description in the row: as tall as its words, not a block held open */
	text: { minHeight: 48 },
})

/** A part that holds a list of links: its heading, the list, and each row's title and how it stands. */
export const quietList = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: font.base, fontWeight: 500, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		// 28px on a mouse, a finger's 44px on a touch screen
		height: density.control,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	/** a row that is one small control among others: it reaches over none beside it */
	alone: { marginInline: 0 },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	state: { marginInlineStart: "auto", flexShrink: 0, color: color.muted },
})

/** One small control of the row: an icon, named for readers and on hover. */
export const QuietAction = <M>(
	h: Html.H<M>,
	options: { readonly label: string; readonly icon: FrameIconName },
) =>
	Button(h, { size: "sm", emphasis: "ghost", style: quiet.control })
		.attrs({ "aria-label": options.label, title: options.label })
		.children(FrameIcon(h, options.icon))
