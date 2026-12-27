import { Command, Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import { Menu, VirtualList, VirtualListScrollTo } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { FollowLink } from "./app/FollowLink.ts"
import { buttonStyle } from "./Button.ts"
import { Value, viewOf, visibleFields } from "./domain/Record.ts"
import type { Item, Property, PropertyKind } from "./domain/Record.ts"
import { GlyphView } from "./Glyph.ts"
import { groupValue, isList, sortedDropValues } from "./domain/RecordQuery.ts"
import {
	createIn,
	foldKey,
	togglesGroup,
	groupKey,
	iconOnly,
	layoutOf,
	placingKeys,
	RecordListEvents,
	RecordListProps,
	unfiltered,
	ownSlotWidth,
} from "./RecordList.core.ts"
import type { Entry, Layout, Moves, RecordListColumn } from "./RecordList.core.ts"
import { slot } from "./Slot.ts"
import { iconPaths } from "./icons/paths.ts"
import type { IconName } from "./icons/paths.ts"
import { MarkedValue, RecordKey, recordKeyWidth } from "./RecordMarks.ts"
import { EmptyState } from "./EmptyState.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import "./Truncated.ts"
import { motionStyles } from "./Motion.ts"
import { ToastProvider } from "./Toast.ts"
import { tint } from "./tints.stylex.ts"
import { Kbd } from "./Kbd.ts"
import {
	color,
	corner,
	density,
	font,
	icon,
	motion,
	space,
	stroke,
	weight,
} from "./tokens.stylex.ts"
import { collectionTouch, listRows } from "./collection.stylex.ts"
import { CellHint, cellHintHost, cellHintId } from "./CellHint.ts"
import { RestoreCollectionFocus } from "./CollectionFocus.ts"
import { keyFor, originalKey, ownPresses, SEARCH_KEY } from "./OwnKeys.ts"
import { focusOpened, pageKeys } from "./PageKeys.ts"
import { Peek } from "./Peek.ts"
import { SelectionBar } from "./SelectionBar.ts"
import {
	ChoicePicker,
	choicePickerStyle,
	alsoItems,
	digitPick,
	menuPick,
	NEW_CHOICE,
	newChoiceItem,
} from "./ChoicePicker.ts"
import type { ChoicePickerItem } from "./ChoicePicker.ts"
import { ContextMenu, contextMenuClosed, ContextMenuState } from "./ContextMenu.ts"
import type { ContextMenuArea } from "./ContextMenu.ts"
import { MenuEvents } from "./Menu.core.ts"
import { choiceEdits, recordMenuEntries, recordMenuPick } from "./RecordMenu.core.ts"
import type { ItemAction } from "./Property.ts"
import {
	BusyMark,
	CellMarks,
	choicesOf,
	choiceValue,
	Edit,
	editorOf,
	fieldLocked,
	formatValue,
	inputText,
	inputType,
	invalidValue,
	isEmpty,
	listOf,
	optionOf,
	parseInput,
	picksMany,
	prunePending,
	readValue,
	refusals,
	sameValue,
	shownEdit,
	TITLE,
	drawsChips,
	ValueView,
	emptyLook,
} from "./Property.ts"
import {
	collectionIntent,
	collectionKeys,
	recordName,
	RefusalToasts,
	NONE_IN_EDITOR,
	refusalToasts,
	shortcutTargets,
	extendsSelection,
	LIST_KEYS,
	someoneElses,
	untoasted,
	usableShortcuts,
} from "./RecordKeys.ts"
import { makeRequestNonce } from "./RequestNonce.ts"
import { direction, inlineKey } from "./Direction.ts"
import { Spoken } from "./Spoken.ts"
import { only } from "./Emit.ts"
import { countLabel, labels, localeOf, localeSource, withLocale } from "./Locale.ts"
import { recordListLabels } from "./locale/en/recordList.ts"
import { dragSort, dragSortAttrs } from "./DragSort.ts"
import { formatCount, formatNumber } from "./domain/Format.ts"

const { t } = labels(recordListLabels)

export { RecordListColumn, RecordListEvents, RecordListProps } from "./RecordList.core.ts"

// RecordList: grouped, sorted rows with inline property chips and multi-select, for triage. Rows are a
// WAI-ARIA treegrid with one Tab stop and the record views' shared keymap:
//
//   j / ArrowDown, k / ArrowUp   next and previous row (Shift extends the selection)
//   ArrowLeft / ArrowRight       between a row's cells; on a group header, or a parent's title, fold and unfold
//   x                            select or unselect the row (Shift+x selects the range)
//   Space                        peek at the row in a card (a side sheet with peek: "sheet"); on a checkbox cell, toggle it
//   Enter                        open the row; on a property chip, edit it (F2 too)
//   s, p, a ... (`shortcuts`)    open that field's picker on the row; a pick applies to the selection
//   Mod+A, Escape                select every row, clear the selection (Escape from anywhere on the page, too)
//   Alt+ArrowUp / ArrowDown      move the row, when the list is reorderable
//
// The page's main list (`pageKeys`) also hears j, k, ↓, ↑ and x pressed outside it, wherever the
// page keys' rule lets a single key through (not in a field, no menu or dialog open): the reader
// comes into the list at its current row, as if they had tabbed to it, and x selects that row.
// Space and Enter stay with the focused control (a link follows, a button presses).
//
// Only the rows near the visible part are rendered (the kit's VirtualList), so a list of ten
// thousand rows costs what forty do. The trailing cells are chips: a click, or Enter on one, opens
// its picker in place. A row's hover action, or Space, opens Peek; Escape closes it and focus goes
// back to the row.
//
// The app owns the records, the view (filter, sort, grouping, hidden fields) and every write. An
// edit is a request: the chip shows the asked-for value at once, `RequestedEdits` carries a request
// id, and the app answers through `outcomes`. A refusal puts the old value back, marks the row, and
// posts a Toast through the nearest ToastProvider, when there is one.

const Focus = /* @__PURE__ */ Schema.Struct({ item: Schema.String, key: Schema.String })

/** what holds the keyboard, for the row under the mouse: the page itself, the list, or something else */
const FocusOn = /* @__PURE__ */ Schema.Literals(["nothing", "list", "elsewhere"])
type FocusOn = typeof FocusOn.Type

/**
 * What the selection is: the rows picked, or every row the list holds, which, while the app has
 * more to give (`more`), takes each row as it comes in
 */
const Selecting = /* @__PURE__ */ Schema.Literals(["picked", "everything"])

export const RecordListModel = /* @__PURE__ */ Schema.Struct({
	/** request prefix reserved for this instance */
	nonce: Schema.String,
	seq: Schema.Finite,
	focus: Schema.NullOr(Focus),
	/** the rows in view, and how far the view's top is into the first */
	visible: Schema.NullOr(
		Schema.Struct({ first: Schema.Int, last: Schema.Int, into: Schema.Finite }),
	).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	selected: Schema.Array(Schema.String),
	anchor: Schema.NullOr(Schema.String),
	editing: Schema.NullOr(Focus),
	/** the rows the open editor writes to, from a field shortcut; empty means the edited row */
	targets: Schema.Array(Schema.String),
	draft: Schema.String,
	query: Schema.String,
	pending: Schema.Array(Edit),
	dismissed: Schema.Array(Schema.String),
	/** refusals already posted as toasts */
	toasted: Schema.Array(Schema.String),
	collapsed: Schema.Array(Schema.String),
	scroll: Schema.NullOr(VirtualListScrollTo),
	dragging: Schema.NullOr(Schema.String),
	/** where rows dropped here sit until the app's order shows them there */
	placed: Schema.Array(
		Schema.Struct({
			item: Schema.String,
			before: Schema.NullOr(Schema.String),
			group: Schema.String,
		}),
	),
	/** the record the Peek sheet shows */
	peek: Schema.NullOr(Schema.String),
	/**
	 * the row the mouse is on, or none: with the list's own keys not in use (`pageKeys`), x, Enter
	 * and the field keys act on it, until j or k moves focus
	 */
	pointed: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * what holds the keyboard: nothing (the page itself), the list, or something else, such as a
	 * header button. The row under the mouse takes keys only when it isn't something else: Enter on
	 * a focused New issue button presses the button, not the row
	 */
	focusOn: FocusOn.pipe(Schema.withDecodingDefaultKey(Effect.succeed("nothing" as const))),
	/** the right-click menu: open, and on which row's area */
	rowMenu: ContextMenuState,
	selecting: Selecting.pipe(Schema.withDecodingDefaultKey(Effect.succeed("picked" as const))),
})
export type RecordListModel = typeof RecordListModel.Type

export const RecordListMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	FocusedCell: { item: Schema.String, key: Schema.String },
	ClickedCell: { item: Schema.String, key: Schema.String },
	PressedKey: {
		key: Schema.String,
		shift: Schema.Boolean,
		alt: Schema.Boolean,
		mod: Schema.Boolean,
	},
	/** a list key pressed outside the list, on a page whose main list it is (`pageKeys`) */
	PressedPageKey: { key: Schema.String },
	ClickedSelect: { item: Schema.String, shift: Schema.Boolean },
	RequestedSelection: { items: Schema.Array(Schema.String) },
	ClickedClearSelection: {},
	ClickedSelectionField: { field: Schema.String },
	ClickedAction: { action: Schema.String },
	ToggledGroup: { group: Schema.String },
	/** the app gave other folded groups and parents than the list holds: those are the list's now */
	FoldedByApp: { folded: Schema.Array(Schema.String) },
	Scrolled: {
		first: Schema.Int,
		last: Schema.Int,
		into: Schema.Finite,
		atEnd: Schema.Boolean,
	},
	/** the newest of `fresh` is on the list now: the view goes to it, in its group */
	FreshLanded: { item: Schema.String },
	/** the app gave other records, or has no more to give */
	RecordsCame: {},
	/** the list is asked for something else: another filter, grouping or order */
	AskedAnew: {},
	ActivatedRow: { item: Schema.String },
	/** a press on a title that is a link: the link is followed by itself */
	FollowedTitle: { item: Schema.String },
	CommittedEdit: { item: Schema.String, key: Schema.String, value: Value },
	UpdatedDraft: { text: Schema.String },
	SubmittedDraft: {},
	PressedEditorEscape: {},
	BlurredEditor: {},
	RequestedCloseEditor: {},
	PickedEditorOption: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
	RequestedEditorQuery: { query: Schema.String },
	ClickedDismissRefusal: { request: Schema.String },
	/** a group header's + (with its group) or the empty state's button */
	ClickedCreate: { group: Schema.optional(Schema.String) },
	/** "Clear filters" under a list the filter thins out */
	ClickedClearFilters: {},
	ClickedPeek: { item: Schema.String },
	/** the mouse came onto a row (or left the list: null); the peek card, open, shows that row */
	HoveredRow: { item: Schema.NullOr(Schema.String) },
	/** focus moved: onto an element (the window hears it first), into the list, or off everything */
	MovedFocus: { to: FocusOn },
	ClosedPeek: {},
	SteppedPeek: { by: Schema.Literals([1, -1]) },
	OpenedPeekRecord: {},
	/** the right-click menu asks to open, close or show a submenu */
	ChangedRowMenu: { menu: ContextMenuState, item: Schema.NullOr(Schema.String) },
	/** a pick in the right-click menu opened on `item` */
	PickedRowMenu: { item: Schema.String, event: MenuEvents },
	RefusedEdits: { requests: Schema.Array(Schema.String) },
	MovedRow: { item: Schema.String, before: Schema.NullOr(Schema.String) },
	StartedDrag: { item: Schema.String },
	EndedDrag: {},
	/** `on`: the row it lands beside, or "" for the end */
	DroppedRow: { item: Schema.String, on: Schema.String, below: Schema.Boolean },
	CompletedFocus: {
		found: Schema.Boolean,
		item: Schema.String,
		key: Schema.String,
		retry: Schema.Finite,
	},
	CompletedWaitForPaint: { item: Schema.String, key: Schema.String, retry: Schema.Finite },
})
export type RecordListMessage = typeof RecordListMessage.Type

/** The record views' shared events. A list changes its own view only to clear its filter (`RequestedView`). */
export const NONE = ":none"

/** How many rows from the end the reader is when the list asks the app for more. */
const MORE_WITHIN = 40

/** The key of an action's key or chord, in lower case: "mod+shift+u" is "u". */
const letterOf = (key: string) => key.toLowerCase().split("+").pop() ?? ""

/**
 * The action a key runs, if one claims it: a single key (`e`) with no modifier, or a chord
 * (`mod+shift+u`) with exactly the modifiers it names. Shift is read as pressed for a letter only
 * when the chord names it, so a capital letter alone is not a chord.
 */
const actionFor = (
	actions: ReadonlyArray<ItemAction> | undefined,
	press: {
		readonly key: string
		readonly shift: boolean
		readonly alt: boolean
		readonly mod: boolean
	},
) =>
	press.key.length === 1
		? actions?.find((a) => {
				if (a.key === undefined) {
					return false
				}
				const parts = a.key.toLowerCase().split("+")
				return (
					letterOf(a.key) === press.key.toLowerCase() &&
					parts.includes("mod") === press.mod &&
					parts.includes("shift") === press.shift &&
					parts.includes("alt") === press.alt
				)
			})
		: undefined

const effectiveFocus = (
	layout: Layout,
	{ focus, focusOn, visible }: RecordListModel,
): RecordListModel["focus"] => {
	const index = focus === null ? undefined : layout.at.get(focus.item)
	if (
		focus !== null &&
		index !== undefined &&
		(focusOn === "list" || visible === null || (index >= visible.first && index <= visible.last))
	) {
		const key =
			layout.entries[index]?._tag === "Row" && layout.cells.includes(focus.key) ? focus.key : TITLE
		return key === focus.key ? focus : { item: focus.item, key }
	}
	const first = layout.entries[visible?.first ?? 0] ?? layout.entries[0]
	return first === undefined
		? null
		: { item: first._tag === "Group" ? groupKey(first.group.value) : first.item.id, key: TITLE }
}

/**
 * The first row from `index` on, stepping `by`, or undefined past the end. j and k step over a
 * group's heading (Tab or a click reaches it); a collapsed group's rows aren't entries to land on.
 */
const rowFrom = (layout: Layout, index: number, by: 1 | -1): number | undefined => {
	for (let at = index; at >= 0 && at < layout.entries.length; at += by) {
		if (layout.entries[at]?._tag === "Row") {
			return at
		}
	}
	return undefined
}

const propertyOf = (props: RecordListProps, key: string) => props.fields.find((p) => p.key === key)

/** Why a cell can't be edited, or undefined when it can. */
const lockedReason = (props: RecordListProps, item: Item, key: string): string | undefined => {
	if (key === TITLE) {
		return "The title is edited on the item's page."
	}
	const property = propertyOf(props, key)
	if (property === undefined) {
		return `There's no property ${key}.`
	}
	return item.locked ?? fieldLocked(property) ?? item.cells?.[key]?.locked
}

/** What a cell shows now: the asked-for value while a request is out, else the app's. */
const shownValue = (
	model: RecordListModel,
	props: RecordListProps,
	item: Item,
	key: string,
): Value => {
	const shown = shownEdit(model.pending, props.outcomes, item, key)
	return shown._tag === "Pending" ? shown.value : readValue(item, key)
}

/**
 * What a field's menu shows as held, opened on one row for all of `targets`. The field offered beside
 * it (`Property.also`) is held only when every row holds the same: its choice picked again clears it,
 * and with some rows holding it, a pick is to give it to them all.
 */
const heldIn =
	(
		model: RecordListModel,
		props: RecordListProps,
		layout: Layout,
		property: Property,
		item: Item,
	) =>
	(key: string): Value => {
		const value = shownValue(model, props, item, key)
		return key === property.key ||
			model.targets.every((id) => {
				const each = layout.byId.get(id)
				return each === undefined || sameValue(shownValue(model, props, each, key), value)
			})
			? value
			: null
	}

/**
 * Where rows sit before the app answers: the values asked for that place a row (group, sort), and
 * drops whose place the app's order doesn't show yet.
 */
const movesOf = (model: RecordListModel, props: RecordListProps): Moves => {
	const keys = placingKeys(props)
	const values =
		keys.length === 0
			? []
			: model.pending.filter(
					(e) =>
						keys.includes(e.key) &&
						shownEdit(
							model.pending,
							props.outcomes,
							props.records.find((i) => i.id === e.item) ?? { id: e.item, title: "", values: {} },
							e.key,
						)._tag === "Pending",
				)
	if (values.length === 0 && model.placed.length === 0) {
		return { values: [], placed: [] }
	}
	const groupBy = viewOf(props.view, "list").groupBy
	const groupOf = (item: Item) =>
		groupBy === undefined || groupBy === null
			? ""
			: groupValue(
					values.findLast((v) => v.item === item.id && v.key === groupBy)?.value ??
						readValue(item, groupBy),
				)
	// a drop holds while the row stays in the group it was dropped in, until the app's own order has
	// it just above the row it was dropped above
	const placed = model.placed.filter(({ item, before, group }) => {
		const record = props.records.find((i) => i.id === item)
		if (record === undefined || groupOf(record) !== group) {
			return false
		}
		const same = props.records.filter((i) => groupOf(i) === group)
		return (same[same.findIndex((i) => i.id === item) + 1]?.id ?? null) !== before
	})
	return { values, placed }
}

/** Rows can move between groups by drag: the list is grouped by one choice a person sets, without sub-groups. */
const crossGroups = (props: RecordListProps, layout: Layout) =>
	props.reorderable === true &&
	layout.grouped !== undefined &&
	layout.subGrouped === undefined &&
	layout.grouped.kind === "select" &&
	fieldLocked(layout.grouped) === undefined

const visibleSelection = (model: RecordListModel, layout: Layout) =>
	model.selected.filter((id) => layout.byId.has(id))

const hasVisibleSelection = (model: RecordListModel, props: RecordListProps) => {
	if (model.selected.length === 0) {
		return false
	}
	const layout = layoutOf(props, model.collapsed)
	return model.selected.some((id) => layout.byId.has(id))
}

const hasSelectionActions = (model: RecordListModel, props: RecordListProps) =>
	model.selecting === "picked" &&
	(props.actions ?? []).length > 0 &&
	hasVisibleSelection(model, props)

/** Whether a menu choice is the value a record holds now. */
const holds = (value: Value, choice: string) =>
	Array.isArray(value) ? value.includes(choice) : value !== null && String(value) === choice

// --- update helpers ----------------------------------------------------------------------------------

/**
 * A picker's choices for what a record holds: "No …" first (the digit 0) whenever it can be emptied, the
 * current one checked. As an issue's own menu (Detail.core's choiceItems), "No …" is offered while
 * the field holds nothing too, ticked, so the menu says what it has; for several rows at once none
 * is ticked. The choices of the field it offers beside its own (`Property.also`) come last.
 */
export const pickerItems = (
	property: Property,
	held: (key: string) => Value,
	bulk: number,
	noLabel: string,
): ReadonlyArray<ChoicePickerItem> => [
	...(!picksMany(property) && property.kind !== "rating" && property.empty !== undefined
		? [
				{
					value: NONE,
					label: property.empty ?? noLabel,
					checked: bulk <= 1 && isEmpty(held(property.key)),
				},
			]
		: []),
	...choicesOf(property).map((o) => ({
		value: o.value,
		label: o.label,
		checked: holds(held(property.key), o.value),
		glyph: o.glyph,
	})),
	...alsoItems(property, held),
]

const Cell = /* @__PURE__ */ Html.ref("RecordList.cell", "div")
const Editor = /* @__PURE__ */ Html.ref("RecordList.editor", "input")
/** The search of a menu editor: a field's key (S for status) or a click on its cell focuses it as it opens (`focusOpened`). */
const EditorSearch = /* @__PURE__ */ Html.ref("RecordList.editorSearch", "input")
const cellRef = (item: string, key: string) => Cell.at(`${item}\u0001${key}`)

/** A row dragged by pointer, within its group: picked up, dropped before another (or last), or put back. */
const RowDrag = dragSort("RecordList.Drag", (event) => {
	if (event.phase === "start") {
		return RecordListMessage.StartedDrag({ item: event.item })
	}
	if (event.phase === "cancel") {
		return RecordListMessage.EndedDrag()
	}
	if (event.phase === "drop") {
		return RecordListMessage.DroppedRow({
			item: event.item,
			on: event.before ?? "",
			below: event.before === null,
		})
	}
	return undefined
})

const focusCell = (item: string, key: string, retry = 0) =>
	HtmlCommand.focus(cellRef(item, key), ({ found }) =>
		RecordListMessage.CompletedFocus({ found, item, key, retry }),
	)

const silent = () => Component.noop

/** The rows between the anchor and `to`, in display order. */
const range = (layout: Layout, from: string | null, to: string): ReadonlyArray<string> => {
	const a = from === null ? -1 : layout.rows.indexOf(from)
	const b = layout.rows.indexOf(to)
	if (a < 0 || b < 0) {
		return [to]
	}
	return layout.rows.slice(Math.min(a, b), Math.max(a, b) + 1)
}

// --- the agent contract ----------------------------------------------------------------------------------

const SNAPSHOT_ROWS = 12

const ListAgent = Agent.contract({
	component: "RecordList",
	message: RecordListMessage,
	id: (props: RecordListProps) => props.agentId ?? `list:${props.label}`,
	label: (_model: RecordListModel, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			/** the records shown, after the view's filter */
			records: Schema.Finite,
			groupBy: Schema.NullOr(Schema.String),
			shown: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					title: Schema.String,
					values: Schema.Record(Schema.String, Schema.String),
				}),
			),
			more: Schema.Finite,
			selected: Schema.Array(Schema.String),
			peek: Schema.NullOr(Schema.String),
			refused: Schema.Array(
				Schema.Struct({ item: Schema.String, key: Schema.String, message: Schema.String }),
			),
			notice: Schema.NullOr(Schema.String),
		}),
		from: (model, props) => {
			const layout = layoutOf(props, model.collapsed)
			return {
				records: layout.order.length,
				groupBy: layout.grouped?.key ?? null,
				shown: layout.order.slice(0, SNAPSHOT_ROWS).map((item) => ({
					id: item.id,
					title: recordName(item),
					values: Object.fromEntries(
						layout.columns.map(({ property }) => [
							property.key,
							formatValue(property, shownValue(model, props, item, property.key), props.locale),
						]),
					),
				})),
				more: Math.max(0, layout.order.length - SNAPSHOT_ROWS),
				selected: visibleSelection(model, layout).slice(0, 50),
				peek: model.peek !== null && layout.byId.has(model.peek) ? model.peek : null,
				refused: refusals(model.pending, props.outcomes).map(({ item, key, message }) => ({
					item,
					key,
					message,
				})),
				notice: props.notice ?? null,
			}
		},
	},
	// every row, for page_query, which pages them
	choices: (_model, props) => props.records.map((i) => ({ value: i.id, label: recordName(i) })),
	actions: {
		CommittedEdit: {
			description:
				"Set one field of one row. value: an option value (see the field's choices), a list of them, text, a number, an ISO date, true/false, or null to clear",
			check: (
				_model,
				props,
				message: { readonly item: string; readonly key: string; readonly value: Value },
			) => {
				const item = props.records.find((i) => i.id === message.item)
				if (item === undefined) {
					return `There's no row ${message.item}.`
				}
				const locked = lockedReason(props, item, message.key)
				if (locked !== undefined) {
					return locked
				}
				const property = propertyOf(props, message.key)
				return property === undefined
					? `There's no field ${message.key}.`
					: invalidValue(property, message.value)
			},
			// done once the app accepted, refused, or its value came back
			settled: (model, props, message: { readonly item: string; readonly key: string }) =>
				shownEdit(
					model.pending,
					props.outcomes,
					props.records.find((i) => i.id === message.item),
					message.key,
				)._tag !== "Pending",
		},
		RequestedSelection: {
			description: "Select rows by id, replacing the selection ([] clears it)",
			enabled: (_model, props) => props.selectable !== false,
			check: (_model, props, message: { readonly items: ReadonlyArray<string> }) => {
				const missing = message.items.filter((id) => !props.records.some((i) => i.id === id))
				return missing.length === 0 ? undefined : `No rows ${missing.join(", ")}.`
			},
		},
		ClickedAction: {
			description:
				"Run one of the list's actions on the selected rows; destructive ones name the selection as the target",
			enabled: (model, props) => hasSelectionActions(model, props),
			check: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).some((a) => a.id === message.action)
					? undefined
					: `${message.action} isn't one of this list's actions.`,
			// one message for every action: destructive ones are consequential, and target the selection
			consequential: (_model, props, message: { readonly action: string }) =>
				(props.actions ?? []).find((a) => a.id === message.action)?.consequential === true,
			confirmationTitle: (_model, props, message: { readonly action: string }) =>
				props.actions?.find((action) => action.id === message.action)?.label,
			targetOf: (model, props) => ({
				selected: visibleSelection(model, layoutOf(props, model.collapsed)),
			}),
		},
		ActivatedRow: {
			description: "Open a row, as Enter on it does",
			check: (_model, props, message: { readonly item: string }) =>
				props.records.some((i) => i.id === message.item)
					? undefined
					: `There's no row ${message.item}.`,
		},
		ClickedPeek: {
			description:
				"Peek at a row: its fields in a card (or a side sheet), without leaving the list",
			check: (_model, props, message: { readonly item: string }) =>
				props.records.some((i) => i.id === message.item)
					? undefined
					: `There's no row ${message.item}.`,
		},
		ToggledGroup: {
			description: "Collapse or expand a group by its value",
			enabled: (model, props) => layoutOf(props, model.collapsed).grouped !== undefined,
		},
		MovedRow: {
			description: "Move a row before another (or to the end with before: null)",
			enabled: (_model, props) => props.reorderable === true,
			check: (_model, props, message: { readonly item: string; readonly before: string | null }) =>
				props.records.some((i) => i.id === message.item) &&
				(message.before === null || props.records.some((i) => i.id === message.before))
					? undefined
					: "Name rows that are in the list.",
		},
	},
})

// --- the component -----------------------------------------------------------------------------------------

const NARROW = "@media (max-width: 639px)"

const prefixStyles = stylex.create({
	width: (width: string) => ({ width }),
})

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		height: "100%",
		minHeight: 0,
		position: "relative",
		color: color.fg,
		fontSize: font.base,
	},
	bar: {
		display: "flex",
		flexShrink: 0,
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: `calc(${density.header} - 12px)`,
		paddingInline: { default: space.xl, [NARROW]: space.lg },
		paddingBlock: space.xs,
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	notice: { color: color.danger, fontSize: font.sm },
	// under the rows, inside the list's edges: what the filter hides and Clear filters
	hiddenFooter: {
		display: "flex",
		flexShrink: 0,
		alignItems: "center",
		flexWrap: "wrap",
		gap: space.sm,
		minHeight: density.row,
		paddingInline: { default: space.xl, [NARROW]: space.lg },
		borderTopWidth: stroke.hairline,
		borderTopStyle: "solid",
		borderTopColor: color.line,
		color: color.muted,
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
	},
	createKey: {
		display: { default: "inline-flex", "@media (pointer: coarse)": "none" },
		alignItems: "center",
		gap: space.xs,
		color: color.muted,
		fontSize: font.sm,
	},
	filteredOut: {
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		justifyContent: "center",
		gap: space.md,
	},
	body: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 },
	viewport: {
		flexGrow: 1,
		minHeight: 0,
		overflowY: "auto",
		overscrollBehavior: "contain",
		position: "relative",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	grid: { minWidth: "100%" },
	// the inset of rows and group headers alike: with one of them inset by itself their left edges
	// differ, and the virtual list takes two left edges for two rows side by side
	rows: { margin: 0, paddingBlock: 0, paddingInline: { default: space.md, [NARROW]: space.xs } },
	row: {
		// the title's link stretches over the row, so a click anywhere opens the record
		position: "relative",
		// a Shift+click extends the selection, not a run of selected text
		userSelect: "none",
		display: "flex",
		alignItems: "center",
		flexWrap: { default: "nowrap", [NARROW]: "wrap" },
		columnGap: 2,
		rowGap: space.xxs,
		// the hover band stops 2px short above and below, so it never meets the group's header; a
		// clear border keeps the row its full height (the theme's listRow) for the list's measuring
		minHeight: density.listRow,
		borderBlockWidth: 2,
		borderBlockStyle: "solid",
		borderBlockColor: "transparent",
		backgroundClip: "padding-box",
		boxSizing: "border-box",
		// no lines between rows: a row's hover, focus and selection are a rounded band, inset from the
		// list's edges by the list itself
		borderRadius: corner.control,
		paddingInlineStart: { default: 29, [NARROW]: space.xs },
		paddingInlineEnd: space.xs,
		paddingBlock: { default: 0, [NARROW]: space.xs },
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		// no fade: the highlight keeps up with the arrow keys
	},
	// while the keyboard has a row, the pointer doesn't band another: one row reads as current
	rowKeyed: {
		backgroundColor: {
			default: "transparent",
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": {
					default: color.hover,
					[stylex.when.ancestor(":has(:focus-visible)", listRows)]: "transparent",
				},
			},
		},
	},
	rowSelected: {
		backgroundColor: {
			default: tint.accentWash,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": tint.accentSoft },
		},
	},
	rowPeeked: { boxShadow: `inset 2px 0 0 ${color.accent}` },
	rowMenuOpen: { backgroundColor: color.hover },
	// a row the app just added: tinted, then fading back as `fresh` lets go of it
	rowFresh: {
		backgroundColor: {
			default: tint.accentSoft,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		transitionDuration: "0ms",
	},
	rowAttention: {
		backgroundColor: {
			default: tint.warningWash,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	// a finger resting on a row picks it up rather than selecting its text
	rowMovable: {
		userSelect: { default: null, "@media (pointer: coarse)": "none" },
		WebkitTouchCallout: "none",
	},
	// The measures: the chevron, the group's mark and its label 10px apart; each row's first
	// mark under the group's, and its id where the group's label starts
	group: {
		display: "flex",
		alignItems: "center",
		gap: 10,
		// a step under the rows' height (40 in the app), so a band reads as one of them
		height: 36,
		boxSizing: "border-box",
		borderRadius: corner.control,
		paddingInlineStart: { default: 9, [NARROW]: space.md },
		paddingInlineEnd: { default: space.sm, [NARROW]: space.md },
		backgroundColor: color.raised,
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
		cursor: "default",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// a sub-group sits inside its group: indented, on the row color, its label quieter
	subGroup: {
		paddingInlineStart: {
			default: `calc(${space.md} + 20px)`,
			[NARROW]: `calc(${space.md} + 16px)`,
		},
		backgroundColor: "transparent",
		color: color.muted,
		height: 34,
	},
	groupLabel: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	chevron: {
		display: "inline-grid",
		placeItems: "center",
		width: 16,
		height: 16,
		color: color.faint,
	},
	chevronClosed: { rotate: { default: "-90deg", ":dir(rtl)": "90deg" } },
	count: { color: color.faint, fontWeight: weight.regular, fontVariantNumeric: "tabular-nums" },
	groupAdd: {
		marginInlineStart: "auto",
		// always there, faint: a header says a record can be made in its group without being pointed at
		opacity: {
			default: 0.55,
			":focus-visible": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":focus-within")]: 1,
			"@media (hover: none)": 1,
		},
	},
	cell: {
		// over the title's stretched link, so a cell's own button still takes its clicks
		position: "relative",
		zIndex: 1,
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		minWidth: 0,
		height: 28,
		boxSizing: "border-box",
		paddingInline: space.xs,
		borderRadius: corner.control,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		cursor: "default",
		// the title leads its row: every other cell (the id, the chips, the dates) is dim
		color: color.muted,
	},
	cellEditable: {
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	cellPending: { opacity: 0.7 },
	cellRefused: { boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.danger}` },
	cellCompact: { justifyContent: "center", width: 28, paddingInline: 0 },
	// a cell and a slot are both flex boxes
	wideOnly: { display: { default: "flex", [NARROW]: "none" } },
	// a trailing cell is a fixed-width slot, so chips line up from row to row
	slot: {
		display: "flex",
		alignItems: "center",
		flexShrink: 1,
		minWidth: 0,
		// on a phone's first line a cell (an avatar) is no taller than the title beside it; its own
		// button keeps its height and overflows
		height: { default: null, [NARROW]: 28 },
	},
	w28: { width: 28, flexShrink: 0 },
	// a slot sized for its values: a CSS length, auto on a phone like the others
	sized: (width: string) => ({ width: { default: width, [NARROW]: "auto" }, flexShrink: 0 }),
	// a label's slot sized to its longest value, giving way before the title does
	fits: (width: string) => ({
		width: { default: width, [NARROW]: "auto" },
		flexShrink: 1,
		minWidth: 44,
	}),
	// under a row of column names, a slot is never narrower than its name, so a name is never cut
	named: (width: number) => ({ minWidth: { default: width, [NARROW]: 0 } }),
	w48: { width: { default: 48, [NARROW]: "auto" }, flexShrink: 0 },
	w72: { width: { default: 72, [NARROW]: "auto" }, flexShrink: 0 },
	w96: { width: { default: 96, [NARROW]: "auto" } },
	w112: { width: { default: 112, [NARROW]: "auto" } },
	w128: { width: { default: 128, [NARROW]: "auto" } },
	chip: {
		maxWidth: "100%",
		// one chip height for the row's chips: a label's, a project's, a date's (24px at the usual row).
		// On a phone it stays 24px, though a control there is a finger tall: it stands in a line of chips
		height: { default: `calc(${density.control} - 4px)`, [NARROW]: 24 },
		paddingInline: space.sm,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.line },
			":focus-visible": "transparent",
		},
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.panel },
		},
		color: color.muted,
		fontSize: font.sm,
		overflow: "hidden",
		whiteSpace: "nowrap",
		transitionProperty: "border-color, background-color",
		transitionDuration: { default: motion.fast, "@media (prefers-reduced-motion: reduce)": "0s" },
	},
	// the row of column names: quiet, shorter than a row, and not there on a phone, where a row is two lines
	heads: {
		marginInline: { default: space.md, [NARROW]: space.xs },
		display: { default: "flex", [NARROW]: "none" },
		minHeight: 28,
		flexShrink: 0,
		userSelect: "none",
	},
	head: {
		color: color.faint,
		fontSize: font.xs,
		fontWeight: weight.medium,
		whiteSpace: "nowrap",
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	// over a chip's words, which sit inside its padding
	headOverChip: { paddingInlineStart: 2 },
	// a short name over a column of glyphs, centred on them; it may reach a little past the glyph's width
	headOverGlyph: { justifyContent: "center", overflow: "visible" },
	// a chip that shows its border always, as wide as its own words
	chipOwn: {
		borderColor: color.lineStrong,
		borderRadius: corner.pill,
		paddingInline: space.md,
		color: color.muted,
		fontSize: font.meta,
	},
	// around values that are chips themselves (labels): no edge or padding to cut theirs
	chipBare: { borderWidth: 0, paddingInline: 0 },
	// What a crowded row is short of is given in this order: labels fold into "+N", then a chip with
	// its own width (a project) shortens its name, and only then do the columns of dates and counts
	// narrow, which would put them out of line with the rows above and below
	own: {
		width: "auto",
		maxWidth: { default: 200, [NARROW]: "none" },
		flexShrink: { default: 30, [NARROW]: 1 },
		minWidth: 28,
	},
	ownFolds: { flexShrink: 1000 },
	// on a phone a quiet cell has no pill to set it apart from the next: a little room instead
	quietSlot: { marginInlineEnd: { default: 0, [NARROW]: space.sm } },
	// a column of chips that draw themselves has the room of its widest value, the same on every row
	ownRoom: (width: string) => ({
		width: { default: width, [NARROW]: "auto" },
		maxWidth: { default: 200, [NARROW]: "none" },
	}),
	chipOpen: { borderColor: color.line, backgroundColor: color.panel },
	chipLocked: {
		borderColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "transparent" },
		},
		backgroundColor: "transparent",
	},
	// the title takes what the chips leave, but never less than its words need, up to 40% of the row:
	// past that the chips give way, labels first. Every row shares one flex basis, so a long title
	// never pushes its chips out of line
	title: {
		// under the cells, so the link inside reaches the whole row
		position: "static",
		zIndex: "auto",
		// 10px from the status mark to the title
		paddingInlineStart: { default: 0, [NARROW]: null },
		flexGrow: 1,
		flexShrink: 0,
		flexBasis: 0,
		// the same least room on every row, whatever its words: a row whose title is longer must not
		// squeeze its chips more than the row above it, or their columns zigzag (KIR-971)
		width: { default: "40%", [NARROW]: "auto" },
		minWidth: { default: "min(40%, 18rem)", [NARROW]: 0 },
		// on a phone the title shares its line with the start cells and an avatar, and truncates
		height: { default: 28, [NARROW]: "auto" },
		// a finger gets the title a whole row high, whatever the line holds
		// (a phone's row is two lines and the link covers both: its first line need not be a control high)
		minHeight: {
			default: 28,
			"@media (pointer: coarse)": { default: density.control, [NARROW]: 28 },
		},
		gap: space.sm,
		overflow: "clip",
	},
	// under a row of column names every row keeps the same room, so the columns line up
	titleUnderHeads: { minWidth: { default: "40%", [NARROW]: 0 } },
	// on a phone the first line is the start cells, the title and the compact end cells (an avatar);
	// the title's basis leaves them 32px each, and the other chips go to the second line
	// on a phone the title has its box's first line to itself; the second line goes under it
	titleTwoLines: { flexBasis: { default: 0, [NARROW]: "100%" } },
	/**
	 * The title and what follows it, in one box beside the marks that lead the row. On a wide row the
	 * box isn't there (its cells are the row's own); on a phone it wraps, so the second line starts
	 * under the title, not under the marks.
	 */
	rowBody: {
		display: { default: "contents", [NARROW]: "flex" },
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
		minWidth: 0,
		alignItems: "center",
		columnGap: 2,
		rowGap: space.xxs,
		flexWrap: { default: null, [NARROW]: "wrap" },
	},
	rowBodyOneLine: { flexWrap: "nowrap" },
	// a row of two lines on a phone keeps its marks on the first, beside the title
	rowTwoLines: { alignItems: { default: "center", [NARROW]: "flex-start" } },
	// the second line is close under the title and as tall as its chips, so no line of chips meets another
	lineTwo: {
		order: { default: 0, [NARROW]: 1 },
		height: { default: null, [NARROW]: 26 },
		alignItems: { default: null, [NARROW]: "center" },
	},
	lineBreak: {
		display: { default: "none", [NARROW]: "block" },
		order: 1,
		flexBasis: "100%",
		height: 0,
	},
	// The second line ends where the first does, so a row has one right edge: what the line holds
	// first (the pills), then this, which takes the room between, then the trailing dates and last
	// the people (the compact cells), whom the row is for
	lineSpacer: { display: { default: "none", [NARROW]: "block" }, order: 2, flexGrow: 1, height: 0 },
	lineTrail: { order: { default: 0, [NARROW]: 3 } },
	// a row with nothing for a second line but its dates and its people: one line, the title giving
	// way to them at its end
	rowOneLine: { flexWrap: "nowrap" },
	titleOneLine: { flexBasis: 0 },
	linePeople: { order: { default: 0, [NARROW]: 4 } },
	check: { margin: 0, accentColor: color.accent, flexShrink: 0 },
	// The checkbox sits in the row's start gutter, out of sight until the row is hovered or
	// reached by the keyboard, and stays once anything is selected. A click leaves the focus on the
	// checkbox, so focus alone would keep one in sight after its record is let go
	gutterHit: {
		position: "absolute",
		zIndex: 2,
		insetInlineStart: 8,
		insetBlockStart: "50%",
		translate: "0 -50%",
		placeItems: "center",
		width: 16,
		height: 16,
		cursor: "pointer",
		opacity: {
			default: 0,
			":has(:focus-visible)": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":has(:focus-visible)")]: 1,
		},
		// a finger has no hover to bring it out, and it would sit over the row's marks: on a touch
		// screen it shows only once something is selected
		display: { default: "grid", "@media (hover: none)": "none" },
	},
	gutterShown: { opacity: 1, display: "grid" },
	gutterCheck: {
		appearance: "none",
		margin: 0,
		width: 14,
		height: 14,
		borderRadius: 4,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: { default: color.controlLine, ":hover": color.muted, ":checked": color.accent },
		backgroundColor: { default: "transparent", ":checked": color.accent },
		backgroundImage: {
			default: "none",
			":checked": `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14'%3E%3Cpath d='M3.8 7.2l2.1 2.1 4.3-4.6' fill='none' stroke='white' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`,
		},
		backgroundSize: "100%",
		cursor: "pointer",
		outline: "none",
	},
	// a fingertip reaches the row's checkbox anywhere within 40px of it, not only on the 13px box
	hit: {
		position: "relative",
		display: "inline-flex",
		flexShrink: 0,
		// the cell clips at its 4px padding, so on a touch screen the area reaches toward the title instead
		"::after": {
			content: '""',
			position: "absolute",
			insetBlock: collectionTouch.checkInset,
			insetInlineStart: collectionTouch.checkInsetStart,
			insetInlineEnd: collectionTouch.checkInsetEnd,
		},
	},
	// where the id stands: how it looks is RecordKey's
	prefix: {
		minWidth: { default: 56, [NARROW]: 0 },
		// on a phone the id sits under the title, small, so the title keeps the row's width
		order: { default: 0, [NARROW]: 1 },
		lineHeight: { default: null, [NARROW]: 1.3 },
	},
	// the id as its own column (prefixAt), never under the title
	// a line a cell high, so on a phone's two-line row it sits on the first line with the marks
	prefixColumn: {
		order: 0,
		minWidth: 0,
		paddingInline: 0,
		marginInlineStart: -1,
		marginInlineEnd: -3,
		lineHeight: { default: null, [NARROW]: "28px" },
	},
	// the id and the title: side by side in a row, stacked on a phone
	titleStack: {
		display: { default: "contents", [NARROW]: "flex" },
		flexDirection: "column",
		flexGrow: 1,
		minWidth: 0,
	},
	titleText: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		overflowWrap: "anywhere",
		fontSize: font.sm,
		fontWeight: weight.medium,
		// the row's one bright text, over its dim cells
		color: color.fg,
		textDecoration: "none",
		// a finger's row also takes the 2px of clear border above and below it, so no strip of it is dead
		"::after": {
			content: '""',
			position: "absolute",
			insetInline: 0,
			insetBlock: { default: 0, "@media (pointer: coarse)": -2 },
		},
		// the link reaches the cell's edges for a finger, without making the line any taller
		paddingBlock: { default: null, "@media (pointer: coarse)": space.lg },
		marginBlock: { default: null, "@media (pointer: coarse)": `calc(-1 * ${space.lg})` },
	},
	// the note takes only the room the title leaves: it starts from nothing and grows into the rest,
	// so the title keeps its words and the note is what ends in an ellipsis
	note: {
		flexGrow: 1,
		flexShrink: 1,
		flexBasis: 0,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.faint,
		fontSize: font.sm,
		display: { default: "inline", [NARROW]: "none" },
	},
	// the note on a phone, where it leads the second line: only there, so it is read once
	notePhone: {
		display: { default: "none", [NARROW]: "block" },
		order: 1,
		flexShrink: 1,
		minWidth: 0,
		height: 20,
		lineHeight: "20px",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.faint,
		fontSize: font.sm,
	},
	peekButton: {
		marginInlineStart: "auto",
		flexShrink: 0,
		opacity: {
			default: 0,
			":focus-visible": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			"@media (hover: none)": 0,
		},
		transitionProperty: "opacity",
		transitionDuration: { default: motion.fast, "@media (prefers-reduced-motion: reduce)": "0s" },
	},
	peekGlyph: { width: 14, height: 14 },
	peekStroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 1.4 / 1.5)`,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	anchor: {
		width: 0,
		height: 0,
		padding: 0,
		margin: 0,
		borderWidth: 0,
		overflow: "hidden",
		opacity: 0,
	},
	refusal: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		maxWidth: 360,
		paddingInline: space.sm,
		height: 20,
		borderRadius: corner.pill,
		backgroundColor: tint.dangerSoft,
		color: color.danger,
		fontSize: font.xs,
	},
	refusalText: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	dismiss: {
		borderWidth: 0,
		padding: 0,
		backgroundColor: "transparent",
		color: "inherit",
		cursor: "pointer",
		fontSize: font.sm,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	trigger: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		height: "100%",
		minWidth: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: "inherit",
		font: "inherit",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	input: {
		boxSizing: "border-box",
		width: 160,
		height: `calc(${density.control} - 4px)`,
		paddingInline: space.sm,
		borderRadius: corner.control,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.fg,
		boxShadow: `0 0 0 3px ${tint.fgWash}`,
		backgroundColor: color.panel,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.sm, "@media (pointer: coarse)": "1rem" },
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	form: { display: "contents" },
	display: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		overflow: "hidden",
	},
	danger: { color: color.danger },
	indent: { flexShrink: 0 },
	depth1: { width: 16 },
	depth2: { width: 32 },
	depth3: { width: 48 },
	depth4: { width: 64 },
	depth5: { width: 80 },
	// a parent's fold button, or the room it takes beside a row with none, so nested titles line up
	fold: {
		flexShrink: 0,
		display: "inline-grid",
		placeItems: "center",
		width: 20,
		height: 20,
		marginInlineStart: `calc(-1 * ${space.xs})`,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		cursor: "pointer",
		transitionProperty: "rotate",
		transitionDuration: motion.fast,
	},
	foldSpace: { flexShrink: 0, width: 16 },
	foldGlyph: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.75,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	handle: { cursor: "grab", color: color.faint, fontSize: font.sm, userSelect: "none" },
	skeleton: {
		height: 12,
		marginBlock: 14,
		marginInline: space.xl,
		borderRadius: corner.tag,
		backgroundColor: color.hover,
	},
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
})

const depthStyles = [
	null,
	styles.depth1,
	styles.depth2,
	styles.depth3,
	styles.depth4,
	styles.depth5,
]
/** A cell's mark, by its name in the kit's icons; none for a name the kit lacks. */
const iconOf = (name: string | undefined): IconName | undefined =>
	Object.keys(iconPaths).find((key): key is IconName => key === name)

const MEASURED = new Set<PropertyKind>(["number", "rollup", "formula"])
const measured = new WeakMap<ReadonlyArray<Item>, Map<string, number>>()

/**
 * The widest formatted value of a numeric field among `records`, in characters: "$12,400.00" is 10.
 * Kept per records array, so scrolling a long list doesn't format it again.
 */
const widestValue = (
	records: ReadonlyArray<Item>,
	property: Property,
	locale: string | undefined,
) => {
	let byField = measured.get(records)
	if (byField === undefined) {
		byField = new Map()
		measured.set(records, byField)
	}
	const key = `${property.key}\u0000${locale ?? ""}\u0000${JSON.stringify(property.format ?? null)}`
	const known = byField.get(key)
	if (known !== undefined) {
		return known
	}
	let widest = 0
	for (const item of records) {
		widest = Math.max(
			widest,
			formatValue(property, item.values[property.key] ?? null, locale).length,
		)
	}
	byField.set(key, widest)
	return widest
}

/**
 * A numeric slot's width: the column's own `width`, or room for its widest value, between the kind's
 * usual width and 200px. Digits are tabular, so a character is about `1ch`.
 */
const numericWidth = (
	column: RecordListColumn,
	property: Property,
	records: ReadonlyArray<Item>,
	locale: string | undefined,
) => {
	// a width the list asks for gives way, down to its name, before the columns after it are pushed
	// off the row's end (KIR-1421)
	if (column.width !== undefined) {
		return styles.fits(`${Math.max(28, column.width)}px`)
	}
	if (iconOnly(column) || !MEASURED.has(property.kind)) {
		return null
	}
	const chars = widestValue(records, property, locale)
	const least = property.kind === "number" ? 48 : 96
	// a percent with its ring needs the ring's room (the ring and its gap) beside the number
	const beside = property.format?.ring === true ? 36 : 16
	return styles.sized(`clamp(${least}px, calc(${chars}ch + ${beside}px), 200px)`)
}

/** A column name's width: about 7px a letter at the names' size, and the room before it. */
const nameWidth = (label: string) => label.length * 7 + 4

/** Kinds whose chip is a label of any length: their slot fits the longest one the records hold. */
const LABELLED = new Set<PropertyKind>([
	"select",
	"person",
	"multiSelect",
	"relation",
	"text",
	"url",
	"email",
	"phone",
])

/** How many characters a chip shows for `value`: a list shows its first label, then "+N". */
const chipChars = (
	property: Property,
	value: Item["values"][string] | undefined,
	locale: string | undefined,
) => {
	if (isEmpty(value)) {
		return 0
	}
	if (property.kind !== "multiSelect" && property.kind !== "relation") {
		return formatValue(property, value, locale).length
	}
	const values = listOf(value)
	const first = values[0] === undefined ? "" : (optionOf(property, values[0])?.label ?? values[0])
	return first.length + (values.length > 1 ? 4 : 0)
}

/** The widest chip a field shows among `records`, in characters; 0 when every record leaves it empty. */
const widestChip = (
	records: ReadonlyArray<Item>,
	property: Property,
	locale: string | undefined,
) => {
	let byField = measured.get(records)
	if (byField === undefined) {
		byField = new Map()
		measured.set(records, byField)
	}
	const key = `chip\u0000${property.key}\u0000${locale ?? ""}`
	const known = byField.get(key)
	if (known !== undefined) {
		return known
	}
	let widest = 0
	for (const item of records) {
		widest = Math.max(widest, chipChars(property, item.values[property.key], locale))
	}
	byField.set(key, widest)
	return widest
}

/**
 * A chip's slot sized to what the records put in it, so the title takes the rest of the row: a field
 * every record leaves empty keeps a 28px target to set it, and a label fits its longest value, up to
 * the kind's usual width or 200px for a label.
 */
const contentWidth = (
	column: RecordListColumn,
	property: Property,
	records: ReadonlyArray<Item>,
	locale: string | undefined,
	headed = false,
) => {
	if (iconOnly(column) || property.kind === "checkbox") {
		return null
	}
	const chars = LABELLED.has(property.kind)
		? widestChip(records, property, locale)
		: records.some((item) => !isEmpty(item.values[property.key]))
			? -1
			: 0
	// under a row of column names, an empty column is still as wide as its name
	if (chars === 0) {
		return styles.sized(headed ? `calc(${property.label.length} * .8ch + 12px)` : "28px")
	}
	if (chars < 0) {
		return null
	}
	// a proportional letter is about .85 of a digit; then the chip's padding, border, and a tone's
	// dot, or an option's glyph and its gap where the field's options carry one
	const mark = property.options?.some((option) => option.glyph !== undefined) === true ? 40 : 28
	return styles.fits(`clamp(48px, calc(${chars} * .85ch + ${mark}px), 200px)`)
}

/** A chip's width by its field's kind, so a list's columns line up from row to row. */

const chipWidth = (kind: PropertyKind, glyph: boolean) => {
	if (glyph) {
		return styles.w28
	}
	switch (kind) {
		case "number":
		case "checkbox":
			return styles.w48
		case "date":
		case "rating":
			return styles.w72
		case "rollup":
		case "formula":
			return styles.w96
		case "select":
		case "person":
		case "phone":
			return styles.w112
		default:
			return styles.w128
	}
}

const FoldGlyph = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 16 16",
			width: "12",
			height: "12",
			"aria-hidden": "true",
			...sx(styles.foldGlyph),
		})
		.children(h.path.attrs({ d: "M4 6l4 4 4-4" }))

const PeekGlyph = <M>(h: Html.H<M>) =>
	h.svg.attrs({ viewBox: "0 0 16 16", "aria-hidden": "true", ...sx(styles.peekGlyph) }).children(
		h.path.attrs({
			d: "M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z",
			...sx(styles.peekStroke),
		}),
		h.circle.attrs({ cx: "8", cy: "8", r: "2", ...sx(styles.peekStroke) }),
	)

const entryKey = (e: Entry) => (e._tag === "Group" ? groupKey(e.group.value) : e.item.id)

type Asking = Pick<RecordListProps, "asked" | "view">

/** Whether the list is asked for something else than before; `asked` not known yet is no answer. */
const askedAnew = (now: Asking, before: Asking) =>
	(now.asked !== undefined && before.asked !== undefined && now.asked !== before.asked) ||
	JSON.stringify(now.view) !== JSON.stringify(before.view)

export const RecordList = /* @__PURE__ */ Html.component({
	name: "RecordList",
	props: RecordListProps,
	model: RecordListModel,
	message: RecordListMessage,
	events: RecordListEvents,
	reads: {
		locale: localeSource,
		toast: { provider: ToastProvider, optional: true },
		direction,
	},
	slots: ["empty"],
	restore: (model) => ({
		...model,
		nonce: makeRequestNonce(),
		editing: null,
		targets: [],
		draft: "",
		query: "",
		// Back from a record is to the rows it was opened from
		scroll:
			model.visible === null
				? null
				: {
						target: {
							_tag: "Index" as const,
							index: model.visible.first,
							offset: model.visible.into,
						},
						id: model.seq,
					},
		seq: model.seq + 1,
		visible: null,
		dragging: null,
		peek: null,
		pointed: null,
		focusOn: "nothing" as const,
		rowMenu: contextMenuClosed,
		selecting: "picked" as const,
	}),
}).make({
	init: ($) => ({
		nonce: makeRequestNonce(),
		seq: 0,
		focus: null,
		selected: [],
		anchor: null,
		editing: null,
		targets: [],
		draft: "",
		query: "",
		pending: [],
		dismissed: [],
		toasted: [],
		collapsed: $.props.folded ?? [],
		scroll: null,
		visible: null,
		dragging: null,
		placed: [],
		peek: null,
		pointed: null,
		focusOn: "nothing",
		rowMenu: contextMenuClosed,
		selecting: "picked",
	}),
	// a row the app just added is gone to once it is on the list: it may land in a group far down,
	// out of view, and is often filed before the list has read it
	onPropsChange: (props, previous) => {
		const newest = props.fresh?.at(-1)
		const landed = (p: typeof props) =>
			newest !== undefined &&
			p.fresh?.includes(newest) === true &&
			p.records.some((record) => record.id === newest)
		return newest !== undefined && landed(props) && !landed(previous)
			? RecordListMessage.FreshLanded({ item: newest })
			: props.folded !== undefined && props.folded !== previous.folded
				? RecordListMessage.FoldedByApp({ folded: props.folded })
				: askedAnew(props, previous)
					? RecordListMessage.AskedAnew()
					: props.records !== previous.records || props.more !== previous.more
						? RecordListMessage.RecordsCame()
						: undefined
	},
	subscriptions: ($) => [
		ListAgent($),
		// pressed inside the list, its own keydown takes these and cancels them, so this never hears them
		$.props.pageKeys === true &&
			pageKeys(
				ownPresses(
					$.props.ownKeys,
					[
						...PAGE_KEYS,
						// a selection is cleared from anywhere on the page, as the rule lets a key through: not
						// while a field, menu or dialog has the key; no selection, no claim on Escape
						...(hasVisibleSelection($.model, $.props) || $.model.peek !== null ? ["Escape"] : []),
						// with the mouse on a row: Enter and the field keys act on it, as on a row focused by keys
						...(pointedFree($.model) === null
							? []
							: [
									"Enter",
									...usableShortcuts($.props.shortcuts, $.props.fields).map((sc) => sc.key),
								]),
					].map((key) => ({
						id: listKeyRows($.props).find((row) => row.key === key)?.id,
						key,
						shift: false,
						message: RecordListMessage.PressedPageKey({ key }),
					})),
				),
			),
		// where focus is, for the row under the mouse: every element's focus passes the window first
		// (capture), losing it leaves the page itself, and a press starts over (a click on the page)
		// ⌘K with rows selected asks for the actions on them, as the bar's first action does. It is heard
		// ahead of the shell's Search (capture, and it keeps the press): with none selected it is Search's
		$.props.pageKeys === true &&
			hasSelectionActions($.model, $.props) &&
			HtmlSubscription.keySequences(
				ownPresses($.props.ownKeys, [
					{
						...SEARCH_KEY,
						message: RecordListMessage.ClickedAction({ action: $.props.actions?.[0]?.id ?? "" }),
					},
				]),
				{ capture: true },
			),
		$.props.pageKeys === true &&
			HtmlSubscription.onWindow("focus", () => RecordListMessage.MovedFocus({ to: "elsewhere" }), {
				capture: true,
			}),
		$.props.pageKeys === true &&
			HtmlSubscription.onWindow("blur", () => RecordListMessage.MovedFocus({ to: "nothing" }), {
				capture: true,
			}),
		$.props.pageKeys === true &&
			HtmlSubscription.onDocument(
				"mousedown",
				() => RecordListMessage.MovedFocus({ to: "nothing" }),
				{ capture: true },
			),
		RefusalToasts(untoasted($.model.pending, $.props.outcomes, $.model.toasted), (requests) =>
			RecordListMessage.RefusedEdits({ requests }),
		),
	],
	update: ($, message) => {
		const props = $.props
		const model = $.model
		const selecting = model.selecting === "everything"
		const moves = movesOf(model, props)
		const layout = layoutOf(withLocale($, props), model.collapsed, moves)
		const pending = prunePending(model.pending, props.records, props.outcomes, model.dismissed)
		const shortcuts = usableShortcuts(props.shortcuts, props.fields)
		const closed = { editing: null, targets: [], draft: "", query: "" }
		/** the groups and parents folded now, said to the app, which may keep them */
		const folded = (next: ReadonlyArray<string>) =>
			$.evolve({ collapsed: next }).emit(RecordListEvents.Folded({ collapsed: next }))

		/**
		 * Opens a record (Enter on its title, a row activated, Open on its peek): a record drawn as a
		 * link is followed there, as a click on it would be, so no host has to answer for it; one
		 * with no link asks the host with `RequestedOpen`.
		 */
		const opened = (id: string, closingPeek = false) => {
			const href = layout.byId.get(id)?.href
			if (href === undefined) {
				const asked = RecordListEvents.RequestedOpen({ item: id })
				return closingPeek ? $.evolve({ peek: null }).emit(asked) : $.emit(asked)
			}
			const follow = FollowLink.make({ href }).pipe(Command.asNoop)
			const said = RecordListEvents.Opened({ item: id, among: layout.rows })
			return (closingPeek ? $.evolve({ peek: null }) : $.evolve({})).emit(said).run(follow)
		}

		/**
		 * Asks for new values, one request per row whose value changes, and closes the editor (giving
		 * focus back to its cell when `refocus`). Locked rows and invalid values are left out.
		 */
		const commitMany = (
			key: string,
			rows: ReadonlyArray<string>,
			valueFor: (item: Item) => Value,
			refocus: boolean,
		) => {
			const property = propertyOf(props, key)
			const asks: Array<Edit> = []
			let seq = model.seq
			if (property !== undefined) {
				for (const id of rows) {
					const item = layout.byId.get(id)
					if (item === undefined || lockedReason(props, item, key) !== undefined) {
						continue
					}
					const value = valueFor(item)
					if (
						invalidValue(property, value) !== undefined ||
						sameValue(shownValue(model, props, item, key), value)
					) {
						continue
					}
					asks.push({ request: `${model.nonce}.${seq}`, item: id, key, value })
					seq += 1
				}
			}
			// an edit can sort the focused row out of view: the view follows it, so focus can go back
			const at = refocus && asks.length > 0 ? effectiveFocus(layout, model) : null
			const index = at === null ? undefined : layout.at.get(at.item)
			const follow =
				index === undefined
					? {}
					: {
							scroll: {
								target: { _tag: "Key" as const, key: layout.keys[index] ?? "" },
								align: "nearest" as const,
								id: seq,
							},
						}
			const asked = $.evolve({ ...closed, seq, pending: [...pending, ...asks], ...follow })
			const [first, ...rest] = asks
			const step =
				first === undefined
					? asked
					: asked.emit(RecordListEvents.RequestedEdits({ edits: [first, ...rest] }))
			return refocus ? step.run(focusBack()) : step
		}

		/** where focus goes when the editor closes: the cell focused when it opened (a shortcut leaves it put) */
		const focusBack = () => {
			const at = effectiveFocus(layout, model)
			return focusCell(at?.item ?? "", at?.key ?? TITLE)
		}

		/** the rows the open editor writes to */
		const editTargets = () =>
			model.targets.length > 0 ? model.targets : model.editing === null ? [] : [model.editing.item]

		/** starts editing a cell for `rows`, or toggles a checkbox on them */
		const edit = (
			itemId: string,
			key: string,
			rows: ReadonlyArray<string> = [itemId],
			shortcut = false,
		) => {
			if (shortcut && selecting) {
				return $.model
			}
			const item = layout.byId.get(itemId)
			const property = propertyOf(props, key)
			if (
				item === undefined ||
				property === undefined ||
				lockedReason(props, item, key) !== undefined
			) {
				return $.evolve({ focus: layout.cells.includes(key) ? { item: itemId, key } : model.focus })
			}
			const targets = rows.length > 1 ? rows : []
			switch (editorOf(property)) {
				case "toggle": {
					const next = shownValue(model, props, item, key) !== true
					return commitMany(key, rows, () => next, false)
				}
				case "menu": {
					// by its key or by a click, the search has focus in this same turn: the letters typed next find
					// a choice, and none of them runs as a key of the list
					return $.evolve({
						focus: shortcut ? effectiveFocus(layout, model) : { item: itemId, key },
						editing: { item: itemId, key },
						targets,
						query: "",
					}).run(focusOpened(EditorSearch))
				}
				case "input":
					// an input lives in its cell: a field the row doesn't show can't be typed into here
					return layout.cells.includes(key)
						? $.evolve({
								focus: { item: itemId, key },
								editing: { item: itemId, key },
								targets,
								draft: inputText(shownValue(model, props, item, key)),
							}).run(HtmlCommand.focus(Editor, silent))
						: $.model
				case "none":
					return $.model
			}
		}

		const changeSelection = (
			selected: ReadonlyArray<string>,
			anchor: string | null,
			selecting: typeof Selecting.Type = "picked",
		) => {
			const next = [...new Set(selected)]
			const step = $.evolve({ selected: next, anchor, pending, selecting })
			return sameValue(next, model.selected)
				? step
				: step.emit(RecordListEvents.Selected({ items: next }))
		}

		/** every row, and while the app has more, those it gives next: asked for until there are none */
		const selectEverything = () => {
			const picked = changeSelection(
				layout.order.map((i) => i.id),
				model.anchor,
				props.more ? "everything" : "picked",
			)
			return props.more === true ? picked.emit(RecordListEvents.RequestedMore()) : picked
		}

		/** the row in the selection, or out of it */
		const flipped = (itemId: string) =>
			model.selected.includes(itemId)
				? changeSelection(
						model.selected.filter((id) => id !== itemId),
						itemId,
					)
				: changeSelection([...model.selected, itemId], itemId)

		const toggleOne = (itemId: string, shift: boolean) => {
			if (props.selectable === false || !layout.byId.has(itemId)) {
				return $.model
			}
			if (shift && model.anchor !== null) {
				const span = range(layout, model.anchor, itemId)
				return changeSelection([...model.selected, ...span], model.anchor)
			}
			return flipped(itemId)
		}

		const scrollTo = (index: number) => ({
			target: { _tag: "Key" as const, key: layout.keys[index] ?? "" },
			align: "nearest" as const,
			id: model.seq,
		})

		/** moves focus to an entry (and cell), scrolling it into view first */
		const card = props.peek !== "sheet"
		const moveTo = (index: number, key: string, extend: boolean) => {
			const at = Math.max(0, Math.min(layout.entries.length - 1, index))
			const target = layout.entries[at]
			if (target === undefined) {
				return $.model
			}
			const itemId = target._tag === "Row" ? target.item.id : groupKey(target.group.value)
			const cellKey = target._tag === "Row" ? key : TITLE
			// the peek card follows focus while it's open
			const follow = card && model.peek !== null && target._tag === "Row" ? { peek: itemId } : {}
			const step = $.evolve({
				focus: { item: itemId, key: cellKey },
				scroll: scrollTo(at),
				seq: model.seq + 1,
				...follow,
			})
			if (extend && target._tag === "Row" && props.selectable !== false) {
				const span = range(layout, model.anchor ?? model.focus?.item ?? itemId, itemId)
				const next = [...new Set([...model.selected, ...span])]
				return step
					.evolve({ selected: next, anchor: model.anchor ?? model.focus?.item ?? itemId })
					.emit(RecordListEvents.Selected({ items: next }))
					.run(focusCell(itemId, cellKey))
			}
			return step.run(focusCell(itemId, cellKey))
		}

		/**
		 * Puts a row before another in a group (null: last), and asks for the reorder. A row landing in
		 * another group takes its value, and one landing among rows sorted by a choice (a priority)
		 * takes its neighbours', so it stays where it was put. It sits there before the app answers.
		 */
		const reorder = (itemId: string, before: string | null, group: string | null = null) => {
			const item = layout.byId.get(itemId)
			if (props.reorderable !== true || itemId === before || item === undefined) {
				return $.evolve({ dragging: null })
			}
			const view = viewOf(props.view, "list")
			const groupBy = layout.grouped?.key
			const into =
				group ??
				(groupBy === undefined ? null : groupValue(shownValue(model, props, item, groupBy)))
			// a group no picker offers (a value that comes with another change) takes no drops
			const closed =
				props.fields
					.find((f) => f.key === groupBy)
					?.options?.some((o) => o.value === into && o.offered === false) === true
			if (closed && into !== groupValue(shownValue(model, props, item, groupBy ?? ""))) {
				return $.evolve({ dragging: null })
			}
			const shown: Item = {
				...item,
				values: {
					...item.values,
					...Object.fromEntries(
						view.sort.map((s) => [s.key, shownValue(model, props, item, s.key)]),
					),
				},
			}
			const others = layout.entries.flatMap((e) =>
				e._tag === "Row" && e.item.id !== itemId && (into === null || e.group === into)
					? [e.item]
					: [],
			)
			const values: Item["values"] = {
				...(groupBy !== undefined &&
				into !== null &&
				into !== groupValue(shownValue(model, props, item, groupBy))
					? { [groupBy]: into === "" ? null : into }
					: {}),
				...sortedDropValues(others, props.fields, view.sort, shown, before, props.locale),
			}
			let seq = model.seq
			const asks: Array<Edit> = []
			for (const [key, value] of Object.entries(values)) {
				if (lockedReason(props, item, key) !== undefined) {
					continue
				}
				asks.push({ request: `${model.nonce}.${seq}`, item: itemId, key, value })
				seq += 1
			}
			const placed = [
				...moves.placed.filter((p) => p.item !== itemId),
				{ item: itemId, before, group: into ?? "" },
			].slice(-20)
			const step = asks.reduce(
				(st, ask) => st.emit(RecordListEvents.RequestedEdits({ edits: [ask] })),
				$.evolve({ dragging: null, seq, pending: [...pending, ...asks], placed }).emit(
					RecordListEvents.RequestedReorder({ item: itemId, before }),
				),
			)
			return step
		}

		const peekAt = (itemId: string) =>
			// Space on the row the card shows puts it away; the card leaves focus on the row
			card && model.peek === itemId
				? $.evolve({ peek: null })
				: layout.byId.has(itemId)
					? $.evolve({
							peek: itemId,
							focus: model.focus?.item === itemId ? model.focus : { item: itemId, key: TITLE },
							...closed,
						})
					: $.model

		/** closes Peek and gives focus back to the row it showed */
		const closePeek = () => {
			if (model.peek === null) {
				return $.model
			}
			const index = layout.at.get(model.peek)
			if (index === undefined) {
				return $.evolve({ peek: null })
			}
			const key = model.focus?.item === model.peek ? model.focus.key : TITLE
			return $.evolve({
				peek: null,
				focus: { item: model.peek, key },
				scroll: scrollTo(index),
				seq: model.seq + 1,
			}).run(focusCell(model.peek, key))
		}

		/** a choice picked in the open picker, for every row it edits */
		const pickOption = (value: string, checked: boolean | undefined) => {
			if (model.editing === null) {
				return $.model
			}
			const { item: itemId, key } = model.editing
			const property = propertyOf(props, key)
			const focused = layout.byId.get(itemId)
			if (focused === undefined || property === undefined) {
				return $.evolve(closed)
			}
			const rows = editTargets()
			if (value === NEW_CHOICE) {
				// the typed name, as a new choice for the rows: the app adds it and gives it to them
				const label = model.query.trim()
				if (label === "") {
					return $.model
				}
				const ask = RecordListEvents.RequestedNewChoice({ key, label, items: rows })
				return (
					picksMany(property) ? $.evolve({ query: "" }) : $.evolve(closed).run(focusBack())
				).emit(ask)
			}
			if (picksMany(property)) {
				// every row gains the choice, or every row loses it, as the focused row's box now says
				const adding = checked ?? !holds(shownValue(model, props, focused, key), value)
				const step = commitMany(
					key,
					rows,
					(item) => {
						const current = shownValue(model, props, item, key)
						const list = isList(current) ? current.filter((v) => v !== value) : []
						return adding ? [...list, value] : list
					},
					false,
				)
				// keep the menu open for more choices
				return step.evolve({ editing: model.editing, targets: model.targets })
			}
			const picked = menuPick(value, NONE)
			// a choice of the field offered beside this one sets that field, and leaves this one
			if (picked._tag === "Also") {
				return commitMany(picked.key, rows, () => picked.value, true)
			}
			const next = picked._tag === "None" ? null : choiceValue(property, picked.value)
			return commitMany(key, rows, () => next, true)
		}

		// the row under the mouse is what x, Enter and the field keys act on, until j or k moves focus; undefined
		// when none is, or the key is one that moves
		const onPointed = (key: string, inList = false) => {
			// a key the list itself heard is one pressed with focus inside it, whatever the last focus event said
			const free = inList ? model.pointed : pointedFree(model)
			const pointed = free !== null && layout.byId.has(free) ? free : null
			if (
				pointed === null ||
				key === "j" ||
				key === "k" ||
				key === "ArrowDown" ||
				key === "ArrowUp"
			) {
				return undefined
			}
			if (key === "x") {
				return props.selectable === false ? $.model : flipped(pointed)
			}
			if (key === "Enter") {
				return opened(pointed)
			}
			const field = shortcuts.find((sc) => sc.key === key)?.field
			return field === undefined
				? $.model
				: edit(pointed, field, shortcutTargets(pointed, visibleSelection(model, layout)), true)
		}
		return RecordListMessage.match(message, {
			FocusedCell: ({ item, key }) => {
				if (model.focus?.item === item && model.focus.key === key) {
					return $.model
				}
				// the focused row left (an edit moved it out of the view) and focus fell to the next row's
				// first cell: keep the column it was in, so Enter still opens and the shortcuts still apply
				const left =
					model.focus !== null &&
					!layout.at.has(model.focus.item) &&
					model.focus.key !== key &&
					(model.focus.key === TITLE || layout.cells.includes(model.focus.key))
				return left
					? $.evolve({ focus: { item, key: model.focus.key } }).run(
							focusCell(item, model.focus.key),
						)
					: $.evolve({ focus: { item, key } })
			},
			ClickedCell: ({ item, key }) =>
				key === TITLE ? $.evolve({ focus: { item, key } }) : edit(item, key),
			PressedPageKey: ({ key }) => {
				// the peek card goes first, then the selection, as inside the list
				if (key === "Escape") {
					if (card && model.peek !== null) {
						return $.evolve({ peek: null })
					}
					return model.selected.length > 0 ? changeSelection([], null) : $.model
				}
				const fromPointed = onPointed(key)
				if (fromPointed !== undefined) {
					return fromPointed
				}
				// the reader comes into the list at its current row, or the first row after a heading
				// (a heading alone when no group is open); x also selects it, as there
				const focus = effectiveFocus(layout, model)
				const current = focus === null ? undefined : layout.at.get(focus.item)
				if (focus === null || current === undefined) {
					return $.model
				}
				const index = rowFrom(layout, current, 1) ?? rowFrom(layout, current, -1) ?? current
				const entry = layout.entries[index]
				const at =
					index === current || entry?._tag !== "Row" ? focus : { item: entry.item.id, key: TITLE }
				const selects = key === "x" && entry?._tag === "Row" && props.selectable !== false
				return (selects ? flipped(at.item) : $.evolve({}))
					.evolve({ focus: at, scroll: scrollTo(index), seq: model.seq + 1 })
					.run(focusCell(at.item, at.key))
			},
			PressedKey: ({ key, shift, alt, mod }) => {
				const focus = effectiveFocus(layout, model)
				// focus left on a heading, or on none, by a menu that closed onto it: the keys still
				// act on the row under the mouse, as they do before any focus
				const onHeading =
					focus === null || layout.entries[layout.at.get(focus.item) ?? -1]?._tag === "Group"
				const fromPointed = onHeading ? onPointed(key, true) : undefined
				if (fromPointed !== undefined) {
					return fromPointed
				}
				if (focus === null) {
					return $.model
				}
				const index = layout.at.get(focus.item)
				const entry = index === undefined ? undefined : layout.entries[index]
				if (index === undefined || entry === undefined) {
					return $.model
				}
				const col = Math.max(0, layout.cells.indexOf(focus.key))
				const onGroup = entry._tag === "Group"
				// Shift+x selects the range from the anchor, as Shift+click does
				if ((key === "x" || key === "X") && shift && !mod && !alt) {
					return onGroup ? $.model : toggleOne(entry.item.id, true)
				}
				const intent = collectionIntent({ key, shift, alt, mod }, shortcuts)
				if (intent !== null) {
					switch (intent._tag) {
						case "Move":
							return moveTo(
								rowFrom(layout, index + intent.by, intent.by) ?? index,
								focus.key,
								intent.extend,
							)
						case "Select":
							return onGroup ? $.model : toggleOne(entry.item.id, false)
						case "Peek": {
							if (onGroup) {
								return $.model
							}
							const property = propertyOf(props, focus.key)
							return property !== undefined && editorOf(property) === "toggle"
								? edit(entry.item.id, focus.key)
								: peekAt(entry.item.id)
						}
						case "Shortcut":
							return onGroup
								? $.model
								: edit(
										entry.item.id,
										intent.field,
										shortcutTargets(entry.item.id, visibleSelection(model, layout)),
										true,
									)
					}
				}
				const keyed = onGroup ? undefined : actionFor(props.actions, { key, shift, alt, mod })
				if (!selecting && keyed !== undefined && entry._tag === "Row") {
					return $.emit(
						RecordListEvents.RequestedAction({
							action: keyed.id,
							items: shortcutTargets(entry.item.id, visibleSelection(model, layout)),
						}),
					)
				}
				switch (key) {
					case "ArrowDown":
					case "ArrowUp": {
						const delta = key === "ArrowDown" ? 1 : -1
						if (alt && entry._tag === "Row") {
							// move the row past its neighbour, within the list's own order
							const ids = layout.order.map((i) => i.id)
							const at = ids.indexOf(entry.item.id)
							const before = delta === 1 ? (ids[at + 2] ?? null) : (ids[at - 1] ?? undefined)
							return before === undefined ? $.model : reorder(entry.item.id, before)
						}
						return moveTo(index + delta, focus.key, shift)
					}
					case "PageDown":
					case "PageUp":
						return moveTo(index + (key === "PageDown" ? 10 : -10), focus.key, shift)
					case "Home":
					case "End":
						if (mod || onGroup) {
							return moveTo(key === "Home" ? 0 : layout.entries.length - 1, focus.key, shift)
						}
						return moveTo(
							index,
							(key === "Home" ? layout.cells[0] : layout.cells.at(-1)) ?? focus.key,
							false,
						)
					case "ArrowLeft":
					case "ArrowRight": {
						if (onGroup) {
							const collapsed = entry.collapsed
							return (inlineKey(key, $.reads.direction) === "ArrowLeft") === collapsed
								? $.model
								: folded(togglesGroup(model.collapsed, entry.group.value, collapsed))
						}
						const forward = inlineKey(key, $.reads.direction) === "ArrowRight"
						// on a parent's title, the arrows unfold and fold its rows first
						if (
							entry._tag === "Row" &&
							focus.key === TITLE &&
							(entry.children ?? 0) > 0 &&
							forward === (entry.folded === true)
						) {
							const fold = foldKey(entry.item.id)
							return folded(togglesGroup(model.collapsed, fold, forward))
						}
						const next = layout.cells[col + (forward ? 1 : -1)]
						return next === undefined ? $.model : moveTo(index, next, false)
					}
					case "Enter":
					case "F2":
						if (onGroup) {
							return folded(togglesGroup(model.collapsed, entry.group.value, entry.collapsed))
						}
						if (focus.key === TITLE) {
							return key === "Enter" ? opened(entry.item.id) : $.model
						}
						return edit(entry.item.id, focus.key)
					case "a":
					case "A":
						return mod && props.selectable !== false ? selectEverything() : $.model
					case "Escape":
						// the peek card goes first, then the selection
						if (card && model.peek !== null) {
							return $.evolve({ peek: null })
						}
						return model.selected.length > 0 ? changeSelection([], null) : $.model
					default:
						return $.model
				}
			},
			ClickedSelect: ({ item, shift }) => toggleOne(item, shift),
			RequestedSelection: ({ items }) =>
				props.selectable === false
					? $.model
					: changeSelection(
							items.filter((id) => layout.byId.has(id)),
							items.at(-1) ?? null,
						),
			ClickedClearSelection: () => changeSelection([], null),
			// the bar's field buttons do what the field's key does on a selected row
			ClickedSelectionField: ({ field }) => {
				const rows = visibleSelection(model, layout)
				const focused = effectiveFocus(layout, model)?.item
				const row = focused !== undefined && rows.includes(focused) ? focused : rows[0]
				return row === undefined ? $.model : edit(row, field, rows, true)
			},
			ClickedAction: ({ action }) => {
				const items = visibleSelection(model, layout)
				return items.length === 0 ||
					selecting ||
					!(props.actions ?? []).some((a) => a.id === action)
					? $.model
					: $.emit(RecordListEvents.RequestedAction({ action, items }))
			},
			ToggledGroup: ({ group }) => {
				const next = togglesGroup(model.collapsed, group, model.collapsed.includes(group))
				// a folded group can leave the list too short to scroll: ask for more now
				return $.evolve({ collapsed: next }).emit(
					RecordListEvents.Folded({ collapsed: next }),
					...(props.more === true ? [RecordListEvents.RequestedMore()] : []),
				)
			},
			FoldedByApp: ({ folded: kept }) => $.evolve({ collapsed: kept }),
			Scrolled: ({ first, last, into, atEnd }) => {
				const more = props.more === true && (atEnd || last >= layout.keys.length - MORE_WITHIN)
				const seen = model.visible
				if (seen?.first === first && seen.last === last && seen.into === into) {
					return more ? $.emit(RecordListEvents.RequestedMore()) : $.model
				}
				const step = $.evolve({ visible: { first, last, into } })
				return more ? step.emit(RecordListEvents.RequestedMore()) : step
			},
			RecordsCame: () => (selecting ? selectEverything() : $.model),
			// rows that come by themselves leave the view where it is; these were asked for, and what is
			// now first is seen
			AskedAnew: () =>
				(selecting ? selectEverything() : $.evolve({})).evolve({
					scroll: { target: { _tag: "Offset", offset: 0 }, id: model.seq },
					seq: model.seq + 1,
				}),
			// a row in a folded group, or filtered out, has no place to go to: the view stays
			FreshLanded: ({ item }) => {
				const index = layout.at.get(item)
				return index === undefined
					? $.model
					: $.evolve({ scroll: scrollTo(index), seq: model.seq + 1 })
			},
			ActivatedRow: ({ item }) => (layout.byId.has(item) ? opened(item) : $.model),
			FollowedTitle: ({ item }) => $.emit(RecordListEvents.Opened({ item, among: layout.rows })),
			CommittedEdit: ({ item, key, value }) => commitMany(key, [item], () => value, false),
			UpdatedDraft: ({ text }) => $.evolve({ draft: text }),
			SubmittedDraft: () => {
				if (model.editing === null) {
					return $.model
				}
				const property = propertyOf(props, model.editing.key)
				if (property === undefined) {
					return $.evolve(closed)
				}
				const value = parseInput(property, model.draft)
				return commitMany(model.editing.key, editTargets(), () => value, true)
			},
			PressedEditorEscape: () =>
				model.editing === null
					? $.model
					: $.evolve(closed).run(focusCell(model.editing.item, model.editing.key)),
			BlurredEditor: () => {
				if (model.editing === null) {
					return $.model
				}
				const property = propertyOf(props, model.editing.key)
				if (property === undefined || editorOf(property) !== "input") {
					return $.model
				}
				const value = parseInput(property, model.draft)
				return commitMany(model.editing.key, editTargets(), () => value, false)
			},
			RequestedCloseEditor: () => {
				if (model.editing === null) {
					return $.model
				}
				return $.evolve(closed).run(focusBack())
			},
			PickedEditorOption: ({ value, checked }) => pickOption(value, checked),
			RequestedEditorQuery: ({ query }) => {
				// a digit typed into the empty search picks that choice: 1 is the first, 0 the empty one
				const property = model.editing === null ? undefined : propertyOf(props, model.editing.key)
				const item = model.editing === null ? undefined : layout.byId.get(model.editing.item)
				if (property === undefined || item === undefined || editorOf(property) !== "menu") {
					return $.evolve({ query })
				}
				const value = digitPick(
					pickerItems(
						property,
						heldIn(model, props, layout, property, item),
						model.targets.length,
						"",
					),
					NONE,
					model.query,
					query,
				)
				return value === undefined ? $.evolve({ query }) : pickOption(value, undefined)
			},
			ClickedDismissRefusal: ({ request }) =>
				$.evolve({
					dismissed: [...model.dismissed.slice(-49), request],
					pending: pending.filter((e) => e.request !== request),
				}),
			// a sub-group's + starts the record in its group and its sub-group
			ClickedCreate: ({ group }) => $.emit(createIn(layout, group)),
			ClickedClearFilters: () =>
				$.emit(RecordListEvents.RequestedView({ view: unfiltered(props) })),
			ClickedPeek: ({ item }) => peekAt(item),
			HoveredRow: ({ item }) =>
				item !== null && card && model.peek !== null && model.peek !== item && layout.byId.has(item)
					? $.evolve({ peek: item, pointed: item })
					: model.pointed === item
						? $.model
						: $.evolve({ pointed: item }),
			MovedFocus: ({ to }) => (model.focusOn === to ? $.model : $.evolve({ focusOn: to })),
			ClosedPeek: closePeek,
			SteppedPeek: ({ by }) => {
				if (model.peek === null) {
					return $.model
				}
				const next = layout.rows[layout.rows.indexOf(model.peek) + by]
				if (next === undefined) {
					return $.model
				}
				const key =
					model.focus !== null && layout.cells.includes(model.focus.key) ? model.focus.key : TITLE
				return $.evolve({
					peek: next,
					focus: { item: next, key },
					scroll: scrollTo(layout.at.get(next) ?? -1),
					seq: model.seq + 1,
				})
			},
			OpenedPeekRecord: () =>
				model.peek === null || !layout.byId.has(model.peek) ? $.model : opened(model.peek, true),
			RefusedEdits: ({ requests }) => {
				const step = $.evolve({ toasted: [...model.toasted, ...requests].slice(-50) })
				const [first, ...rest] = refusalToasts(
					requests,
					model.pending,
					props.records,
					props.fields,
					props.outcomes,
					NONE_IN_EDITOR,
				)
				return first === undefined
					? step
					: rest.reduce(
							(sent, toast) => sent.send(ToastProvider, toast),
							step.send(ToastProvider, first),
						)
			},
			ChangedRowMenu: ({ menu, item }) => {
				if (selecting && menu.open) {
					return $.model
				}
				const next = $.evolve({ rowMenu: menu })
				const opening =
					menu.open &&
					item !== null &&
					(!model.rowMenu.open || model.rowMenu.target !== menu.target)
				return opening
					? next.emit(
							RecordListEvents.OpenedMenu({
								items: [...shortcutTargets(item, visibleSelection(model, layout))],
							}),
						)
					: next
			},
			PickedRowMenu: ({ item, event }) => {
				if (selecting) {
					return $.evolve({ rowMenu: contextMenuClosed })
				}
				const rows = shortcutTargets(item, visibleSelection(model, layout)).flatMap(
					(id) => layout.byId.get(id) ?? [],
				)
				const pick = recordMenuPick(event)
				// a choice from a field that holds one, or an action, is done; ticking labels goes on
				const done =
					pick._tag === "Action" || pick.checked === undefined ? { rowMenu: contextMenuClosed } : {}
				if (pick._tag === "Action") {
					return rows.length === 0
						? $.evolve(done)
						: $.evolve(done).emit(
								RecordListEvents.RequestedAction({
									action: pick.action,
									items: rows.map((r) => r.id),
								}),
							)
				}
				const property = propertyOf(props, pick.key)
				if (property === undefined) {
					return $.evolve(done)
				}
				const shown = (row: Item, key: string) => shownValue(model, props, row, key)
				const values = new Map(
					choiceEdits(property, rows, shown, pick).map((e) => [e.item, e.value]),
				)
				return commitMany(
					pick.key,
					[...values.keys()],
					(row) => values.get(row.id) ?? null,
					false,
				).evolve(done)
			},
			MovedRow: ({ item, before }) => reorder(item, before),
			StartedDrag: ({ item }) => $.evolve({ dragging: item }),
			EndedDrag: () => $.evolve({ dragging: null }),
			DroppedRow: ({ item, on, below }) => {
				if (item === on) {
					return $.evolve({ dragging: null })
				}
				if (!crossGroups(props, layout)) {
					// no row to land before: the end
					if (on === "") {
						return reorder(item, null)
					}
					const ids = layout.order.map((i) => i.id).filter((id) => id !== item)
					const at = ids.indexOf(on)
					return reorder(item, below ? (ids[at + 1] ?? null) : on)
				}
				// across groups the headers count as places: landing above one is the end of the group before it
				const entries = layout.entries.filter((e) => e._tag === "Group" || e.item.id !== item)
				const found = on === "" ? entries.length : entries.findIndex((e) => entryKey(e) === on)
				const at = found < 0 ? entries.length : found + (below ? 1 : 0)
				const header = entries.slice(0, at).findLast((e) => e._tag === "Group")
				if (header === undefined || header._tag !== "Group") {
					return $.evolve({ dragging: null })
				}
				const next = entries[at]
				return reorder(item, next?._tag === "Row" ? next.item.id : null, header.group.value)
			},
			CompletedFocus: ({ found, item, key, retry }) =>
				// a jump far down renders its row a frame later: try again once it's painted
				found || retry >= 3
					? $.model
					: $.run(
							HtmlCommand.waitForPaint(() =>
								RecordListMessage.CompletedWaitForPaint({ item, key, retry: retry + 1 }),
							),
						),
			CompletedWaitForPaint: ({ item, key, retry }) => $.run(focusCell(item, key, retry)),
		})
	},
	view: (h, model) => {
		const props = h.props
		const layout = layoutOf(withLocale(h, props), model.collapsed, movesOf(model, props))
		const selectable = props.selectable !== false
		const editorTriggerId = h.id("editor")
		const hintPrefix = h.id("hint")
		const selected = new Set(visibleSelection(model, layout))
		const selecting = model.selecting === "everything"
		const refused = refusals(model.pending, props.outcomes).filter(
			(r) => !model.dismissed.includes(r.request),
		)
		const focusItem = effectiveFocus(layout, model)
		const shortcuts = usableShortcuts(props.shortcuts, props.fields)
		/** the same, with the keys this person has for them, to show */
		const shownShortcuts = shortcuts.map((each) => ({
			...each,
			key: keyFor(props.ownKeys, each.id, each.key),
		}))
		const handled = new Set([
			...HANDLED,
			...collectionKeys(shortcuts),
			...(props.actions ?? []).flatMap((a) =>
				a.key === undefined ? [] : [letterOf(a.key), letterOf(a.key).toUpperCase()],
			),
		])
		// with ⌘ or Ctrl, only a letter the list answers is its own: the rest are the browser's
		const modLetters = new Set([
			...MOD_LETTERS,
			...(props.actions ?? []).flatMap((a) =>
				a.key?.toLowerCase().startsWith("mod+") === true ? [letterOf(a.key)] : [],
			),
		])
		const listKeys = ({
			key,
			shift,
			alt,
			ctrl,
			meta,
			editable,
		}: {
			readonly key: string
			readonly shift: boolean
			readonly alt: boolean
			readonly ctrl: boolean
			readonly meta: boolean
			readonly editable: boolean
		}) => {
			// a letter held with nothing is the shortcut this person has it for; from here on it goes by
			// the key the list's own table gives that
			const named = ctrl || meta || alt ? key : originalKey(props.ownKeys, listKeyRows(props), key)
			return named !== null &&
				!editable &&
				handled.has(named) &&
				!someoneElses({ key, ctrl, meta }, modLetters)
				? RecordListMessage.PressedKey({ key: named, shift, alt, mod: ctrl || meta })
				: undefined
		}
		const editingProperty =
			model.editing === null ? undefined : propertyOf(props, model.editing.key)
		const editingItem = model.editing === null ? undefined : layout.byId.get(model.editing.item)
		const menuOpen =
			editingProperty !== undefined &&
			editingItem !== undefined &&
			editorOf(editingProperty) === "menu"
		/** the menu hangs from the title when the row doesn't show the field (a shortcut to a hidden field) */
		const menuOnTitle = menuOpen && !layout.cells.includes(editingProperty.key)
		const multi = editingProperty !== undefined && picksMany(editingProperty)
		const bulk = model.targets.length
		const menuItems = menuOpen
			? [
					...pickerItems(
						editingProperty,
						heldIn(model, props, layout, editingProperty, editingItem),
						bulk,
						t(h, "recordList.noLabel", { label: editingProperty.label.toLowerCase() }),
					),
					...newChoiceItem(editingProperty, model.query),
				]
			: []

		// the right-click menu: each row's area is named by the row's id after this prefix
		const rowMenuPrefix = `${h.id("row-menu")}-`
		const menuItemOf = (target: string | null) =>
			target?.startsWith(rowMenuPrefix) === true ? target.slice(rowMenuPrefix.length) : null
		const rowMenuItem = menuItemOf(model.rowMenu.target)
		const rowMenuEntries =
			props.menu === undefined
				? []
				: recordMenuEntries({
						fields: props.fields,
						shortcuts: shownShortcuts,
						menu: props.menu,
						targets:
							rowMenuItem === null
								? []
								: shortcutTargets(rowMenuItem, [...selected]).flatMap(
										(id) => layout.byId.get(id) ?? [],
									),
						shown: (row, key) => shownValue(model, props, row, key),
					})

		const selection = [...selected].flatMap((id) => layout.byId.get(id) ?? [])
		const actionBar =
			selectable && selected.size > 0
				? SelectionBar(h, {
						label: t(h, "recordList.labelSelectedRows", { label: props.label }),
						count: t(
							h,
							!selecting
								? "recordList.sizeSelected"
								: props.more === "failed"
									? "recordList.sizeSelectedFailed"
									: "recordList.sizeSelectedMore",
							{ size: formatNumber(selected.size, localeOf(h, props.locale)) },
						),
						clear: {
							label: t(h, "recordList.clearSelection"),
							onClear: RecordListMessage.ClickedClearSelection(),
						},
						// the bar's field buttons do what the field's key does on a selected row
						fields:
							selecting || props.barFields === false
								? []
								: shownShortcuts.flatMap((sc) => {
										const field = propertyOf(props, sc.field)
										return field === undefined
											? []
											: [
													{
														key: sc.field,
														label: field.label,
														shortcut: sc.key,
														onPress: RecordListMessage.ClickedSelectionField({ field: sc.field }),
													},
												]
									}),
						actions: (selecting ? [] : (props.actions ?? []))
							.filter((a) => a.keyOnly !== true)
							.map((a) => ({
								key: a.id,
								label: a.label,
								tone: a.tone,
								shortcut: a.key,
								hint: a.hint,
								onPress: RecordListMessage.ClickedAction({ action: a.id }),
							})),
						// a bar without its fields has its actions alone: the menu is on the rows
						...(selecting ||
						props.menu === undefined ||
						props.barFields === false ||
						selection[0] === undefined
							? {}
							: {
									more: {
										label: t(h, "recordList.moreActions"),
										entries: recordMenuEntries({
											fields: props.fields,
											shortcuts: shownShortcuts,
											menu: props.menu,
											targets: selection,
											shown: (row, key) => shownValue(model, props, row, key),
										}),
										onSelect: (event) =>
											RecordListMessage.PickedRowMenu({ item: selection[0]?.id ?? "", event }),
									},
								}),
						notice: props.notice,
					})
				: props.notice !== null && props.notice !== undefined
					? h.div
							.attrs(sx(styles.bar))
							.children(
								h.span.attrs({ role: "status", ...sx(styles.notice) }).children(props.notice),
							)
					: null

		const live = h.div
			.attrs({ "aria-live": "polite", ...sx(visuallyHidden) })
			.children(refused.at(-1)?.message ?? "")

		if (props.loading === true) {
			return h.div
				.attrs({
					role: "status",
					"aria-busy": "true",
					"aria-label": props.label,
					...sx(styles.root),
				})
				.children(...[0, 1, 2, 3, 4].map((i) => h.div.key(String(i)).attrs(sx(styles.skeleton))))
		}

		// what the filter hides, and the way back: "41 issues hidden by filters · Clear filters"
		const filteredFooter =
			layout.hidden > 0 &&
			h.div
				.key("hidden")
				.attrs(sx(styles.hiddenFooter))
				.children(
					h.span.children(
						t(h, "recordList.hiddenByFilters", {
							count:
								props.noun === undefined
									? countLabel(h, layout.hidden, "record", props.locale)
									: formatCount(
											layout.hidden,
											props.noun.one,
											props.noun.other,
											localeOf(h, props.locale),
										),
						}),
					),
					h.button
						.attrs({ type: "button", ...sx(...buttonStyle({ size: "sm", emphasis: "ghost" })) })
						.on("click", RecordListMessage.ClickedClearFilters())
						.children(t(h, "recordList.clearFilters")),
				)

		if (layout.order.length === 0) {
			const title =
				layout.hidden > 0 ? t(h, "recordList.noneMatch") : (props.empty?.title ?? "Nothing here")
			// the one thing to do sits under the words, not apart from them
			const create =
				props.empty?.create === undefined
					? undefined
					: h.button
							.attrs({ type: "button", ...sx(...buttonStyle({ tone: "primary", size: "sm" })) })
							.on("click", RecordListMessage.ClickedCreate({}))
							.children(props.empty.create)
			// the key that does the same, beside it: the button is for now, the key for every time after
			const createKey =
				create === undefined || props.empty?.createKey === undefined
					? undefined
					: h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.createKey) })
							.children(
								t(h, "recordList.orPress"),
								Kbd(h, props.empty.createKey.toUpperCase(), { size: "sm" }),
							)
			// a filter that leaves nothing says so, with the way back in place of the usual hint and button
			if (layout.hidden > 0) {
				return h.div
					.attrs(sx(styles.root))
					.children(
						actionBar,
						h.div
							.attrs(sx(styles.filteredOut))
							.children(EmptyState(h, { title, density: "compact" }), filteredFooter),
					)
			}
			return h.div.attrs(sx(styles.root)).children(
				actionBar,
				// the caller's own empty state, when it passes `slots.empty`, replaces this one
				h.div.attrs(sx(slot.box)).children(h.slots.empty),
				h.div.attrs(sx(slot.fallback)).children(
					EmptyState(h, {
						title,
						density: "compact",
						...(props.empty?.hint === undefined ? {} : { hint: props.empty.hint }),
						...(props.empty?.art === undefined ? {} : { art: props.empty.art }),
						...(create === undefined
							? {}
							: { actions: createKey === undefined ? create : [create, createKey] }),
					}),
				),
			)
		}

		const peeked = model.peek === null ? undefined : layout.byId.get(model.peek)
		const peekIndex = peeked === undefined ? -1 : layout.rows.indexOf(peeked.id)

		const root = h.div
			.attrs({ "data-uicontext-collection": "", ...sx(styles.root) })
			.onMount(RestoreCollectionFocus())
		return root.children(
			actionBar,
			live,
			Peek(h, {
				record: peeked,
				// every field, hidden ones too: the row is dense, the peek is the whole record
				fields: visibleFields(props.fields, { order: viewOf(props.view, "list").order ?? [] }),
				shown: (record, key) => shownValue(model, props, record, key),
				...(peekIndex < 0 ? {} : { position: { index: peekIndex, count: layout.rows.length } }),
				locale: localeOf(h, props.locale),
				onClose: RecordListMessage.ClosedPeek(),
				onOpen: RecordListMessage.OpenedPeekRecord(),
				onStep: (by) => RecordListMessage.SteppedPeek({ by }),
				variant: props.peek ?? "card",
			}),
			Menu(h, {
				props: {
					open: menuOpen,
					triggerId: menuOpen ? editorTriggerId : null,
					items: menuItems,
					query: model.query,
					autoHighlight: "always",
					side: "bottom",
					align: "start",
					sideOffset: 4,
				},
				onEmit: only({
					RequestedClose: () => RecordListMessage.RequestedCloseEditor(),
					RequestedQuery: ({ query }) => RecordListMessage.RequestedEditorQuery({ query }),
					Picked: ({ value, checked }) => RecordListMessage.PickedEditorOption({ value, checked }),
				}),
				view: (menu) => {
					// the id column is as wide as the longest id, so what follows it lines up row to row
					const keyWidth = prefixStyles.width(
						recordKeyWidth(props.records.flatMap((r) => r.prefix ?? [])),
					)
					const cellView = (
						item: Item,
						column: RecordListColumn,
						property: Property,
						trailing: boolean,
					) => {
						const key = property.key
						const compact = iconOnly(column)
						const shown = shownEdit(model.pending, props.outcomes, item, key)
						const value = shown._tag === "Pending" ? shown.value : (item.values[key] ?? null)
						const locked = lockedReason(props, item, key)
						const isFocus = focusItem?.item === item.id && focusItem.key === key
						const editing = model.editing?.item === item.id && model.editing.key === key
						const state = item.cells?.[key]
						const icon = isEmpty(value) ? undefined : iconOf(column.glyph)
						const drawn = ValueView(h, {
							property,
							value,
							iconOnly: compact,
							locale: localeOf(h, props.locale),
							wholeChips: true,
							quiet: column.quiet === true,
						})
						const display = h.span
							.attrs(sx(styles.display, state?.tone === "danger" && styles.danger))
							.children(
								icon === undefined
									? drawn
									: MarkedValue(
											h,
											{ icon, tone: state?.tone === "danger" ? "danger" : "quiet" },
											drawn,
										),
								CellMarks(h, state),
							)
						const name = `${property.label}: ${formatValue(property, value, localeOf(h, props.locale)) || "empty"}`
						const editor = editorOf(property)
						// why a change was refused, or the cell's note on its value ("0 of 1 sub-issues done")
						// then why it can't change, both when it has both
						const note =
							shown._tag === "Refused"
								? shown.message
								: state?.note !== undefined && locked !== undefined
									? `${state.note} · ${locked}`
									: (state?.note ?? locked)
						const hint =
							note === undefined || editing ? undefined : cellHintId(hintPrefix, item.id, key)
						const content =
							editing && menuOpen
								? menu
										.trigger({ element: h.button.attr("id", editorTriggerId) })
										.attrs({ "aria-label": name, ...sx(styles.trigger) })
										.children(display)
								: editing && editor === "input"
									? h.form
											.attrs(sx(styles.form))
											.on("submit", RecordListMessage.SubmittedDraft())
											.children(
												h.input
													.ref(Editor)
													.attrs({
														type: property.kind === "number" ? "number" : inputType(property),
														"aria-label": property.label,
														...sx(styles.input),
													})
													.value(model.draft)
													.on("input", ({ value }) =>
														RecordListMessage.UpdatedDraft({ text: value }),
													)
													.on(
														"keydown",
														({ key }) =>
															key === "Escape"
																? RecordListMessage.PressedEditorEscape()
																: undefined,
														{ preventDefault: true },
													)
													.on("blur", RecordListMessage.BlurredEditor()),
											)
									: editor === "toggle"
										? h.input
												.attrs({
													type: "checkbox",
													tabindex: "-1",
													"aria-label": property.label,
													disabled: locked === undefined ? undefined : "",
													...sx(styles.check),
												})
												.checked(value === true)
												.on("click", RecordListMessage.ClickedCell({ item: item.id, key }))
										: display
						const cell = h.div
							.key(trailing ? "cell" : key)
							.ref(cellRef(item.id, key))
							.attrs({
								role: "gridcell",
								tabindex: isFocus ? "0" : "-1",
								// a chip or a compact cell shows less than it means ("+1"): it says the whole value
								"aria-label": (compact || trailing) && editing ? name : undefined,
								"aria-readonly": locked === undefined ? undefined : "true",
								"aria-busy": shown._tag === "Pending" ? "true" : undefined,
								"aria-haspopup": locked === undefined && editor === "menu" ? "listbox" : undefined,
								"aria-describedby": hint,
								...sx(
									...cellHintHost,
									styles.cell,
									trailing && styles.chip,
									// a value that is already a chip (labels, a project) keeps its own outline, not a second one around it
									trailing &&
										column.own === true &&
										column.quiet !== true &&
										!isEmpty(value) &&
										!drawsChips(property, value) &&
										styles.chipOwn,
									trailing && drawsChips(property, value) && !editing && styles.chipBare,
									trailing && editing && styles.chipOpen,
									trailing && locked !== undefined && styles.chipLocked,
									!trailing && locked === undefined && styles.cellEditable,
									compact && styles.cellCompact,
									!trailing && column.wide && styles.wideOnly,
									shown._tag === "Pending" && styles.cellPending,
									shown._tag === "Refused" && styles.cellRefused,
								),
							})
							.on("focusin", RecordListMessage.FocusedCell({ item: item.id, key }))
							.on("click", RecordListMessage.ClickedCell({ item: item.id, key }))
							.children(
								...((compact || trailing) && !editing ? Spoken(h, name, content) : [content]),
								hint !== undefined && note !== undefined && CellHint(h, hint, note),
							)
						return trailing
							? h.div
									.key(key)
									.attrs({
										"data-column": key,
										...sx(
											styles.slot,
											editing && editor === "input"
												? null
												: column.own === true
													? [
															styles.own,
															property.kind === "multiSelect" && styles.ownFolds,
															styles.ownRoom(
																ownSlotWidth(
																	property.kind === "multiSelect",
																	widestChip(props.records, property, localeOf(h, props.locale)),
																),
															),
														]
													: (numericWidth(
															column,
															property,
															props.records,
															localeOf(h, props.locale),
														) ??
														contentWidth(
															column,
															property,
															props.records,
															localeOf(h, props.locale),
															props.heads !== undefined,
														) ??
														chipWidth(property.kind, compact)),
											props.heads !== undefined &&
												!compact &&
												styles.named(nameWidth(property.label)),
											column.quiet === true && styles.quietSlot,
											column.wide && styles.wideOnly,
											// a blank cell on a phone would leave its second line empty
											!editing &&
												(emptyLook(property) === "blank" || column.quiet === true) &&
												(value === null ||
													value === "" ||
													(Array.isArray(value) && value.length === 0)) &&
												styles.wideOnly,
											// on a phone, another column says it instead: the due day, for the filed day
											!editing &&
												column.narrowYieldsTo !== undefined &&
												!isEmpty(item.values[column.narrowYieldsTo] ?? null) &&
												styles.wideOnly,
											// on a phone every trailing cell is on the second line: the title has the first
											styles.lineTwo,
											compact ? styles.linePeople : column.trail === true && styles.lineTrail,
										),
									})
									.children(cell)
							: cell
					}

					const across = crossGroups(props, layout)
					const rowView = (
						entry: Extract<Entry, { _tag: "Row" }>,
						element: ReturnType<typeof rowElement>,
						area: ContextMenuArea | undefined,
					) => {
						const { item } = entry
						const isSelected = selected.has(item.id)
						const rowRefusals = refused.filter((r) => r.item === item.id)
						const titleFocus = focusItem?.item === item.id && focusItem.key === TITLE
						const starts = layout.columns.filter((c) => c.column.at === "start")
						const ends = layout.columns.filter((c) => c.column.at !== "start")
						// a second line on a phone only for what reads there: pills (labels, a project, a count).
						// The dates and the people end whichever line is the last
						const pills = ends.some(
							(c) =>
								!iconOnly(c.column) &&
								c.column.trail !== true &&
								c.column.wide !== true &&
								!isEmpty(item.values[c.property.key] ?? null),
						)
						// a note that is the point of the row leads the second line, before the pills
						const phoneNote = props.noteOnPhone === true && item.note !== undefined
						const lineTwo = pills || phoneNote
						const name = recordName(item)
						const title = h.div
							.key(TITLE)
							.ref(cellRef(item.id, TITLE))
							.attrs({
								role: "gridcell",
								tabindex: titleFocus ? "0" : "-1",
								"data-title-cell": "",
								...sx(
									styles.cell,
									styles.title,
									props.heads !== undefined && styles.titleUnderHeads,
									lineTwo ? styles.titleTwoLines : styles.titleOneLine,
								),
							})
							.on("focusin", RecordListMessage.FocusedCell({ item: item.id, key: TITLE }))
							// Shift+click on a row extends the selection to it, as it does on its checkbox
							.on("click", (click) =>
								extendsSelection(click, selectable)
									? RecordListMessage.ClickedSelect({ item: item.id, shift: true })
									: RecordListMessage.ClickedCell({ item: item.id, key: TITLE }),
							)
							.children(
								(item.depth ?? 0) > 0 &&
									h.span.attrs({
										"aria-hidden": "true",
										...sx(styles.indent, depthStyles[Math.min(5, item.depth ?? 0)]),
									}),
								entry.children !== undefined &&
									(entry.children === 0
										? h.span.attrs({ "aria-hidden": "true", ...sx(styles.foldSpace) })
										: h.button
												.key("fold")
												.attrs({
													type: "button",
													tabindex: "-1",
													"aria-label": t(
														h,
														entry.folded === true
															? "recordList.showSubItems"
															: "recordList.hideSubItems",
														{ count: String(entry.children) },
													),
													...sx(styles.fold, entry.folded === true && styles.chevronClosed),
												})
												.on("click", RecordListMessage.ToggledGroup({ group: foldKey(item.id) }))
												.children(FoldGlyph(h))),
								props.reorderable === true &&
									h.span.attrs({ "aria-hidden": "true", ...sx(styles.handle) }).children("⋮⋮"),
								selectable &&
									h.label
										.attrs(
											sx(
												...(props.prefixAt === undefined
													? [styles.hit]
													: [styles.gutterHit, isSelected && styles.gutterShown]),
											),
										)
										.children(
											h.input
												.attrs({
													type: "checkbox",
													tabindex: "-1",
													"aria-label": t(h, "recordList.selectTitle", { title: item.title }),
													...sx(props.prefixAt === undefined ? styles.check : styles.gutterCheck),
												})
												.checked(isSelected)
												.on("click", ({ shift }) =>
													RecordListMessage.ClickedSelect({ item: item.id, shift }),
												),
										),
								h.span.attrs(sx(styles.titleStack)).children(
									props.prefixAt === undefined &&
										item.prefix !== undefined &&
										RecordKey(h, item.prefix, styles.prefix),
									item.href === undefined
										? h.span.attrs({ dir: "auto", ...sx(styles.titleText) }).children(item.title)
										: h.a
												.attrs({
													href: item.href,
													tabindex: "-1",
													dir: "auto",
													...sx(styles.titleText),
												})
												.on("click", (click) =>
													extendsSelection(click, selectable)
														? RecordListMessage.ClickedSelect({ item: item.id, shift: true })
														: RecordListMessage.FollowedTitle({ item: item.id }),
												)
												.children(item.title),
								),
								item.busy !== undefined && BusyMark(h, item.busy),
								item.note !== undefined && h.span.attrs(sx(styles.note)).children(item.note),
								...rowRefusals.map((r) =>
									h.span
										.key(r.request)
										.attrs(sx(styles.refusal))
										.children(
											h.span
												.attrs(sx(styles.refusalText))
												.children(`${propertyOf(props, r.key)?.label ?? r.key}: ${r.message}`),
											h.button
												.attrs({
													type: "button",
													tabindex: "-1",
													"aria-label": t(h, "recordList.dismiss"),
													...sx(styles.dismiss),
												})
												.on(
													"click",
													RecordListMessage.ClickedDismissRefusal({ request: r.request }),
												)
												.children("×"),
										),
								),
								menuOnTitle &&
									model.editing?.item === item.id &&
									menu.trigger({ element: h.button.attr("id", editorTriggerId) }).attrs({
										"aria-label": editingProperty.label,
										tabindex: "-1",
										...sx(styles.anchor),
									}),
								props.noPeekButton !== true &&
									h.button
										.key("peek")
										.attrs({
											type: "button",
											tabindex: "-1",
											"aria-label": t(h, "recordList.peekAtName", { name }),
											title: t(h, "recordList.peekSpace"),
											...sx(
												...buttonStyle({
													size: "sm",
													emphasis: "ghost",
													iconOnly: true,
													style: styles.peekButton,
												}),
											),
										})
										.on("click", RecordListMessage.ClickedPeek({ item: item.id }))
										.children(PeekGlyph(h)),
							)
						const rowStyle: ReadonlyArray<Style> = [
							stylex.defaultMarker(),
							styles.row,
							styles.rowKeyed,
							!lineTwo && styles.rowOneLine,
							lineTwo && styles.rowTwoLines,
							motionStyles.hoverFade,
							isSelected && styles.rowSelected,
							item.attention === true && !isSelected && styles.rowAttention,
							model.peek === item.id && styles.rowPeeked,
							props.fresh?.includes(item.id) === true && !isSelected && styles.rowFresh,
							props.reorderable === true && styles.rowMovable,
							// the row a right-click menu is open on stays marked, with the selection it applies to
							model.rowMenu.open && !isSelected && rowMenuItem === item.id && styles.rowMenuOpen,
						]
						const attrs = element.attrs({
							role: "row",
							"aria-selected": selectable ? `${isSelected}` : undefined,
							"aria-level":
								layout.grouped === undefined && entry.children === undefined
									? undefined
									: String(
											(layout.grouped === undefined ? 1 : layout.subGrouped === undefined ? 2 : 3) +
												(item.depth ?? 0),
										),
							"aria-expanded": (entry.children ?? 0) > 0 ? `${entry.folded !== true}` : undefined,
							"aria-disabled": item.locked === undefined ? undefined : "true",
							...(area === undefined ? sx(rowStyle) : {}),
							...(props.reorderable === true
								? dragSortAttrs.item(
										item.id,
										item.locked !== undefined,
										across ? undefined : (entry.group ?? undefined),
									)
								: {}),
						})
						// a row opens the menu without becoming a Tab stop: its cells are
						// a row that opens the menu takes the list's keys too, or the menu's would swallow them
						const menuRow =
							area === undefined
								? attrs
								: area(attrs.attr("tabindex", "-1"), `${rowMenuPrefix}${item.id}`, rowStyle).on(
										"keydown",
										listKeys,
										{ preventDefault: true },
									)
						// the row the mouse comes onto: the keys act on it (`pointed`), and an open peek card shows it
						const row = menuRow.on("pointerenter", ({ pointerType }) =>
							pointerType === "mouse" ? RecordListMessage.HoveredRow({ item: item.id }) : undefined,
						)
						const at = props.prefixAt ?? starts.length
						return row.children(
							...starts.slice(0, at).map((c) => cellView(item, c.column, c.property, false)),
							props.prefixAt !== undefined &&
								RecordKey(
									h,
									item.prefix ?? "",
									[styles.prefix, styles.prefixColumn, keyWidth],
									"prefix",
								),
							...starts.slice(at).map((c) => cellView(item, c.column, c.property, false)),
							h.div
								.key("body")
								.attrs({
									"data-row-body": "",
									...sx(styles.rowBody, !lineTwo && styles.rowBodyOneLine),
								})
								.children(
									title,
									// on a phone the quiet cells start their own line, however much room the first has left
									lineTwo &&
										h.span
											.key("line-two")
											.attrs({ "aria-hidden": "true", ...sx(styles.lineBreak) }),
									phoneNote &&
										h.span.key("phone-note").attrs(sx(styles.notePhone)).children(item.note),
									...ends.map((c) => cellView(item, c.column, c.property, true)),
									lineTwo &&
										h.span
											.key("line-end")
											.attrs({ "aria-hidden": "true", ...sx(styles.lineSpacer) }),
								),
						)
					}

					const groupView = (
						entry: Extract<Entry, { _tag: "Group" }>,
						element: ReturnType<typeof rowElement>,
					) => {
						const id = groupKey(entry.group.value)
						const isFocus = focusItem?.item === id
						return (
							element
								// across groups a header is a place to drop above: the end of the group before it
								.attrs({
									role: "row",
									"aria-level": `${entry.depth}`,
									"aria-expanded": `${!entry.collapsed}`,
									...(across ? dragSortAttrs.item(id, true) : {}),
								})
								.children(
									h.div
										.ref(cellRef(id, TITLE))
										.attrs({
											role: "gridcell",
											tabindex: isFocus ? "0" : "-1",
											...sx(
												stylex.defaultMarker(),
												styles.group,
												entry.depth === 2 && styles.subGroup,
											),
										})
										.on("focusin", RecordListMessage.FocusedCell({ item: id, key: TITLE }))
										.on("click", RecordListMessage.ToggledGroup({ group: entry.group.value }))
										.children(
											h.span
												.attrs({
													"aria-hidden": "true",
													...sx(styles.chevron, entry.collapsed && styles.chevronClosed),
												})
												.children(
													h.svg
														.attrs({
															width: "10",
															height: "10",
															viewBox: "0 0 10 10",
															fill: "currentColor",
														})
														.children(h.path.attr("d", "M1.5 3h7L5 7.5z")),
												),
											entry.group.glyph !== undefined && GlyphView(h, entry.group.glyph),
											h.span.attrs(sx(styles.groupLabel)).children(entry.group.label),
											entry.whole !== undefined
												? h.span
														.attrs(sx(styles.count))
														.children(formatNumber(entry.whole, localeOf(h, props.locale)))
												: entry.total === undefined
													? h.span
															.attrs(sx(styles.count))
															.children(
																formatNumber(entry.group.items.length, localeOf(h, props.locale)),
															)
													: h.span
															.attrs({
																"aria-label": t(h, "recordList.shownOfTotal", {
																	shown: formatNumber(
																		entry.group.items.length,
																		localeOf(h, props.locale),
																	),
																	total: formatNumber(entry.total, localeOf(h, props.locale)),
																}),
																...sx(styles.count),
															})
															.children(
																`${formatNumber(entry.group.items.length, localeOf(h, props.locale))} / ${formatNumber(entry.total, localeOf(h, props.locale))}`,
															),
											sumShown(props, entry.group.items) !== null &&
												h.span
													.attrs(sx(styles.count))
													.children(sumShown(props, entry.group.items) ?? ""),
											props.create !== undefined &&
												h.button
													.attrs({
														type: "button",
														tabindex: "-1",
														"aria-label": t(h, "recordList.createInLabel", {
															create: props.create,
															label: entry.group.label,
														}),
														title: t(h, "recordList.createInLabel", {
															create: props.create,
															label: entry.group.label,
														}),
														...sx(
															...buttonStyle({
																size: "sm",
																emphasis: "ghost",
																iconOnly: true,
																style: styles.groupAdd,
															}),
														),
													})
													.on(
														"click",
														RecordListMessage.ClickedCreate({ group: entry.group.value }),
													)
													.children("+"),
										),
								)
						)
					}

					// a table's row of column names: each over its column, in the row's own layout. Cells say
					// their field's name themselves, so this is for the eye alone
					const headRow =
						props.heads === undefined
							? null
							: h.div
									.key("heads")
									.attrs({ "aria-hidden": "true", ...sx(styles.row, styles.heads) })
									.children(
										...layout.columns
											.filter((c) => c.column.at === "start")
											.map((c) =>
												h.span.key(c.column.key).attrs(sx(styles.cell, styles.cellCompact)),
											),
										props.prefixAt !== undefined &&
											RecordKey(h, "", [styles.prefix, styles.prefixColumn, keyWidth], "prefix"),
										h.div
											.key(TITLE)
											.attrs(sx(styles.cell, styles.title, styles.titleUnderHeads, styles.head))
											.children(props.heads),
										...layout.columns
											.filter((c) => c.column.at !== "start")
											.map((c) =>
												h.div
													.key(c.column.key)
													.attrs(
														sx(
															styles.slot,
															c.column.own === true
																? styles.own
																: (numericWidth(
																		c.column,
																		c.property,
																		props.records,
																		localeOf(h, props.locale),
																	) ??
																		contentWidth(
																			c.column,
																			c.property,
																			props.records,
																			localeOf(h, props.locale),
																			true,
																		) ??
																		chipWidth(c.property.kind, iconOnly(c.column))),
															!iconOnly(c.column) && styles.named(nameWidth(c.property.label)),
															c.column.wide && styles.wideOnly,
															!iconOnly(c.column) && styles.headOverChip,
															iconOnly(c.column) &&
																c.column.headed === true &&
																styles.headOverGlyph,
															// SEEN: each name sat to the right of its values. A slot's width is counted in `ch`, which is
															// the font's own: in the names' smaller type the same count was narrower than in the rows.
															// The slot keeps the rows' type; only its words are small
														),
													)
													.children(
														iconOnly(c.column) && c.column.headed !== true
															? null
															: h.span.attrs(sx(styles.head)).children(c.property.label),
													),
											),
									)
					const rowElement = (key: string) => h.div.key(key)
					const sized = {
						keys: layout.keys,
						itemSize: props.rowHeight ?? 40,
						initialCount: 40,
						overscan: 6,
					}
					const virtualProps = model.scroll === null ? sized : { ...sized, scrollTo: model.scroll }
					const body = h.div.attrs(sx(styles.body))
					const rows = (area: ContextMenuArea | undefined) =>
						VirtualList(h, {
							props: virtualProps,
							// the app holds more records: ask for them before the reader reaches the last row
							onEmit: only({
								Scrolled: ({ first, last, firstOffset, atEnd }) =>
									RecordListMessage.Scrolled({ first, last, into: firstOffset, atEnd }),
							}),
							view: (virtualList) =>
								virtualList
									.viewport(h.div)
									// the grid inside is the one Tab stop and scrolls by keys: the viewport needn't be another
									.attrs({ tabindex: "-1", ...sx(styles.viewport) })
									// after the window heard the element's focus: it is in the list
									.on("focusin", () => RecordListMessage.MovedFocus({ to: "list" }))
									.children(
										virtualList
											.table(h.div)
											.attrs({
												role: "treegrid",
												"aria-label": props.label,
												"aria-multiselectable": selectable ? "true" : undefined,
												...(props.reorderable === true ? dragSortAttrs.zone("rows") : {}),
												...sx(styles.grid),
											})
											.on("keydown", listKeys, { preventDefault: true })
											// the mouse off the list: no row is under it
											.on("pointerleave", () => RecordListMessage.HoveredRow({ item: null }))
											.children(
												virtualList
													.list(h.div)
													.attrs({
														role: "rowgroup",
														...dragSortAttrs.list,
														...sx(styles.rows, listRows),
													})
													.children(
														...virtualList.items.flatMap((index) => {
															const entry = layout.entries[index]
															const rowKey = layout.keys[index]
															if (entry === undefined || rowKey === undefined) {
																return []
															}
															const element = virtualList.item({
																element: rowElement(rowKey).attr("role", "row"),
																index,
															})
															return entry._tag === "Group"
																? groupView(entry, element)
																: rowView(entry, element, area)
														}),
													),
											),
										menu
											.positioner(h.div)
											.attrs(sx(styles.positioner))
											.children(
												menu
													.popup(h.div)
													.attrs(sx(motionStyles.popup, choicePickerStyle.popup))
													.children(
														...ChoicePicker(h, menu, {
															field: EditorSearch,
															label: editingProperty?.label ?? t(h, "recordList.filter"),
															placeholder:
																editingProperty === undefined
																	? ""
																	: bulk > 1
																		? t(h, "recordList.labelForFormatcount", {
																				label: editingProperty.label,
																				formatCount:
																					props.noun === undefined
																						? countLabel(h, bulk, "record")
																						: `${bulk} ${props.noun.other}`,
																			})
																		: t(h, "recordList.changeLabel", {
																				label: editingProperty.label.toLowerCase(),
																			}),
															shortcut: shownShortcuts.find(
																(sc) => sc.field === editingProperty?.key,
															)?.key,
															items: menuItems,
															none: NONE,
															multi,
															empty: t(h, "recordList.noMatches"),
														}),
													),
											),
									),
						})
					const list = props.reorderable === true ? body.onMount(RowDrag({})) : body
					// with the app's `menu`, a right click (a long press by touch) on a row opens it; without, the browser's own
					return props.menu === undefined
						? list.children(headRow, rows(undefined))
						: ContextMenu(h, {
								key: "row-menu",
								state: model.rowMenu,
								onStateChange: (menu) =>
									RecordListMessage.ChangedRowMenu({ menu, item: menuItemOf(menu.target) }),
								entries: rowMenuEntries,
								onSelect: (event) =>
									rowMenuItem === null
										? undefined
										: RecordListMessage.PickedRowMenu({ item: rowMenuItem, event }),
								view: (area) => list.children(headRow, rows(area)),
							})
				},
			}),
			filteredFooter,
		)
	},
})

/** The list's own keys; the shared keymap's (j, k, x, Space, shortcuts) are added per render. */
/** The letters this list answers with Ctrl or ⌘ held: Mod+A selects all. Every other is not its. */
const MOD_LETTERS: ReadonlySet<string> = new Set(["a"])

/** the list keys a page's main list hears from outside it: those that bring the reader in */
/** The letters the list answers, each with its id: its own, then the fields'. */
const listKeyRows = (props: Pick<RecordListProps, "shortcuts" | "fields">) => [
	...LIST_KEYS,
	...usableShortcuts(props.shortcuts, props.fields),
]

const PAGE_KEYS = ["j", "k", "ArrowDown", "ArrowUp", "x"] as const

/**
 * The row under the mouse, when it may take the page's keys: none while focus is on something
 * outside the list (a button, a link), whose own keys those are. The one rule for both the keys
 * bound and the press handled.
 */
/** What a group heading says of the numbers its rows hold in `props.sums`: "13 pts"; none when they add up to none. */
const sumShown = (props: RecordListProps, items: ReadonlyArray<Item>): string | null => {
	if (props.sums === undefined) {
		return null
	}
	const { key, one, other } = props.sums
	const total = items.reduce((sum, item) => {
		const value = Number(item.values[key])
		return sum + (Number.isFinite(value) ? value : 0)
	}, 0)
	return total === 0 ? null : `${total} ${total === 1 ? one : other}`
}

const pointedFree = (model: {
	readonly pointed: string | null
	readonly focusOn: FocusOn
}): string | null => (model.focusOn === "elsewhere" ? null : model.pointed)

const HANDLED = new Set([
	"ArrowDown",
	"ArrowUp",
	"ArrowLeft",
	"ArrowRight",
	"PageDown",
	"PageUp",
	"Home",
	"End",
	"Enter",
	"F2",
	"X",
	"a",
	"A",
	"Escape",
])
