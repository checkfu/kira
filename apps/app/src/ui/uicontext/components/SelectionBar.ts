import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { buttonStyle } from "./Button.ts"
import { iconPaths } from "./icons/paths.ts"
import { Menu } from "./Menu.ts"
import { MenuEvents } from "./Menu.core.ts"
import type { MenuEntry } from "./Menu.core.ts"
import { liveRegion, sx } from "./Sx.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	motion,
	space,
	stroke,
	weight,
} from "./tokens.stylex.ts"

// SelectionBar: the pill that floats at the foot of a list or board while records are selected. It
// says how many, with a button that clears them; then a button per field the keys open (Status,
// Priority), the app's own actions, and "…" for every other bulk change. It floats over the rows, so
// choosing one never pushes the rest down. RecordList and Board draw it; a custom list can too:
//
//   SelectionBar(h, {
//     label: "Issues: selected rows", count: "2 selected", clear: { label: "Clear selection", onClear: Msg.Cleared() },
//     fields: [{ key: "status", label: "Status", shortcut: "s", onPress: Msg.OpenedField({ field: "status" }) }],
//     more: { label: "More actions", entries, onSelect: (event) => Msg.PickedBulk({ event }) },
//   })

export interface SelectionBarOptions<M> {
	/** the toolbar's accessible name: "Issues: selected rows" */
	readonly label: string
	/** what's selected, in words: "2 selected" */
	readonly count: string
	/** the ✕ that clears the selection, and its name */
	readonly clear: { readonly label: string; readonly onClear: M }
	/** a button per field: its picker opens for the selection */
	readonly fields?: ReadonlyArray<{
		readonly key: string
		readonly label: string
		readonly shortcut?: string | undefined
		readonly onPress: M
	}>
	/** the app's own buttons, after the fields */
	readonly actions?: ReadonlyArray<{
		readonly key: string
		readonly label: string
		readonly tone?: "neutral" | "accent" | "danger" | undefined
		readonly shortcut?: string | undefined
		readonly hint?: string | undefined
		readonly onPress: M
	}>
	/** "…": a menu of every other change, as Menu takes its entries */
	readonly more?: {
		readonly label: string
		readonly entries: ReadonlyArray<MenuEntry>
		readonly onSelect: (event: typeof MenuEvents.Type) => M | undefined
	}
	/** a sentence about the last bulk change, read out as it changes */
	readonly notice?: string | null | undefined
}

const styles = stylex.create({
	bar: {
		position: "absolute",
		insetInline: 0,
		bottom: space.lg,
		zIndex: 4,
		boxSizing: "border-box",
		width: "max-content",
		maxWidth: `calc(100% - ${space.xl} - ${space.xl})`,
		marginInline: "auto",
		display: "flex",
		alignItems: "center",
		// one line at any width: on a narrow screen the buttons scroll under the count
		flexWrap: "nowrap",
		overflowX: "auto",
		overscrollBehaviorX: "contain",
		scrollbarWidth: "none",
		gap: space.xs,
		minHeight: density.control,
		padding: space.xs,
		paddingInlineStart: space.md,
		borderRadius: corner.pill,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		fontSize: font.sm,
		color: color.muted,
		opacity: { default: 1, "@starting-style": 0 },
		translate: {
			default: "0 0",
			"@starting-style": { default: "0 8px", "@media (prefers-reduced-motion: reduce)": "0 0" },
		},
		transitionProperty: "opacity, translate",
		transitionDuration: motion.enter,
		transitionTimingFunction: motion.easeOut,
	},
	count: {
		flexShrink: 0,
		fontWeight: weight.medium,
		color: color.fg,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	// the count and its ✕ read as one: what's chosen, and the way out of it
	clear: { marginInlineEnd: space.xs, color: color.faint },
	divider: {
		width: stroke.hairline,
		alignSelf: "stretch",
		marginBlock: space.xs,
		marginInline: space.xs,
		backgroundColor: color.line,
	},
	// buttons keep their width and scroll rather than squeeze
	pill: { borderRadius: corner.pill, flexShrink: 0 },
	icon: { width: 14, height: 14, flexShrink: 0 },
	notice: { color: color.danger, fontSize: font.sm },
	// The bar, when it holds only the app's actions: "1 selected  [⌘ Actions]  ✕"
	compactBar: { gap: 10, minHeight: 44, padding: 6, paddingInlineStart: 20 },
	compactCount: { fontWeight: weight.medium, color: color.fg },
	compactAction: {
		display: "inline-flex",
		alignItems: "center",
		gap: 8,
		height: 32,
		paddingInline: 14,
		borderRadius: corner.pill,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: color.hover, ":hover": color.pressed },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	hint: { color: color.muted },
	compactClear: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
})

const Close = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"aria-hidden": "true",
			...sx(styles.icon),
		})
		.children(h.path.attr("d", iconPaths.close))

/** The bar: the count, the app's actions as pills, and ✕ last. */
const CompactBar = <M>(h: Html.H<M>, options: SelectionBarOptions<M>) =>
	h.div
		.attrs({ role: "toolbar", "aria-label": options.label, ...sx(styles.bar, styles.compactBar) })
		.children(
			h.span.attrs(sx(styles.count, styles.compactCount)).children(options.count),
			...(options.actions ?? []).map((a) =>
				h.button
					.key(a.key)
					.attrs({ type: "button", "aria-keyshortcuts": a.shortcut, ...sx(styles.compactAction) })
					.on("click", a.onPress)
					.children(
						a.hint === undefined
							? null
							: h.span.attrs({ "aria-hidden": "true", ...sx(styles.hint) }).children(a.hint),
						a.label,
					),
			),
			h.button
				.attrs({
					type: "button",
					"aria-label": options.clear.label,
					title: options.clear.label,
					"aria-keyshortcuts": "Escape",
					...sx(styles.compactClear),
				})
				.on("click", options.clear.onClear)
				.children(Close(h)),
			h.span
				.attrs({ role: "status", ...sx(liveRegion.quiet, styles.notice) })
				.children(options.notice ?? null),
		)

/** The bar's menu of the actions that don't fit. */
const MoreMenu = <M>(h: Html.H<M>, more: NonNullable<SelectionBarOptions<M>["more"]>) =>
	Menu(h, {
		key: "more",
		props: {
			label: more.label,
			entries: more.entries,
			iconOnly: true,
			emphasis: "ghost",
			size: "sm",
			align: "end",
		},
		onEmit: {
			RequestedPick: ({ value }) => more.onSelect(MenuEvents.RequestedPick({ value })),
			RequestedToggle: ({ value, checked }) =>
				more.onSelect(MenuEvents.RequestedToggle({ value, checked })),
			RequestedPickRadio: ({ group, value }) =>
				more.onSelect(MenuEvents.RequestedPickRadio({ group, value })),
		},
	})

/** The selection's floating bar. */
export const SelectionBar = <M>(h: Html.H<M>, options: SelectionBarOptions<M>) =>
	(options.fields?.length ?? 0) === 0 && options.more === undefined
		? CompactBar(h, options)
		: h.div.attrs({ role: "toolbar", "aria-label": options.label, ...sx(styles.bar) }).children(
				h.span.attrs(sx(styles.count)).children(options.count),
				h.button
					.attrs({
						type: "button",
						"aria-label": options.clear.label,
						title: options.clear.label,
						"aria-keyshortcuts": "Escape",
						...sx(
							...buttonStyle({
								size: "sm",
								emphasis: "ghost",
								iconOnly: true,
								style: [styles.pill, styles.clear],
							}),
						),
					})
					.on("click", options.clear.onClear)
					.children(Close(h)),
				((options.fields?.length ?? 0) > 0 ||
					(options.actions?.length ?? 0) > 0 ||
					options.more !== undefined) &&
					h.span.attrs({ "aria-hidden": "true", ...sx(styles.divider) }),
				...(options.fields ?? []).map((f) =>
					h.button
						.key(`field:${f.key}`)
						.attrs({
							type: "button",
							"aria-keyshortcuts": f.shortcut,
							title:
								f.shortcut === undefined ? undefined : `${f.label} (${f.shortcut.toUpperCase()})`,
							...sx(...buttonStyle({ size: "sm", emphasis: "ghost", style: styles.pill })),
						})
						.on("click", f.onPress)
						.children(f.label),
				),
				...(options.actions ?? []).map((a) =>
					h.button
						.key(a.key)
						.attrs({
							type: "button",
							"aria-keyshortcuts": a.shortcut,
							title:
								a.shortcut === undefined ? undefined : `${a.label} (${a.shortcut.toUpperCase()})`,
							...sx(
								...buttonStyle({
									size: "sm",
									tone: a.tone ?? "neutral",
									emphasis: a.tone === "danger" ? "soft" : "ghost",
									style: styles.pill,
								}),
							),
						})
						.on("click", a.onPress)
						.children(a.label),
				),
				options.more !== undefined && MoreMenu(h, options.more),
				h.span
					.attrs({ role: "status", ...sx(liveRegion.quiet, styles.notice) })
					.children(options.notice ?? null),
			)
