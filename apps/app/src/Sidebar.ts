import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, density } from "./ui/uicontext/components/tokens.stylex.ts"
import { shellTones } from "./ui/uicontext/components/appShell.stylex.ts"

/**
 * How every section's sidebar looks: its heading on the line of the rail's
 * first icon and the page's title, then rows of links. The shell's own
 * sidebars and each section's (Docs, Chat, Code) draw with these, so they
 * can't drift apart.
 */
export const sidebar = stylex.create({
	/** the sidebar's column, inside the shell's sidebar region */
	frame: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		paddingBlockStart: 8,
		paddingInline: 12,
	},
	/** a section's name, on the line of the rail's first icon and the page's title */
	heading: {
		margin: 0,
		height: 44,
		marginBlockEnd: 8,
		paddingInline: 8,
		display: "flex",
		alignItems: "center",
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
	},
	/** the heading's words when actions share its line: the line keeps the heading's place and size */
	headingWords: { margin: 0, fontSize: "inherit", fontWeight: "inherit", minWidth: 0 },
	headingActions: { marginInlineStart: "auto", display: "flex", alignItems: "center", gap: 2 },
	/** a row: a link, or a button that reads as one */
	link: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		// 28px with a mouse; a finger gets 44px (the kit's row height), in the drawer on a phone too
		height: density.navRow,
		paddingInline: 8,
		borderRadius: 6,
		borderWidth: 0,
		// its words read as text, a step under the page's own; its icon stays dim (sidebarIcon)
		color: shellTones.navLabel,
		fontFamily: "inherit",
		fontSize: text.base,
		fontWeight: 500,
		textAlign: "start",
		textDecoration: "none",
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	/** the row of the page that is open */
	current: { backgroundColor: shellTones.navCurrent, color: color.fg },
	/** a row's icon: dim beside its words */
	icon: { display: "grid", placeItems: "center", flexShrink: 0, color: color.muted },
	/** a group of rows under the first, with its name above it */
	group: { display: "flex", flexDirection: "column", gap: 2, marginBlockStart: 12 },
	groupName: {
		margin: 0,
		paddingInline: 8,
		height: 24,
		display: "flex",
		alignItems: "center",
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
})

/** A sidebar's heading; `actions`, such as a Display menu, sit at the end of its line. */
export const sidebarHeading = <M, R = never>(
	h: Html.H<M>,
	words: string,
	...actions: ReadonlyArray<View.Input<M, R>>
) =>
	actions.length === 0
		? h.h2.attrs(sx(sidebar.heading)).children(words)
		: h.div
				.attrs(sx(sidebar.heading))
				.children(
					h.h2.attrs(sx(sidebar.headingWords)).children(words),
					h.div.attrs(sx(sidebar.headingActions)).children(...actions),
				)

/** A row that goes to a page: its icon, its name, and anything shown after it, a count say. */
export const sidebarLink = <M, R = never>(
	h: Html.H<M>,
	to: {
		readonly href: string
		readonly current: boolean
		readonly icon: Parameters<typeof FrameIcon>[1]
		readonly label: string
	},
	...after: ReadonlyArray<View.Input<M, R>>
) =>
	h.a
		.attrs({
			href: to.href,
			"aria-current": to.current ? "page" : undefined,
			...sx(sidebar.link, to.current && sidebar.current),
		})
		.children(sidebarIcon(h, to.icon), to.label, ...after)

/** A row's icon, dim beside its words. */
export const sidebarIcon = <M>(
	h: Html.H<M>,
	name: Parameters<typeof FrameIcon>[1],
	size?: number,
) => h.span.attrs(sx(sidebar.icon)).children(FrameIcon(h, name, size))
