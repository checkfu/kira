import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"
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
		height: density.header,
		marginBlockEnd: 8,
		paddingInline: 8,
		display: "flex",
		alignItems: "center",
		fontSize: font.base,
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
		fontSize: font.base,
		fontWeight: 500,
		textAlign: "start",
		textDecoration: "none",
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		// within the row: a sidebar scrolls, and cuts what stands out past its edges
		outlineOffset: -2,
	},
	/** the row of the page that is open */
	current: { backgroundColor: shellTones.navCurrent, color: color.fg },
	/** a row with something new in it: bold, as a channel with new messages is */
	fresh: { color: color.fg, fontWeight: weight.semibold },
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
		fontSize: font.base,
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
		/** something new is in it: the row is bold */
		readonly fresh?: boolean
	},
	...after: ReadonlyArray<View.Input<M, R>>
) =>
	h.a
		.attrs({
			href: to.href,
			"aria-current": to.current ? "page" : undefined,
			...sx(sidebar.link, to.current && sidebar.current, to.fresh === true && sidebar.fresh),
		})
		.children(sidebarIcon(h, to.icon), to.label, ...after)

/** A row's icon, dim beside its words. */
export const sidebarIcon = <M>(
	h: Html.H<M>,
	name: Parameters<typeof FrameIcon>[1],
	size?: number,
) => h.span.attrs(sx(sidebar.icon)).children(FrameIcon(h, name, size))

const shelfStyles = stylex.create({
	// the archived list's name is the button that folds it: a group's name, pressable
	toggle: {
		gap: 4,
		width: "100%",
		// as tall as the rows under it, where a finger is: they would take the taps its reach lay over
		height: { default: 24, "@media (pointer: coarse)": density.navRow },
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chevron: { display: "flex", transitionProperty: "transform", transitionDuration: "120ms" },
	folded: { transform: "rotate(-90deg)" },
	name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

/** A sidebar's list of archived things at its foot: folded away, or open. */
export const Shelf = Schema.Union([
	Schema.TaggedStruct("Shut", {}),
	Schema.TaggedStruct("Open", {}),
])
export type Shelf = typeof Shelf.Type
export const SHUT: Shelf = { _tag: "Shut" }
export const OPEN: Shelf = { _tag: "Open" }

/** The shelf the other way: open once shut, shut once open. */
export const toggledShelf = (shelf: Shelf): Shelf => (shelf._tag === "Shut" ? OPEN : SHUT)

/** A row of a shelf: a page, with what stands where a row has its icon. */
interface ShelfRow<M, R = never> {
	readonly id: string
	readonly title: string
	readonly href: string
	readonly current: boolean
	/** what stands where a row has its icon */
	readonly mark: View.Input<M, R>
	/** what pointing at it says, when its title alone would not */
	readonly hint?: string
}

/**
 * The archived list at a sidebar's foot, there only while something is archived: its name is the
 * button that folds it, and while open each row opens the thing's page, which offers Restore.
 */
export const archivedShelf = <M, R = never>(
	h: Html.H<M>,
	given: {
		readonly shelf: Shelf
		/** what pressing its name sends: the shelf the other way */
		readonly onToggle: M
		readonly rows: ReadonlyArray<ShelfRow<M, R>>
	},
) => sidebarShelf(h, { ...given, name: "Archived" })

/** A group's name as the button that folds what is under it. */
export const sidebarFold = <M, R = never>(
	h: Html.H<M>,
	given: { readonly name: string; readonly open: boolean; readonly onToggle: M },
	...after: ReadonlyArray<View.Input<M, R>>
) =>
	h.h3.attrs(sx(sidebar.headingWords)).children(
		h.button
			.attrs({
				type: "button",
				"aria-expanded": given.open ? "true" : "false",
				...sx(sidebar.groupName, shelfStyles.toggle),
			})
			.on("click", given.onToggle)
			.children(
				given.name,
				h.span
					.attrs(sx(shelfStyles.chevron, !given.open && shelfStyles.folded))
					.children(FrameIcon(h, "triangleDown", 14, "currentColor")),
				...after,
			),
	)

/**
 * A named group of rows in a sidebar that folds away: its name is the button that folds
 * it, and there is nothing to show while it has no rows.
 */
export const sidebarShelf = <M, R = never>(
	h: Html.H<M>,
	given: {
		readonly name: string
		readonly shelf: Shelf
		/** what pressing its name sends: the shelf the other way */
		readonly onToggle: M
		readonly rows: ReadonlyArray<ShelfRow<M, R>>
	},
) => {
	const open = given.shelf._tag === "Open"
	return (
		given.rows.length > 0 &&
		h.section
			.key(given.name)
			.attrs({ "aria-label": given.name, ...sx(sidebar.group) })
			.children(
				sidebarFold(h, { name: given.name, open, onToggle: given.onToggle }),
				open &&
					given.rows.map((row) =>
						h.a
							.key(row.id)
							.attrs({
								href: row.href,
								title: row.hint,
								"aria-current": row.current ? "page" : undefined,
								...sx(sidebar.link, row.current && sidebar.current),
							})
							.children(row.mark, h.span.attrs(sx(shelfStyles.name)).children(row.title)),
					),
			)
	)
}
