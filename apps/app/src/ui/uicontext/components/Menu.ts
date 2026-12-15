import { Html } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import type { MenuItem as KitMenuItem } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { buttonStyle } from "./Button.ts"
import { mirrorInRtl } from "./Direction.ts"
import { formatKeys } from "./Kbd.ts"
import { GlyphView } from "./Glyph.ts"
import type { Glyph } from "./Glyph.ts"
import { Grip } from "./Grip.ts"
import { sx } from "./Sx.ts"
import { iconPaths, slidersMark } from "./icons/paths.ts"
import { motionStyles } from "./Motion.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	icon,
	leading,
	space,
	stroke,
	tracking,
	weight,
	state,
} from "./tokens.stylex.ts"
import { MenuLogic, MenuMessage, radioValue, searchEntries, searchFound } from "./Menu.core.ts"
import type { FlatEntry, MenuEntry, MenuSubmenu } from "./Menu.core.ts"
import { isElement } from "./Nodes.ts"

export {
	eventOf,
	searchEntries,
	searchFound,
	searchMatches,
	MenuAction,
	MenuCheckbox,
	MenuEntry,
	MenuEvents,
	MenuLabel,
	MenuLogic,
	MenuMessage,
	MenuProps,
	MenuRadio,
	MenuSeparator,
	MenuSubmenu,
} from "./Menu.core.ts"

// Menu: a button that opens a list of actions: plain items, checkbox items, a radio group, labels,
// separators, shortcuts and one level of submenus. The arrow keys move through it, typing jumps to an
// item, Enter or Space picks, a right arrow opens a submenu and a left arrow closes it, and Escape
// closes the menu with focus back on its button. The menu owns only whether it's open; the caller
// owns every value in it and hears what was asked:
//
//   Menu(h, {
//     props: { label: "Options", entries: [
//       { _tag: "Item", value: "rename", label: "Rename", shortcut: "mod+r" },
//       { _tag: "Checkbox", value: "pinned", label: "Pinned", checked: model.pinned },
//       { _tag: "Separator" },
//       { _tag: "Item", value: "delete", label: "Delete", tone: "danger" },
//     ] },
//     onEmit: { RequestedPick: ({ value }) => ..., RequestedToggle: ({ value, checked }) => ..., RequestedPickRadio: ({ group, value }) => ... },
//   })
//
// Values name items across the whole menu, submenus included, so each is used once.

/** What the kit's menu lists for `entries`, in drawing order: every pickable row, and nothing else. */
export const itemsOf = (entries: ReadonlyArray<MenuEntry>): ReadonlyArray<KitMenuItem> =>
	entries.flatMap((entry): ReadonlyArray<KitMenuItem> => {
		switch (entry._tag) {
			case "Item":
			case "Submenu":
				return [{ value: entry.value, label: entry.label, disabled: entry.disabled === true }]
			case "Checkbox":
				return [
					{
						value: entry.value,
						label: entry.label,
						disabled: entry.disabled === true,
						checked: entry.checked,
					},
				]
			case "Radio":
				return entry.options.map((option) => ({
					value: radioValue(entry.group, option.value),
					label: option.label,
					disabled: option.disabled === true,
					checked: option.value === entry.value,
				}))
			default:
				return []
		}
	})

/** What the kit's menu lists while a search is typed: every item a search can find, by its search words. */
const searchItems = (entries: ReadonlyArray<MenuEntry>): ReadonlyArray<KitMenuItem> =>
	searchEntries(entries).flatMap(({ entry, label }): ReadonlyArray<KitMenuItem> =>
		entry._tag === "Radio"
			? entry.options.map((o) => ({
					value: radioValue(entry.group, o.value),
					label: label(o.label),
					disabled: o.disabled === true,
					checked: o.value === entry.value,
				}))
			: itemsOf([entry]).map((item) => ({ ...item, label: label() })),
	)

const styles = stylex.create({
	chevron: {
		width: 12,
		height: 12,
		flexShrink: 0,
		marginInlineEnd: `calc(-1 * ${space.xxs})`,
		color: color.faint,
	},
	// an icon-only trigger that opens more of what the button beside it does: Send ▾
	chevronIcon: { width: 14, height: 14, flexShrink: 0 },
	markIcon: {
		width: icon.size,
		height: icon.size,
		flexShrink: 0,
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 1.5)`,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	triggerOpen: { backgroundColor: color.hover },
	// a quiet trigger (`quiet`): dim at rest, the text colour once it's pointed at, focused or open
	triggerQuiet: { color: { default: color.muted, ":hover": color.fg, ":focus-visible": color.fg } },
	iconRoot: { display: "flex" },
	// a menu button with words is a full touch target on a phone
	touchTarget: { minHeight: { default: null, "@media (pointer: coarse)": density.control } },
	// a chip's height (24px) by pointer, a control's by touch
	xs: {
		height: { default: density.chip, "@media (pointer: coarse)": density.control },
		minWidth: { default: density.chip, "@media (pointer: coarse)": density.control },
		paddingInline: 0,
		borderRadius: corner.tag,
		fontSize: font.sm,
		color: color.faint,
	},
	// the browser's popover box, reset: the popup inside carries the look
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	popup: {
		boxSizing: "border-box",
		margin: 0,
		minWidth: 220,
		maxWidth: 320,
		maxHeight: "var(--available-height, 480px)",
		overflowY: "auto",
		overscrollBehavior: "contain",
		padding: space.xs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.popover,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	separator: {
		height: 1,
		marginBlock: space.xs,
		marginInline: `calc(-1 * ${space.xs})`,
		borderWidth: 0,
		backgroundColor: color.line,
	},
	label: {
		paddingInline: space.md,
		paddingTop: space.sm,
		paddingBottom: space.xs,
		fontSize: font.meta,
		fontWeight: weight.medium,
		color: color.muted,
	},
	entry: {
		boxSizing: "border-box",
		display: "flex",
		alignItems: "center",
		gap: space.md,
		width: "100%",
		// rows a finger can hit on a touch screen
		height: density.control,
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			":is([data-highlighted])": color.hover,
			":is([data-popup-open])": color.hover,
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: { default: "pointer", ":is([data-disabled])": "not-allowed" },
		opacity: { default: 1, ":is([data-disabled])": state.disabled },
		outline: { default: "none", ":focus": "2px solid transparent" },
		userSelect: "none",
	},
	danger: { color: color.danger },
	gutter: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 16,
		// one line high, so the mark of a row with a description sits beside its label
		height: "1lh",
		flexShrink: 0,
		color: color.fg,
	},
	// a row's mark: a status ring, a face; the label after it says what it is
	glyph: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 16,
		flexShrink: 0,
	},
	entryLabel: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	// a row with a description grows to two lines
	entryTall: {
		height: "auto",
		minHeight: density.control,
		alignItems: "flex-start",
		paddingBlock: space.sm,
	},
	entryText: { display: "flex", flexDirection: "column", gap: 1, flexGrow: 1, minWidth: 0 },
	description: {
		color: color.muted,
		fontSize: font.sm,
		lineHeight: leading.label,
		whiteSpace: "normal",
	},
	shortcut: {
		flexShrink: 0,
		color: color.faint,
		fontFamily: "inherit",
		fontSize: font.xs,
		letterSpacing: tracking.caps,
	},
	more: { flexShrink: 0, color: color.faint, fontSize: font.base, lineHeight: leading.solid },
	mark: { width: 12, height: 12 },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 1.75 / 1.5)`,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	dot: { width: 6, height: 6, borderRadius: corner.pill, backgroundColor: "currentColor" },
	// a preview: drawn in place, at rest
	still: {
		transitionProperty: "none",
		width: "max-content",
		maxHeight: "none",
		overflowY: "visible",
	},
	stillEntry: { cursor: "default" },
	// the search field, edge to edge across the top of the popup
	search: {
		boxSizing: "border-box",
		display: "block",
		width: `calc(100% + 2 * ${space.xs})`,
		height: density.control,
		marginTop: `calc(-1 * ${space.xs})`,
		marginInline: `calc(-1 * ${space.xs})`,
		marginBottom: space.xs,
		paddingInline: space.lg,
		borderWidth: 0,
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		outline: { default: "none", ":focus": "2px solid transparent" },
		"::placeholder": { color: color.faint },
		// stays at the top while a long menu scrolls under it
		position: "sticky",
		top: `calc(-1 * ${space.xs})`,
		zIndex: 1,
		backgroundColor: color.overlay,
	},
	empty: { paddingInline: space.md, paddingBlock: space.sm, fontSize: font.sm, color: color.faint },
})

// A pointer at rest doesn't take the highlight from the keyboard. When a menu or a list of options
// (the editor's `/` menu, a picker's) opens, or a key moves the highlight, under a still pointer, the
// browser reports the pointer entering (or leaving) the row now under it, and the list would
// highlight that row over the one the keys chose. After a key, those reports are dropped until the
// pointer really moves. A right click counts too: its menu opens under the pointer, and the row it
// lands on (often a submenu) shouldn't light up and open on its own. It runs wherever this module loads.
const ROWS = '[data-menu-popup] [data-menu-item], [role="listbox"] [role="option"]'
const ignoreRestingPointer = (view: Window) => {
	let keyed = false
	let x = Number.NaN
	let y = Number.NaN
	view.addEventListener("keydown", () => (keyed = true), { capture: true, passive: true })
	view.addEventListener("contextmenu", () => (keyed = true), { capture: true, passive: true })
	view.addEventListener(
		"pointermove",
		(event) => {
			if (event.clientX !== x || event.clientY !== y) {
				keyed = false
			}
			x = event.clientX
			y = event.clientY
		},
		{ capture: true, passive: true },
	)
	const drop = (event: MouseEvent) => {
		if (!keyed || !isElement(event.target) || event.target.closest(ROWS) === null) {
			return
		}
		// a real move reports where the pointer went; a pointer this page hasn't seen move is at rest
		const moved = !Number.isNaN(x) && (event.clientX !== x || event.clientY !== y)
		if (moved) {
			keyed = false
		} else {
			event.stopPropagation()
		}
	}
	// the window hears the capture phase before the document, where the host hands items their handlers
	for (const type of ["pointerenter", "pointerleave", "mouseenter", "mouseleave"] as const) {
		view.addEventListener(type, drop, { capture: true })
	}
}
if (typeof window !== "undefined") {
	ignoreRestingPointer(window)
}

/** Whether any row needs the indicator column, so every label lines up with it. */
const checkable = (entries: ReadonlyArray<MenuEntry>) =>
	entries.some((e) => e._tag === "Checkbox" || e._tag === "Radio")

type KitMenuParts<M> = Parameters<Parameters<typeof KitMenu<M>>[1]["view"]>[0]

/** The parts a menu's rows are drawn with: a context menu has them too. */
type KitRowParts<M> = Pick<
	KitMenuParts<M>,
	| "item"
	| "checkboxItem"
	| "checkboxItemIndicator"
	| "radioGroup"
	| "radioItem"
	| "radioItemIndicator"
	| "separator"
>

const Tick = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({ viewBox: "0 0 12 12", "aria-hidden": "true", ...sx(styles.mark) })
		.children(h.path.attrs({ d: "M2.25 6.25l2.5 2.5 5-5.5", ...sx(styles.stroke) }))

/** A row's mark, hidden from assistive technology: its label says the same. */
const GlyphMark = <M>(h: Html.H<M>, glyph: Glyph | undefined) =>
	glyph !== undefined &&
	h.span.attrs({ "aria-hidden": "true", ...sx(styles.glyph) }).children(GlyphView(h, glyph, 16))

/** A row's label, with its description under it when it has one. */
const EntryLabel = <M>(h: Html.H<M>, label: string, description: string | undefined) =>
	description === undefined
		? h.span.attrs(sx(styles.entryLabel)).children(label)
		: h.span
				.attrs(sx(styles.entryText))
				.children(
					h.span.attrs(sx(styles.entryLabel)).children(label),
					h.span.attrs(sx(styles.description)).children(description),
				)

/** The rows of one menu, drawn with that menu's parts. */
const Rows = <M>(
	h: Html.H<M>,
	menu: KitRowParts<M>,
	entries: ReadonlyArray<FlatEntry>,
	gutter: boolean,
	submenu?: (entry: typeof MenuSubmenu.Type) => ReturnType<typeof KitMenu<M>>,
) => {
	const shortcut = (keys: string | undefined) =>
		keys !== undefined &&
		h.kbd
			.attrs({ "aria-hidden": "true", dir: "ltr", ...sx(styles.shortcut) })
			.children(formatKeys(keys))
	const blank = gutter && h.span.attrs({ "aria-hidden": "true", ...sx(styles.gutter) })
	const row = (entry: MenuEntry, index: number) => {
		switch (entry._tag) {
			case "Separator":
				return menu.separator(h.div.key(`separator-${index}`)).attrs(sx(styles.separator))
			case "Label":
				return h.div
					.key(`label-${index}`)
					.attrs({ role: "presentation", ...sx(styles.label) })
					.children(entry.label)
			case "Item":
				return menu
					.item({ element: h.div, value: entry.value })
					.attrs({
						"aria-keyshortcuts":
							entry.shortcut === undefined ? undefined : ariaShortcut(entry.shortcut),
						...sx(
							motionStyles.highlightFade,
							styles.entry,
							entry.description !== undefined && styles.entryTall,
							entry.tone === "danger" && styles.danger,
						),
					})
					.children(
						blank,
						GlyphMark(h, entry.glyph),
						EntryLabel(h, entry.label, entry.description),
						shortcut(entry.shortcut),
					)
			case "Checkbox":
				return menu
					.checkboxItem({ element: h.div, value: entry.value })
					.attrs({
						"aria-keyshortcuts":
							entry.shortcut === undefined ? undefined : ariaShortcut(entry.shortcut),
						...sx(
							motionStyles.highlightFade,
							styles.entry,
							entry.description !== undefined && styles.entryTall,
						),
					})
					.children(
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.gutter) })
							.children(
								menu
									.checkboxItemIndicator({ element: h.span, value: entry.value })
									?.children(Tick(h)),
							),
						GlyphMark(h, entry.glyph),
						EntryLabel(h, entry.label, entry.description),
						shortcut(entry.shortcut),
					)
			case "Radio":
				return menu
					.radioGroup(h.div.key(`radio-${entry.group}`))
					.attrs({ "aria-label": entry.label ?? entry.group })
					.children(
						entry.label !== undefined &&
							h.div.attrs({ "aria-hidden": "true", ...sx(styles.label) }).children(entry.label),
						...entry.options.map((option) => {
							const value = radioValue(entry.group, option.value)
							return menu
								.radioItem({ element: h.div, value })
								.attrs(
									sx(
										motionStyles.highlightFade,
										styles.entry,
										option.description !== undefined && styles.entryTall,
									),
								)
								.children(
									h.span
										.attrs({ "aria-hidden": "true", ...sx(styles.gutter) })
										.children(
											menu.radioItemIndicator({ element: h.span, value })?.attrs(sx(styles.dot)),
										),
									GlyphMark(h, option.glyph),
									EntryLabel(h, option.label, option.description),
									shortcut(option.shortcut),
								)
						}),
					)
			case "Submenu":
				return submenu?.(entry) ?? null
		}
	}
	return (entries as ReadonlyArray<MenuEntry>).map(row)
}

/** What `menuRows` sends up: a pick, and a submenu asking to open or close. */
export interface MenuRowsOptions<M> {
	/** the value of the submenu that's open, or null */
	readonly submenu: string | null
	/** an item picked, with a checkbox's new state; undefined sends nothing */
	readonly pick: (value: string, checked: boolean | undefined) => M | undefined
	/** the submenu with this value asks to open */
	readonly openSubmenu: (value: string) => M
	/** and to close: alone, or with the whole menu, as a pick in it does */
	readonly closeSubmenu: (value: string, closes: "submenu" | "menu") => M
}

/**
 * Every row of a menu, submenus included, drawn with a kit menu's parts. Menu draws its popup with
 * it, and so does anything else that opens the same entries: a context menu.
 */
export const menuRows = <M>(
	h: Html.H<M>,
	menu: KitRowParts<M>,
	entries: ReadonlyArray<MenuEntry>,
	options: MenuRowsOptions<M>,
) => {
	const gutter = checkable(entries)
	const onEmit = {
		Picked: ({
			value,
			checked,
		}: {
			readonly value: string
			readonly checked?: boolean | undefined
		}) => options.pick(value, checked),
		Highlighted: () => undefined,
		RequestedQuery: () => undefined,
		Settled: () => undefined,
	}
	return Rows(h, menu, entries as ReadonlyArray<FlatEntry>, gutter, (entry) =>
		KitMenu(h, {
			key: entry.value,
			props: {
				open: options.submenu === entry.value,
				items: itemsOf(entry.entries),
				parentItem: entry.value,
				// resting on the row opens it: a pointer passing over on its way down doesn't
				delay: 150,
			},
			onEmit: {
				...onEmit,
				RequestedOpen: () => options.openSubmenu(entry.value),
				RequestedClose: ({ reason }) =>
					options.closeSubmenu(
						entry.value,
						reason === "item-press" || reason === "outside-press" ? "menu" : "submenu",
					),
			},
			view: (submenu) =>
				h.div.key(`submenu-${entry.value}`).children(
					menu
						.item({ element: submenu.submenuTrigger(h.div), value: entry.value })
						.attrs(sx(motionStyles.highlightFade, styles.entry))
						.children(
							gutter && h.span.attrs({ "aria-hidden": "true", ...sx(styles.gutter) }),
							GlyphMark(h, entry.glyph),
							h.span.attrs(sx(styles.entryLabel)).children(entry.label),
							entry.shortcut !== undefined &&
								h.kbd
									.attrs({ "aria-hidden": "true", dir: "ltr", ...sx(styles.shortcut) })
									.children(formatKeys(entry.shortcut)),
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.more, mirrorInRtl) })
								.children("›"),
						),
					submenu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							submenu
								.popup(h.div)
								.attrs(sx(motionStyles.popup, styles.popup))
								.children(
									...(submenu.mounted || options.submenu === entry.value
										? Rows(h, submenu, entry.entries, checkable(entry.entries))
										: []),
								),
						),
				),
		}),
	)
}

/** The popup's look, for a menu drawn by another kit part. */
export const menuPopupStyle = { positioner: styles.positioner, popup: styles.popup } as const

/** A menu trigger's looks, for a trigger drawn by another kit part: quiet at rest, and open. */
export const menuTriggerStyle = { quiet: styles.triggerQuiet, open: styles.triggerOpen } as const

/** "mod+k" as `aria-keyshortcuts` writes it: "Meta+K" (it names keys, not symbols). */
export const ariaShortcut = (keys: string) =>
	formatKeys(keys, { mac: false })
		.split("+")
		.map(
			(key) =>
				({ Ctrl: "Control", "⌘": "Meta", Win: "Meta", Esc: "Escape", "↵": "Enter" })[key] ?? key,
		)
		.join("+")

/**
 * A menu button. Its component name differs from the kit's `Menu` it draws, so the two never read
 * each other as a parent menu.
 */
export const Menu = /* @__PURE__ */ Html.component(MenuLogic).make({
	view: (h, model) => {
		const props = h.props
		const events = {
			Picked: ({
				value,
				checked,
			}: {
				readonly value: string
				readonly checked?: boolean | undefined
			}) => MenuMessage.PickedMenuItem({ value, checked }),
			Highlighted: () => undefined,
			RequestedQuery: ({ query }: { readonly query: string }) =>
				props.search === undefined ? undefined : MenuMessage.TypedMenuQuery({ query }),
			Settled: () => undefined,
		}
		// with a search typed, one flat list of what it finds
		const searching = props.search !== undefined && model.query.trim() !== ""
		const found = searching ? searchFound(props.entries, model.query) : null
		return KitMenu(h, {
			props: {
				open: model.open,
				// while searching, every item it can find, each under the words it's found by; the kit filters them
				items: searching ? searchItems(props.entries) : itemsOf(props.entries),
				...(props.search === undefined ? {} : { query: model.query, autoHighlight: true }),
				disabled: props.disabled === true,
				side: props.side ?? "bottom",
				align: props.align ?? "start",
				sideOffset: 4,
				// beside the button it stays beside it: it slides along to fit, never over the button's row
				...(props.side === "inline-start"
					? {
							collisionAvoidance: {
								side: "none",
								align: "shift",
								fallbackAxisSide: "none",
							} as const,
						}
					: {}),
			},
			onEmit: {
				...events,
				RequestedOpen: () => MenuMessage.RequestedOpenMenu(),
				RequestedClose: () => MenuMessage.RequestedCloseMenu(),
			},
			view: (menu) =>
				// an icon button's box is its own, not a text line's: it lines up with the buttons beside it
				h.div.attrs(sx(props.iconOnly === true && styles.iconRoot)).children(
					menu
						.trigger({ element: h.button })
						.attrs({
							"aria-label":
								props.names !== undefined
									? `${props.names}: ${props.label}`
									: props.iconOnly === true
										? props.label
										: undefined,
							title: props.hint,
							tabindex: props.tabbable === false ? "-1" : undefined,
							...sx(
								...buttonStyle({
									size: props.size === "xs" ? "sm" : (props.size ?? "md"),
									emphasis: props.emphasis ?? "outline",
									iconOnly: props.iconOnly === true,
								}),
								props.size === "xs" && styles.xs,
								props.iconOnly !== true && props.size !== "xs" && styles.touchTarget,
								model.open && styles.triggerOpen,
								props.quiet === true && !model.open && styles.triggerQuiet,
							),
						})
						.children(
							...(props.iconOnly === true
								? [
										props.icon === "chevron"
											? h.svg
													.attrs({
														viewBox: "0 0 12 12",
														"aria-hidden": "true",
														...sx(styles.chevronIcon),
													})
													.children(h.path.attrs({ d: "M3 4.75l3 3 3-3", ...sx(styles.stroke) }))
											: props.icon === "grip"
												? Grip(h, styles.chevronIcon)
												: props.icon === "sliders"
													? h.svg
															.attrs({
																viewBox: "0 0 24 24",
																"aria-hidden": "true",
																...sx(styles.markIcon),
															})
															.children(h.path.attrs({ d: slidersMark }))
													: props.icon !== undefined && props.icon in iconPaths
														? h.svg
																.attrs({
																	viewBox: "0 0 24 24",
																	"aria-hidden": "true",
																	...sx(styles.markIcon),
																})
																.children(
																	h.path.attrs({
																		d: iconPaths[props.icon as keyof typeof iconPaths],
																	}),
																)
														: h.span.attrs({ "aria-hidden": "true" }).children(props.icon ?? "⋯"),
									]
								: [
										props.label,
										h.svg
											.attrs({ viewBox: "0 0 12 12", "aria-hidden": "true", ...sx(styles.chevron) })
											.children(h.path.attrs({ d: "M3 4.75l3 3 3-3", ...sx(styles.stroke) })),
									]),
						),
					menu
						.positioner(h.div)
						.attrs(sx(styles.positioner))
						.children(
							menu
								.popup(h.div)
								.attrs(sx(motionStyles.popup, styles.popup))
								.children(
									...(() => {
										// rows from the render that opens it, so focus lands on one at once and a key pressed
										// right after opening reaches the menu
										const rows =
											found !== null
												? [
														...Rows(h, menu, found, checkable(found)),
														menu
															.empty(h.div)
															?.attrs(sx(styles.empty))
															.children(props.search?.empty),
													]
												: menu.mounted || model.open
													? menuRows(h, menu, props.entries, {
															submenu: model.submenu,
															pick: (value, checked) =>
																MenuMessage.PickedMenuItem({ value, checked }),
															openSubmenu: (value) => MenuMessage.RequestedOpenSubmenu({ value }),
															closeSubmenu: (value) => MenuMessage.RequestedCloseSubmenu({ value }),
														})
													: []
										return props.search === undefined
											? rows
											: [
													menu.input(h.input).attrs({
														placeholder: props.search.placeholder,
														"aria-label": props.search.placeholder,
														autocomplete: "off",
														spellcheck: "false",
														...sx(styles.search),
													}),
													menu.list(h.div).children(...rows),
												]
									})(),
								),
						),
				),
		})
	},
})

/**
 * A menu drawn as it looks open, with no behaviour: for a docs page, an empty state or a picture of a
 * feature. It's hidden from assistive technology and takes no input; `highlighted` names the item drawn
 * under the pointer. Use `Menu` for a menu people use.
 */
export const MenuPreview = <M>(
	h: Html.H<M>,
	options: {
		/** the items to draw, as `Menu` takes them */
		readonly entries: ReadonlyArray<MenuEntry>
		/** the value of the item drawn as highlighted, as if the pointer were on it */
		readonly highlighted?: string
	},
) => {
	const gutter = checkable(options.entries)
	const blank = () => gutter && h.span.attrs(sx(styles.gutter))
	const shortcut = (keys: string | undefined) =>
		keys !== undefined &&
		h.kbd.attrs({ dir: "ltr", ...sx(styles.shortcut) }).children(formatKeys(keys))
	const highlight = (value: string) =>
		value === options.highlighted ? { "data-highlighted": "" } : {}
	const row = (entry: (typeof options.entries)[number], index: number) => {
		switch (entry._tag) {
			case "Separator":
				return [h.div.key(`separator-${index}`).attrs(sx(styles.separator))]
			case "Label":
				return [h.div.key(`label-${index}`).attrs(sx(styles.label)).children(entry.label)]
			case "Item":
				return [
					h.div
						.key(entry.value)
						.attrs({
							...highlight(entry.value),
							...(entry.disabled === true ? { "data-disabled": "" } : {}),
							...sx(
								motionStyles.highlightFade,
								styles.entry,
								styles.stillEntry,
								entry.tone === "danger" && styles.danger,
							),
						})
						.children(
							blank(),
							h.span.attrs(sx(styles.entryLabel)).children(entry.label),
							shortcut(entry.shortcut),
						),
				]
			case "Checkbox":
				return [
					h.div
						.key(entry.value)
						.attrs({
							...highlight(entry.value),
							...sx(motionStyles.highlightFade, styles.entry, styles.stillEntry),
						})
						.children(
							h.span.attrs(sx(styles.gutter)).children(entry.checked && Tick(h)),
							h.span.attrs(sx(styles.entryLabel)).children(entry.label),
							shortcut(entry.shortcut),
						),
				]
			case "Radio":
				return [
					entry.label !== undefined &&
						h.div.key(`radio-label-${entry.group}`).attrs(sx(styles.label)).children(entry.label),
					...entry.options.map((option) =>
						h.div
							.key(`radio-${entry.group}-${option.value}`)
							.attrs({
								...highlight(option.value),
								...sx(motionStyles.highlightFade, styles.entry, styles.stillEntry),
							})
							.children(
								h.span
									.attrs(sx(styles.gutter))
									.children(option.value === entry.value && h.span.attrs(sx(styles.dot))),
								h.span.attrs(sx(styles.entryLabel)).children(option.label),
							),
					),
				]
			case "Submenu":
				return [
					h.div
						.key(entry.value)
						.attrs({
							...highlight(entry.value),
							...sx(motionStyles.highlightFade, styles.entry, styles.stillEntry),
						})
						.children(
							blank(),
							h.span.attrs(sx(styles.entryLabel)).children(entry.label),
							h.span.attrs(sx(styles.more)).children("›"),
						),
				]
		}
	}
	return h.div
		.attrs({
			"aria-hidden": "true",
			inert: "",
			"data-still": "",
			...sx(motionStyles.popup, styles.popup, styles.still),
		})
		.children(...options.entries.flatMap(row))
}
