import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import { roundButton } from "./ListToolbar.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
} from "./ui/uicontext/components/ChoicePicker.ts"
import type { ChoicePickerItem } from "./ui/uicontext/components/ChoicePicker.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { tint } from "./ui/uicontext/components/tints.stylex.ts"
import {
	color,
	corner,
	density,
	font,
	space,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// A list's filter as it is drawn, whatever it filters: the round button and its menu (a field, then
// that field's values), and the row of chips saying what is kept. The issues' list (FilterBar.ts)
// and the runs' list (RunFilterBar.ts) each say their own fields.

const styles = stylex.create({
	// the trigger and its menu: one button in the toolbar
	bar: { display: "flex", alignItems: "center", gap: 6 },
	// What is chosen, a full-width bar of its own under the toolbar, only while a filter is set: a chip
	// per filter, a "+", and at the end Clear and Save. A chip is one round outlined pill split by
	// hairlines into its field, "is", its value and its remove: one height and one type size on
	// every list.
	row: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		paddingInline: 10,
		paddingBlock: space.sm,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		backgroundColor: color.raised,
		flexShrink: 0,
	},
	chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	ends: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		marginInlineStart: "auto",
		flexShrink: 0,
	},
	chip: {
		display: "inline-flex",
		alignItems: "stretch",
		height: density.control,
		maxWidth: "100%",
		boxSizing: "border-box",
		overflow: "hidden",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.pill,
		backgroundColor: color.panel,
		fontSize: font.sm,
		whiteSpace: "nowrap",
	},
	part: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		minWidth: 0,
		paddingInline: space.md,
		borderWidth: 0,
		backgroundColor: "transparent",
		fontFamily: "inherit",
		fontSize: "inherit",
		color: color.fg,
	},
	apart: {
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	field: { color: color.muted },
	value: {
		fontWeight: weight.medium,
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	inset: { height: "100%" },
	typed: {
		width: 140,
		height: "100%",
		fontWeight: weight.medium,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	mark: { width: 14, textAlign: "center", fontSize: font.xs, color: color.faint },
	// a control in a chip, set off from the part before it
	control: { display: "inline-flex", alignItems: "stretch", minWidth: 0 },
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	remove: {
		display: "grid",
		placeItems: "center",
		width: 28,
		padding: 0,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		flexShrink: 0,
	},
	add: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.pill,
		backgroundColor: { default: "transparent", ":hover": tint.fgWash },
		color: color.muted,
		cursor: "pointer",
	},
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
	},
	popup: { outline: { default: "none", ":focus": "none", ":focus-visible": "none" } },
})

/** One field the list is narrowed by, as its chip says it. */
export interface FilterChip<K extends string, M = never, R = never> {
	readonly key: K
	readonly label: string
	/** the field's mark: an icon, or the short mark its kind has in a table's header */
	readonly icon: IconName | { readonly mark: string }
	/** what it keeps: "Todo, In progress" */
	readonly words: string
	/** the same, drawn: the pills of the choices it keeps */
	readonly drawn?: View.Input<M, R>
	/** "is" between the field and its words; without it they are a sentence of their own */
	readonly is: boolean
	/** turned round: "is not" */
	readonly not?: boolean
	/**
	 * a filter asked in more ways than "is" and "is not": the control that says how, and the one
	 * that holds what it compares with. With no `value` of its own, it is picked from the menu as
	 * any other; null for a test that compares with nothing ("is empty")
	 */
	readonly asks?: { readonly how: View.Input<M, R>; readonly value?: View.Input<M, R> | null }
}

/** A value control inside a chip: a part of it, with no box of its own. */
export const chipValue = (empty: boolean) =>
	sx(styles.part, styles.value, styles.inset, empty && styles.field)
/** The same for one that is typed in. */
export const chipInput = () => sx(styles.part, styles.typed)
/** What a chip says in place of its controls: why its filter is not applied. */
export const chipNote = <M>(h: Html.H<M>, words: string) =>
	h.span.attrs(sx(styles.part, styles.field)).children(words)

/**
 * What is chosen, as a bar of its own under the toolbar: a chip per filter (its field, "is", its
 * value, its remove), a "+" that adds another, and at the end Clear and what the list adds (Save).
 * Nothing is drawn while nothing narrows the list, unless `kept`. The value reopens the filter's menu at that field.
 */
export const FilterChipRow = <M, K extends string, R = never>(
	h: Html.H<M>,
	options: {
		readonly chips: ReadonlyArray<FilterChip<K, M, R>>
		readonly removed: (key: K) => M
		readonly reopened: (key: K) => M
		readonly added: M
		readonly cleared: M
		/** after the chips: controls for a value that is not picked from a menu, such as two days */
		readonly more?: View.Input<M, R>
		/** at the end, after Clear */
		readonly end?: View.Content<M, R> | null
		/** drawn with no chip too: a saved view's filters taken off, so its Save stays on screen */
		readonly kept?: boolean
		/** the reader may not change them: each is said, with nothing to press */
		readonly fixed?: boolean
	},
) =>
	(options.chips.length > 0 || options.kept === true) &&
	h.div.attrs({ role: "group", "aria-label": "Filters", ...sx(styles.row) }).children(
		h.div.attrs(sx(styles.chips)).children(
			...options.chips.map(({ key, label, icon, words, drawn, is, not, asks }) =>
				h.span
					.key(key)
					.attrs({
						...(asks === undefined ? {} : { role: "group", "aria-label": `${label} filter` }),
						...sx(styles.chip),
					})
					.children(
						h.span
							.attrs(sx(styles.part, styles.field))
							.children(
								typeof icon === "string"
									? FrameIcon(h, icon, 14)
									: h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children(icon.mark),
								label,
							),
						is &&
							h.span
								.attrs(sx(styles.part, styles.apart, styles.field))
								.children(not === true ? "is not" : "is"),
						asks !== undefined && h.span.attrs(sx(styles.control, styles.apart)).children(asks.how),
						asks?.value !== undefined &&
							asks.value !== null &&
							h.span.attrs(sx(styles.control, styles.apart)).children(asks.value),
						asks?.value === undefined &&
							h.button
								.attrs({
									type: "button",
									"aria-label": `Change the ${label.toLowerCase()} filter: ${words}`,
									...sx(styles.part, styles.apart, styles.value),
								})
								.on("click", options.reopened(key))
								.children(drawn ?? h.span.attrs(sx(styles.words)).children(words)),
						options.fixed !== true &&
							h.button
								.attrs({
									type: "button",
									"aria-label": `Remove the ${label.toLowerCase()} filter`,
									title: `Remove the ${label.toLowerCase()} filter`,
									...sx(styles.remove, styles.apart),
								})
								.on("click", options.removed(key))
								.children(FrameIcon(h, "close", 12)),
					),
			),
			options.more,
			options.fixed !== true &&
				h.button
					.attrs({
						type: "button",
						"aria-label": "Add a filter",
						title: "Add a filter",
						...sx(styles.add),
					})
					.on("click", options.added)
					.children(FrameIcon(h, "plus", 14)),
		),
		h.div
			.attrs(sx(styles.ends))
			.children(
				options.chips.length > 0 &&
					options.fixed !== true &&
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", options.cleared)
						.children("Clear"),
				options.end,
			),
	)

export interface FilterButtonMessages<M> {
	readonly opened: M
	readonly closed: M
	readonly typed: (query: string) => M
	readonly picked: (value: string) => M
}

/** The toolbar's Filter button and its menu: the fields, or one field's values. */
export const FilterButton = <M>(
	h: Html.H<M>,
	options: {
		readonly open: boolean
		/** closed by a pick that put the caret elsewhere: it is left there, not brought back here */
		readonly caretLeft?: boolean
		/** a filter is set */
		readonly lit: boolean
		readonly query: string
		readonly items: ReadonlyArray<ChoicePickerItem>
		/** the value of a field's empty choice */
		readonly none: string
		/** the field whose values are listed; left out while the fields are */
		readonly field: string | undefined
		/** a pick leaves the menu open */
		readonly multi: boolean
		/** the key that opens it, where the page takes one */
		readonly shortcut?: string | undefined
		readonly messages: FilterButtonMessages<M>
	},
) => {
	const { open, items, field, messages, shortcut } = options
	const triggerId = h.id("filter")
	return Menu(h, {
		props: {
			open,
			triggerId: open ? triggerId : null,
			finalFocus: options.caretLeft !== true,
			items,
			query: options.query,
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			RequestedClose: () => messages.closed,
			// a digit typed into the empty search picks the choice it is drawn beside, as in every picker
			RequestedQuery: ({ query }) => {
				const value = digitPick(items, options.none, options.query, query)
				return value === undefined ? messages.typed(query) : messages.picked(value)
			},
			Picked: ({ value }) => messages.picked(value),
		}),
		view: (parts) => {
			// where focus comes back as the menu closes, by Escape or a pick: the menu looks for its
			// trigger, but the closing render has already made this a plain button again, so without the
			// mark focus stays in the leaving menu's field and the next key (C for New issue) is typed
			// there, lost
			const add = parts.finalFocus(h.button).attrs({
				type: "button",
				"aria-haspopup": "menu",
				"aria-label": "Filter",
				title: "Filter",
				"aria-keyshortcuts": shortcut,
				id: open ? triggerId : undefined,
				// the toolbar's round button, one size with Display
				...sx(roundButton.base, (options.lit || open) && roundButton.lit),
			})
			return h.div.attrs(sx(styles.bar)).children(
				(open ? parts.trigger({ element: add }) : add.on("click", messages.opened)).children(
					FrameIcon(h, "filter", 16),
				),
				parts
					.positioner(h.div)
					.attrs(sx(styles.positioner))
					.children(
						parts
							.popup(h.div)
							.attrs(sx(choicePickerStyle.popup, styles.popup))
							.children(
								...ChoicePicker(h, parts, {
									label: field ?? "Filter",
									placeholder: field === undefined ? "Filter by…" : `${field} is…`,
									// the key that opens this menu, as the field list says
									shortcut: open && field === undefined ? shortcut : undefined,
									items,
									none: options.none,
									multi: options.multi,
									// a field is opened, not ticked: only values draw a box
									marks: field !== undefined,
									empty: "No matches",
								}),
							),
					),
			)
		},
	})
}
