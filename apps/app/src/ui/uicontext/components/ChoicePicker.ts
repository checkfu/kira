import { Mount } from "effect/ui"
import type { Renderer } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Effect, Stream } from "effect"
import type { Menu as KitMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import type { Glyph } from "./domain/Glyph.ts"
import { choiceDigits } from "./ChoicePicker.core.ts"
import type { ChoicePickerItem } from "./ChoicePicker.core.ts"
import { GlyphView } from "./Glyph.ts"
import { motionStyles } from "./Motion.ts"
import { Kbd } from "./Kbd.ts"
import { sx } from "./Sx.ts"
import { color, corner, density, elevation, font, space, stroke, weight } from "./tokens.stylex.ts"

// ChoicePicker: the popup a field's key or chip opens: Status, Priority, Assignee, Labels. A search
// field across the top, with the field's key in a box at its end; then the choices, 32px each with a
// rounded highlight inset from the edge. The current choice carries a ✓, and each one its digit on the
// right: an empty choice ("No priority") is 0, the rest count from 1, and typing a digit into the
// empty search picks that choice at once. A field that holds several (labels) draws a box per choice.
//
// It draws inside a kit Menu's popup; the list, the record board and the detail panel each open it
// on their own trigger and pass the Menu's parts:
//
//   menu.popup(h.div).attrs(sx(choicePickerStyle.popup)).children(
//     ...ChoicePicker(h, menu, { label: "Status", placeholder: "Set status…", shortcut: "s", items, none: ":none" }),
//   )
//
// A field with `create` ("New label") offers one more row while the search names no choice: the
// name as typed, to add as a new one. Add it with `newChoiceItem` and look for `NEW_CHOICE` in picks:
//
//   const items = [...choices, ...newChoiceItem(field, model.query)]
//   value === NEW_CHOICE ? $.emit(Events.RequestedNewChoice({ key, label: model.query.trim(), items })) : pick(value)
//
// and read a typed digit in the Menu's `RequestedQuery`:
//
//   const value = digitPick(items, ":none", model.query, query)
//   value === undefined ? $.evolve({ query }) : pick(value)

export {
	alsoItems,
	type ChoicePickerItem,
	choiceDigits,
	digitPick,
	menuPick,
	NEW_CHOICE,
	newChoiceItem,
} from "./ChoicePicker.core.ts"

type KitMenuParts<M> = Parameters<Parameters<typeof KitMenu<M>>[1]["view"]>[0]

export interface ChoicePickerOptions {
	/** the field's name, for the search field's accessible name: "Status" */
	readonly label: string
	/** the search field's placeholder: "Set status…" */
	readonly placeholder: string
	/** the field's key, in a box at the end of the search field: "s" */
	readonly shortcut?: string | undefined
	readonly items: ReadonlyArray<ChoicePickerItem>
	/** the value of the empty choice ("No priority"), numbered 0 */
	readonly none: string
	/** a box per choice, ticked or not, and picks leave the popup open */
	readonly multi?: boolean | undefined
	/**
	 * With `multi`, `false` draws no box: each choice opens something (a filter's fields) rather than
	 * being ticked, and shows a chevron to say so. Picks still leave the popup open. Boxes by default.
	 */
	readonly marks?: boolean | undefined
	/** `false` draws no digit beside a choice, for a list whose search takes numbers. Drawn by default. */
	readonly digits?: boolean | undefined
	/** shown when the search matches nothing: "No matches" */
	readonly empty: string
	/** the search field's name, so the update that opens the picker by a key can focus it (`focusOpened`) */
	readonly field?: Renderer.Ref<HTMLInputElement> | undefined
}

const styles = stylex.create({
	popup: {
		width: 248,
		overflow: "hidden",
		borderRadius: corner.popover,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.overlay,
		color: color.fg,
		boxShadow: elevation.menu,
	},
	search: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingInlineEnd: space.md,
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	input: {
		boxSizing: "border-box",
		flexGrow: 1,
		minWidth: 0,
		height: density.field,
		paddingInline: space.lg,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		outline: { default: "none", ":focus": "2px solid transparent" },
		"::placeholder": { color: color.faint },
	},
	list: { maxHeight: 296, overflowY: "auto", overscrollBehavior: "contain", padding: space.xs },
	// 32px rows; the highlight is a rounded pill inset from the popup's edge
	item: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		height: density.control,
		paddingInline: space.sm,
		borderRadius: corner.control,
		fontSize: font.sm,
		cursor: "default",
		outline: { default: "none", ":focus": "2px solid transparent" },
		backgroundColor: { default: "transparent", ":is([data-highlighted])": color.hover },
	},
	glyph: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 16,
		flexShrink: 0,
	},
	text: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	check: { width: 14, flexShrink: 0, textAlign: "center", color: color.fg, fontSize: font.sm },
	// dim words after the label that tell like-named choices apart
	hint: { flexShrink: 0, color: color.faint, fontSize: font.xs, whiteSpace: "nowrap" },
	digit: {
		width: 12,
		flexShrink: 0,
		textAlign: "end",
		color: color.faint,
		fontSize: font.xs,
		fontVariantNumeric: "tabular-nums",
	},
	// a choice in a field that holds several: a box, filled when the record has it
	box: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 14,
		height: 14,
		flexShrink: 0,
		borderRadius: `calc(${corner.control} - 4px)`,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		color: "transparent",
		fontSize: font.xxs,
		lineHeight: 1,
	},
	boxOn: { borderColor: color.accent, backgroundColor: color.accent, color: color.accentFg },
	empty: { padding: space.md, color: color.faint, fontSize: font.sm },
	// what the choices under it are: "Bots"
	heading: {
		paddingInline: space.sm,
		paddingBlockStart: space.sm,
		paddingBlockEnd: space.xs,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: weight.medium,
	},
	// where a choice that opens something leads, at the row's end
	chevron: { width: 12, height: 12, flexShrink: 0, color: color.faint },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.5,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	plus: { width: 16, flexShrink: 0, textAlign: "center", color: color.muted },
	lead: { flexShrink: 0, color: color.muted },
	name: { fontWeight: weight.medium },
})

/**
 * Enter on a search takes what it found when nothing is highlighted. The menu highlights its first
 * match as the search changes, from the rows it holds then: a row the new search draws (the
 * new-choice row, or "Title contains ..." in a filter's menu) is not among them, so with nothing
 * highlighted Enter presses the new-choice row, or else the first choice the search leaves.
 */
export const rowEnterPresses = <Row>(
	popup: { readonly querySelector: (selector: string) => Row | null },
	typed: boolean,
): Row | null => {
	if (popup.querySelector("[data-menu-item][data-highlighted]") !== null) {
		return null
	}
	return (
		popup.querySelector("[data-new-choice]") ??
		(typed ? popup.querySelector('[data-menu-item]:not([aria-disabled="true"])') : null)
	)
}

export const EnterAddsChoice = /* @__PURE__ */ Mount.makeStream(
	"ChoicePicker.EnterAddsChoice",
	{},
	(node: HTMLElement) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const keydown = (event: KeyboardEvent) => {
						if (
							event.key !== "Enter" ||
							event.defaultPrevented ||
							event.isComposing ||
							event.shiftKey ||
							event.altKey ||
							event.ctrlKey ||
							event.metaKey
						) {
							return
						}
						const popup = node.parentElement
						if (popup === null) {
							return
						}
						const row = rowEnterPresses<HTMLElement>(
							popup,
							(node.querySelector("input")?.value ?? "").trim() !== "",
						)
						if (row === null) {
							return
						}
						event.preventDefault()
						row.click()
					}
					node.addEventListener("keydown", keydown)
					return () => node.removeEventListener("keydown", keydown)
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/**
 * The button that last opened this picker's menu is where focus goes back when the menu closes.
 * A caller that draws one menu for several buttons (a page's property pickers, its link buttons)
 * makes only the open one the menu's trigger, so the render that closes the menu draws that button
 * plain: the kit's menu then finds no trigger to give focus back to, and focus stays in the popup
 * as it leaves. The kit gives focus to the menu's final-focus mark first, so the last trigger keeps
 * that mark: one rule here, and no caller can draw its buttons in a way that loses it.
 */
export const LastTriggerTakesFocusBack = /* @__PURE__ */ Mount.makeStream(
	"ChoicePicker.LastTriggerTakesFocusBack",
	{},
	(node: HTMLElement) =>
		Stream.callback<never>(() =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const doc = node.ownerDocument
					const view = doc.defaultView
					const popup = node.closest<HTMLElement>("[data-menu-popup]")
					if (view === null || popup === null || popup.id === "") {
						return () => {}
					}
					const id = view.CSS.escape(popup.id)
					// the menu's trigger now, if it has one, is the one mark; with none (the closing render), the last keeps it
					const mark = () => {
						const trigger = doc.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`)
						if (trigger === null) {
							return
						}
						for (const other of doc.querySelectorAll(`[data-final-focus="${id}"]`)) {
							if (other !== trigger) {
								other.removeAttribute("data-final-focus")
							}
						}
						if (trigger.getAttribute("data-final-focus") !== popup.id) {
							trigger.setAttribute("data-final-focus", popup.id)
						}
					}
					mark()
					const observer = new view.MutationObserver(mark)
					observer.observe(doc.documentElement, {
						subtree: true,
						attributes: true,
						attributeFilter: ["data-menu-trigger"],
					})
					return () => observer.disconnect()
				}),
				(cleanup) => Effect.sync(cleanup),
			),
		),
)

/** The popup's look, for the Menu's `popup` part. */
export const choicePickerStyle = { popup: styles.popup } as const

/** The choices by the heading they stand under, in their order: those with none come as they are. */
const choiceGroups = (items: ReadonlyArray<ChoicePickerItem>) => {
	const groups: Array<{ readonly group: string | undefined; items: Array<ChoicePickerItem> }> = []
	for (const item of items) {
		const last = groups.at(-1)
		if (last === undefined || last.group !== item.group) {
			groups.push({ group: item.group, items: [item] })
		} else {
			last.items.push(item)
		}
	}
	return groups
}

/** The search field and the choices, drawn with a kit Menu's parts. */
export const ChoicePicker = <M>(
	h: Html.H<M>,
	menu: KitMenuParts<M>,
	options: ChoicePickerOptions,
) => {
	const digits =
		options.digits === false ? new Map<string, string>() : choiceDigits(options.items, options.none)
	const mark = (glyph: Glyph | undefined) =>
		glyph !== undefined &&
		h.span.attrs({ "aria-hidden": "true", ...sx(styles.glyph) }).children(GlyphView(h, glyph))
	const hint = (words: string | undefined) =>
		words !== undefined && words !== "" && h.span.attrs(sx(styles.hint)).children(words)
	const digit = (value: string) =>
		options.digits !== false &&
		h.span.attrs({ "aria-hidden": "true", ...sx(styles.digit) }).children(digits.get(value) ?? "")
	const row = (item: ChoicePickerItem) =>
		item.create !== undefined
			? menu
					.item({ element: h.div, value: item.value })
					.attrs({ "data-new-choice": "", ...sx(motionStyles.highlightFade, styles.item) })
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.plus) }).children("+"),
						h.span.attrs(sx(styles.lead)).children(item.create),
						h.span.attrs(sx(styles.text, styles.name)).children(item.label),
					)
			: options.multi === true
				? menu
						.checkboxItem({ element: h.div, value: item.value })
						.attrs(sx(motionStyles.highlightFade, styles.item))
						.children(
							options.marks !== false &&
								h.span
									.attrs({
										"aria-hidden": "true",
										...sx(styles.box, item.checked === true && styles.boxOn),
									})
									.children("✓"),
							mark(item.glyph),
							h.span.attrs(sx(styles.text)).children(item.label),
							hint(item.hint),
							digit(item.value),
							options.marks === false &&
								h.svg
									.attrs({
										viewBox: "0 0 12 12",
										"aria-hidden": "true",
										...sx(styles.chevron),
									})
									.children(h.path.attrs({ d: "M4.75 3l3 3-3 3", ...sx(styles.stroke) })),
						)
				: menu
						.item({ element: h.div, value: item.value })
						.attrs({
							"aria-current": item.checked === true ? "true" : undefined,
							...sx(motionStyles.highlightFade, styles.item),
						})
						.children(
							mark(item.glyph),
							h.span.attrs(sx(styles.text)).children(item.label),
							hint(item.hint),
							h.span
								.attrs({ "aria-hidden": "true", ...sx(styles.check) })
								.children(item.checked === true ? "✓" : ""),
							digit(item.value),
						)
	return [
		h.div
			.attrs(sx(styles.search))
			.onMount(EnterAddsChoice({}))
			.children(
				(options.field === undefined
					? menu.input(h.input)
					: menu.input(h.input).ref(options.field)
				).attrs({
					placeholder: options.placeholder,
					"aria-label": options.placeholder,
					autocomplete: "off",
					spellcheck: "false",
					...sx(styles.input),
				}),
				options.shortcut !== undefined && Kbd(h, options.shortcut, { size: "sm" }),
			),
		menu
			.list(h.div)
			.attrs(sx(styles.list))
			.onMount(LastTriggerTakesFocusBack({}))
			.children(
				...choiceGroups(options.items).flatMap(({ group, items }) =>
					group === undefined
						? items.map(row)
						: [
								// with a search that leaves none of its choices, the menu hides it, heading and all
								menu
									.group({ element: h.div, group })
									.children(
										menu
											.groupLabel({ element: h.div, group })
											.attrs(sx(styles.heading))
											.children(group),
										...items.map(row),
									),
							],
				),
				menu.empty(h.div)?.attrs(sx(styles.empty)).children(options.empty),
			),
	]
}
