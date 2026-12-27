import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import {
	ChoicePicker,
	choicePickerStyle,
	digitPick,
} from "./ui/uicontext/components/ChoicePicker.ts"
import { WEEK_STARTS_ON } from "@kira/board/ChosenFilter"
import { choiceItems } from "./ui/uicontext/components/Detail.ts"
import type { ChoicePickerItem } from "./ui/uicontext/components/ChoicePicker.core.ts"
import { alsoItems, newChoiceItem } from "./ui/uicontext/components/ChoicePicker.core.ts"
import { Pill } from "./ui/uicontext/components/Property.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { GlyphView, NoOne } from "./ui/uicontext/components/Glyph.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { DatePicker, datePickerTrigger } from "./ui/uicontext/components/DatePicker.ts"
import type { Day } from "@kira/board/Values"
import { dayLabel, todayIso, dayFromIso, dayToIso, slaLeft } from "./Dates.ts"
import { record } from "./RecordPage.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A record's properties as menus: one trigger a property, one menu that the open one fills.
// The page owns which picker is open and what was typed into it; this draws them and says
// what was opened, typed and picked. An issue's, a project's and a doc's pickers are each a
// list of rows handed to this.

/** The value a menu sends for "none of these". */
export const NONE = ":none"

/** The picker that is open, and what was typed into it. */
interface PickerOpen<K extends string> {
	readonly key: K
	readonly query: string
}

export interface PickerMessages<K extends string, M> {
	readonly opened: (key: K) => M
	readonly closed: M
	readonly typed: (query: string) => M
	readonly picked: (value: string) => M
}

/** What a trigger draws where its value's own mark would be, while it has none. */
export type Unset =
	| { readonly _tag: "Person" }
	| { readonly _tag: "Bars" }
	| { readonly _tag: "Icon"; readonly name: FrameIconName }
	| { readonly _tag: "Dashes" }

/** One property: its field, the value it has, and how it reads with none. */
export interface PickerRow<K extends string> {
	readonly key: K
	readonly field: Property
	/** An inherited value can be read even where other fields can be changed. */
	readonly readOnly?: boolean
	/** the option the trigger shows; "" for none */
	readonly value: string
	/** for a field that holds several: the ones it holds. Each pick then adds or takes one away. */
	readonly values?: ReadonlyArray<string>
	/** the option the open menu marks as chosen, where that is not `value` (a priority of none) */
	readonly current?: string | null
	/** what the record holds in the field its menu offers beside its own (`Property.also`) */
	readonly also?: string | null
	/** the trigger's words while it has no value */
	readonly empty: string
	readonly unset: Unset
	/**
	 * A property that waits behind "Add" in rows until it is set: what "Add" calls it.
	 * Its row shows once it is set, or while it is being picked.
	 */
	readonly addLabel?: string
	/** whether it counts as set, where that is more than having a value */
	readonly set?: boolean
	/**
	 * Words before its value, for a property whose value alone doesn't say what it is ("Runs on:
	 * kira's default"): dim, as an empty one's words are. The trigger is named by them too.
	 */
	readonly lead?: string
	/** what the property is, said on hover */
	readonly tip?: string
	/** what its open menu says, dim, while it has no choices at all and nothing is typed */
	readonly nothing?: string
	/** the icon its trigger shows for a value, where that is not the value's own mark (a project's) */
	readonly icon?: FrameIconName
	/** the heading it stands under in rows, apart from the others: "Labels". Left out, with the rest */
	readonly under?: string
}

// a record's page too narrow for a column of properties: they read as chips, in a wrapping line
const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	pills: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xs, minWidth: 0 },
	// the + after the pills, set off from the last of them and wrapping with them
	more: { marginInlineStart: space.xs },
	chips: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
	rows: {
		display: "flex",
		flexDirection: { default: "column", [NARROW_PAGE]: "row" },
		flexWrap: { default: "nowrap", [NARROW_PAGE]: "wrap" },
		alignItems: { default: "stretch", [NARROW_PAGE]: "center" },
		gap: { default: 0, [NARROW_PAGE]: 6 },
	},
	// a property under a heading of its own; a narrow page's chips stay one wrapping line, with
	// no heading among them
	under: { display: { default: "block", [NARROW_PAGE]: "contents" }, marginBlockStart: 28 },
	heading: { display: { default: "block", [NARROW_PAGE]: "none" } },
	button: {
		display: "inline-flex",
		alignItems: "center",
		gap: 8,
		height: density.control,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		fontWeight: 500,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	chip: {
		paddingInline: 10,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	row: {
		width: { default: "100%", [NARROW_PAGE]: "auto" },
		maxWidth: "100%",
		// a chip on a narrow page is 28px; a finger's is the full control height
		height: {
			default: 32,
			[NARROW_PAGE]: { default: 28, "@media (pointer: coarse)": density.control },
		},
		paddingInline: { default: space.sm, [NARROW_PAGE]: 10 },
		borderRadius: { default: 6, [NARROW_PAGE]: 999 },
		borderWidth: { default: 0, [NARROW_PAGE]: 1 },
		borderStyle: "solid",
		borderColor: color.line,
		textAlign: "start",
		fontSize: font.base,
	},
	// pills on more than one line make their row as tall as they need
	pillRow: {
		height: "auto",
		minHeight: {
			default: 32,
			[NARROW_PAGE]: { default: 28, "@media (pointer: coarse)": density.control },
		},
		paddingBlock: 4,
	},
	/** a fact among the triggers: drawn as one, but nothing opens from it */
	fact: { cursor: "default", backgroundColor: "transparent" },
	// a property's words keep to one line, so a long one (a parent's title) ends in an ellipsis
	// rather than wrapping and crowding the rows under it
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	empty: { color: color.muted },
	danger: { color: color.danger },
	icon: { display: "grid", placeItems: "center" },
	positioner: {
		zIndex: 60,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
		color: "inherit",
	},
	popup: { outline: { default: "none", ":focus": "none", ":focus-visible": "none" } },
	// as the menu's own "No matches"
	nothing: { margin: 0, padding: space.md, color: color.faint, fontSize: font.sm },
})

/** A property a page shows but doesn't change from there: its mark and its words. */
export interface Fact {
	/** what it is, said on hover: the words carry it on their own */
	readonly label: string
	readonly words: string
	readonly icon: FrameIconName
	/** "danger" for one that is owed and late, as a day past is; plain when left out */
	readonly tone?: "plain" | "danger"
}

/** The time an issue's SLA leaves it as one of its properties, red once it is late; none without one. */
export const slaFact = (by: number | null, now: number): ReadonlyArray<Fact> =>
	by === null
		? []
		: [
				{
					label: `Its SLA: by ${new Date(by).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}`,
					words: `SLA: ${slaLeft(by, now)}, ${new Date(by).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
					icon: "clock",
					tone: by <= now ? "danger" : "plain",
				},
			]

/**
 * A fact among a record's properties, drawn as a trigger is, so it lines up with them and turns
 * into a chip where they do; read-only, so nothing opens from it. Hand it to `after`.
 */
export const PropertyFact = <M>(h: Html.H<M>, fact: Fact, look: "chips" | "rows") =>
	h.div
		.key(fact.label)
		.attrs({
			title: fact.label,
			...sx(styles.button, look === "chips" ? styles.chip : styles.row, styles.fact),
		})
		.children(
			h.span.attrs(sx(styles.empty, styles.icon)).children(FrameIcon(h, fact.icon, 14)),
			h.span.attrs(sx(styles.words, fact.tone === "danger" && styles.danger)).children(fact.words),
		)

/**
 * Whether a record's properties take a change where they are drawn: "changes", each is a trigger
 * that opens its menu; "reads", an archived record's until Restore, each is drawn as it reads and
 * is no control at all (nothing to hover, press or tab to), as an archived channel's messages are.
 */
export type PickersAccess = "changes" | "reads"

/** A property with nothing set, said: the field's own words for none ("No assignee"), or "No" and its name. */
const unsetName = (field: { readonly label: string; readonly empty?: string | undefined }) =>
	field.empty !== undefined && field.empty !== "" ? field.empty : `No ${field.label.toLowerCase()}`

/**
 * A trigger with nothing set, as a reader hears it. Its name starts with the words it shows, as
 * voice control says what it sees: words that already say what is missing or what a press does
 * ("Add label", "Assign", "No parent") are the whole name; the field's bare name ("Priority") goes
 * on to say what is missing ("Priority: No priority"), not the name twice over.
 */
const unsetHeard = (
	field: { readonly label: string; readonly empty?: string | undefined },
	shown: string,
) => (shown === field.label ? `${shown}: ${unsetName(field)}` : shown)

/** The look of one trigger, for a control that sits among them (a project's day pickers). */
export const pickerTrigger = (look: "chips" | "rows") =>
	sx(styles.button, look === "chips" ? styles.chip : styles.row)
/** A trigger's mark and words while it has no value. */
export const pickerEmpty = (empty: boolean) => sx(empty && styles.empty)
export const pickerIcon = (empty: boolean) => sx(styles.icon, empty && styles.empty)

/**
 * A day as a property: the kit's date picker behind a trigger drawn like the menus' own, for a
 * project's start and target and an issue's due date. Its tone is "danger" for a day past that
 * is still owed.
 */
export const dayPicker = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly label: string
		readonly icon: FrameIconName
		readonly day: Day | null
		readonly empty: string
		readonly look: "chips" | "rows"
		readonly picked: (day: Day | null) => M
		readonly tone?: "plain" | "danger"
		/** left out, it takes a change */
		readonly access?: PickersAccess
	},
) => {
	const { key, label, day, empty, look } = options
	const mark = h.span.attrs(pickerIcon(day === null)).children(FrameIcon(h, options.icon, 14))
	const words = h.span
		.attrs(sx(day === null && styles.empty, options.tone === "danger" && styles.danger))
		.children(dayLabel(day) ?? empty)
	if (options.access === "reads") {
		return h.div
			.key(key)
			.attrs({
				title: label,
				...sx(styles.button, look === "chips" ? styles.chip : styles.row, styles.fact),
			})
			.children(mark, words)
	}
	const id = h.id(`${key}-day`)
	return DatePicker(h, {
		key,
		props: {
			label,
			id,
			look: "trigger",
			value: dayToIso(day),
			today: todayIso(),
			firstDayOfWeek: WEEK_STARTS_ON,
		},
		onEmit: { Picked: ({ value }) => options.picked(dayFromIso(value)) },
		slots: {
			trigger: h.button
				.attrs({
					...datePickerTrigger(id),
					// an empty one is heard by its words and what is missing: "Due date: No due date"
					"aria-label":
						day === null ? unsetHeard({ label }, empty) : `${label}: ${dayLabel(day) ?? ""}`,
					...pickerTrigger(look),
				})
				.children(mark, words),
		},
	})
}

/** The open picker's search field: its owner runs `focusOpened(PickerSearch)` as a key opens it. */
export const PickerSearch = Html.ref("PropertyPickers.search", "input")

/**
 * The mark a menu's "none" row carries: the one its trigger shows while the property is empty,
 * where that is a glyph (a priority's three dots).
 */
const noneMark = <K extends string>(row: PickerRow<K>): Glyph | undefined =>
	row.unset._tag === "Bars"
		? { _tag: "Bars", level: 0, label: row.field.empty ?? row.empty }
		: undefined

export const PropertyPickers = <K extends string, M>(
	h: Html.H<M>,
	options: {
		readonly rows: ReadonlyArray<PickerRow<K>>
		readonly state: PickerOpen<K> | null
		readonly messages: PickerMessages<K, M>
		readonly look: "chips" | "rows"
		/** the key that means "Add" is open, where rows may wait behind it */
		readonly add?: K
		/** drawn after the triggers, as some of them: a project's start and target, an issue's due day */
		readonly after?: ReadonlyArray<View.Input<M, never>>
		/** left out, they take a change */
		readonly access?: PickersAccess
		/** which of them this is, on a page that draws a record's properties in two places */
		readonly place?: string
	},
) => {
	const { rows, messages, look, place } = options
	const reads = options.access === "reads"
	// a record that only reads has no picker open, whatever the page last held
	const state = reads ? null : options.state
	const isSet = (row: PickerRow<K>) => row.set ?? row.value !== ""
	// what "Add" offers: the properties that wait behind it and aren't set yet
	const unset =
		options.add === undefined
			? []
			: rows.filter((row) => !row.readOnly && row.addLabel !== undefined && !isSet(row))
	const adding = options.add !== undefined && state?.key === options.add
	const picking =
		state === null || adding
			? undefined
			: rows.find((row) => row.key === state.key && !row.readOnly)
	const items: ReadonlyArray<ChoicePickerItem> = adding
		? unset
				.map((row) => ({ value: row.key as string, label: row.addLabel ?? row.field.label }))
				.filter(({ label }) => label.toLowerCase().includes(state.query.trim().toLowerCase()))
		: picking === undefined
			? []
			: picking.values !== undefined
				? [
						...choiceItems(picking.field, [...picking.values], NONE),
						// a name no choice has, typed into a field that takes new ones: the kit's row that
						// makes it, which Enter presses when no choice is highlighted
						...newChoiceItem(picking.field, state?.query ?? ""),
					]
				: [
						...choiceItems(
							picking.field,
							picking.current === undefined
								? picking.value === ""
									? null
									: picking.value
								: picking.current,
							NONE,
						),
						...alsoItems(picking.field, () => picking.also ?? null),
					]
	const triggerId = h.id(place === undefined ? "picker" : `picker-${place}`)
	const open = adding || picking !== undefined
	// a menu with nothing to offer and nothing typed says why, where its row has words for that
	const nothing =
		items.length === 0 && (state?.query ?? "").trim() === "" ? picking?.nothing : undefined

	return Menu(h, {
		key: place === undefined ? "pickers-menu" : `pickers-menu-${place}`,
		props: {
			open,
			triggerId: open ? triggerId : null,
			items,
			query: state?.query ?? "",
			autoHighlight: "always",
			side: "bottom",
			align: "start",
			sideOffset: 4,
		},
		onEmit: only({
			// the menu asks to close after a pick too; where rows wait behind "Add" the pick itself
			// decides (a value closes the picker, a pick from "Add" opens the next one), so only the
			// other closes are followed
			RequestedClose: ({ reason }) =>
				// a field of several stays open for the next pick
				reason === "item-press" &&
				((look === "rows" && options.add !== undefined) || picking?.values !== undefined)
					? undefined
					: messages.closed,
			RequestedQuery: ({ query }) => {
				const value = digitPick(items, NONE, state?.query ?? "", query)
				return value === undefined || adding ? messages.typed(query) : messages.picked(value)
			},
			// a pick from "Add" opens that property's own picker; any other is the property's new value
			Picked: ({ value }) => {
				const row = adding ? rows.find((each) => each.key === value) : undefined
				return row === undefined ? messages.picked(value) : messages.opened(row.key)
			},
		}),
		view: (menu) => {
			const trigger = (row: PickerRow<K>) => {
				const option = row.field.options?.find((o) => o.value === row.value)
				const several = (row.values ?? []).map(
					(value) => row.field.options?.find((o) => o.value === value)?.label ?? value,
				)
				const words = several.length > 0 ? several.join(", ") : (option?.label ?? row.empty)
				// a field of several in colours (labels) shows each as its pill
				const pills = (row.values ?? []).flatMap((value) => {
					const each = row.field.options?.find((o) => o.value === value)
					return each?.tone === undefined ? [] : [each]
				})
				const content = [
					pills.length > 0
						? h.span.attrs(sx(styles.pills)).children(
								...pills.map((each) => Pill(h, each)),
								// the trigger takes another as well as showing these
								look === "rows" &&
									!reads &&
									h.span
										.attrs(sx(styles.empty, styles.icon, styles.more))
										.children(FrameIcon(h, "plus", 14)),
							)
						: false,
					pills.length === 0 &&
						(option?.glyph === undefined
							? row.unset._tag === "Person"
								? NoOne(h, row.empty)
								: row.unset._tag === "Bars"
									? h.span
											.attrs(sx(styles.empty, styles.icon))
											.children(GlyphView(h, { _tag: "Bars", level: 0, label: row.empty }, 14))
									: row.unset._tag === "Icon"
										? h.span
												.attrs(sx(styles.empty, styles.icon))
												.children(FrameIcon(h, row.unset.name, 14))
										: h.span.attrs(sx(styles.empty)).children("---")
							: row.icon === undefined
								? GlyphView(h, option.glyph, 14)
								: h.span.attrs(sx(styles.icon)).children(FrameIcon(h, row.icon, 14))),
					// the whole of the words on hover, for when they end in an ellipsis
					pills.length === 0 &&
						h.span
							.attrs({
								title: row.lead === undefined ? words : `${row.lead}: ${words}`,
								...sx(styles.words, option === undefined && several.length === 0 && styles.empty),
							})
							.children(
								row.lead !== undefined && h.span.attrs(sx(styles.empty)).children(`${row.lead}: `),
								words,
							),
				] as const
				// what a reader hears: with nothing set, the words shown, and what is missing where
				// they are only the field's name ("Priority: No priority", not "Priority: Priority")
				const named =
					row.lead === undefined && option === undefined && several.length === 0 && row.set !== true
						? unsetHeard(row.field, words)
						: `${row.lead ?? row.field.label}: ${words}`
				const shape = [
					look === "chips" ? styles.chip : styles.row,
					look === "rows" && pills.length > 0 && styles.pillRow,
				]
				if (reads || row.readOnly) {
					// read, not changed: the same look, as a fact among the others
					return h.div
						.key(row.key)
						.attrs({
							title: named,
							...sx(styles.button, ...shape, styles.fact),
						})
						.children(...content)
				}
				const button = h.button.attrs({
					type: "button",
					"aria-haspopup": "menu",
					"aria-label": named,
					title: row.tip,
					id: state?.key === row.key ? triggerId : undefined,
					...sx(styles.button, ...shape),
				})
				const opened =
					state?.key === row.key
						? menu.trigger({ element: button })
						: button.on("click", messages.opened(row.key))
				return opened.children(...content)
			}
			// in rows, what isn't set waits behind "Add": a row shows once it is set, or while it is being picked
			const shown = (row: PickerRow<K>) =>
				row.addLabel === undefined ||
				options.add === undefined ||
				look === "chips" ||
				isSet(row) ||
				state?.key === row.key
			// chips are one line, with no headings
			const heading = (row: PickerRow<K>) => (look === "rows" ? row.under : undefined)
			const addKey = options.add
			const addButton = h.button.attrs({
				type: "button",
				"aria-haspopup": "menu",
				"aria-label": "Add a property",
				id: adding ? triggerId : undefined,
				...sx(styles.button, styles.row),
			})
			return h.div.attrs(sx(look === "chips" ? styles.chips : styles.rows)).children(
				...rows.map((row) => heading(row) === undefined && shown(row) && trigger(row)),
				...(options.after ?? []),
				look === "rows" &&
					!reads &&
					addKey !== undefined &&
					unset.length > 0 &&
					(adding
						? menu.trigger({ element: addButton })
						: addButton.on("click", messages.opened(addKey))
					).children(
						h.span.attrs(sx(styles.empty, styles.icon)).children(FrameIcon(h, "plus", 14)),
						h.span.attrs(sx(styles.empty)).children("Add"),
					),
				...rows.map((row) => {
					const under = heading(row)
					return (
						under !== undefined &&
						shown(row) &&
						h.div
							.key(`under:${row.key}`)
							.attrs({ role: "group", "aria-label": under, ...sx(styles.under) })
							.children(
								h.h2.attrs(sx(record.sideLabel, styles.heading)).children(under),
								trigger(row),
							)
					)
				}),
				menu
					.positioner(h.div)
					.attrs(sx(styles.positioner))
					.children(
						menu
							.popup(h.div)
							.attrs(sx(choicePickerStyle.popup, styles.popup))
							.children(
								...ChoicePicker(h, menu, {
									field: PickerSearch,
									label: adding ? "Add a property" : (picking?.field.label ?? ""),
									placeholder: adding
										? "Add…"
										: picking === undefined
											? ""
											: `Change ${picking.field.label.toLowerCase()}…`,
									items: items.map((item) => {
										const option = picking?.field.options?.find((o) => o.value === item.value)
										return {
											...item,
											glyph:
												item.value === NONE
													? picking === undefined
														? undefined
														: noneMark(picking)
													: (option?.glyph ?? item.glyph),
											// dim words that tell like-named choices apart, where the field gives them
											hint: option?.hint ?? item.hint,
										}
									}),
									none: NONE,
									multi: picking?.values !== undefined,
									empty: "No matches",
								}),
								nothing !== undefined && h.p.attrs(sx(styles.nothing)).children(nothing),
							),
					),
			)
		},
	})
}
