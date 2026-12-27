import { OwnKeysProp } from "./OwnKeys.ts"
import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Outcome } from "./domain/Outcome.ts"
import { RecordMenu } from "./RecordMenu.core.ts"
import {
	FieldShortcut,
	Item,
	NewChoice,
	Property,
	RecordViewEvents,
	ViewInput,
	viewOf,
	visibleFields,
} from "./domain/Record.ts"
import type { Value } from "./domain/Record.ts"
import {
	filterItems,
	groupItems,
	groupValue,
	isEmptyFilter,
	ItemAction,
	sameValue,
	sortItems,
	TITLE,
} from "./domain/RecordQuery.ts"
import type { Group } from "./domain/RecordQuery.ts"
import { nestRecords, parentOf } from "./domain/RecordTree.ts"
import { Completion, completedByRecency, withinCompleted } from "./domain/Completion.ts"
import { EmptyArtName } from "./EmptyArt.core.ts"

// What a record list is, on any host: its props, the events it asks the app for, and how records
// become rows: filtered, sorted, grouped and sub-grouped by the view. The browser's view is
// RecordList.ts, the phone's native/RecordList.ts. With the view's `subItems`, rows nest under their
// parent records, and a folded parent's key (`foldKey`) sits in `collapsed` beside folded groups.

/** Where a row shows a field: before the title (a status ring) or after it, and how densely. */
export const RecordListColumn = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	at: Schema.optional(Schema.Literals(["start", "end"])),
	/** only the value's glyph, as in a dense row */
	iconOnly: Schema.optional(Schema.Boolean),
	/** an icon-only column's name still shows in the row of names: "Lead" over a column of faces */
	headed: Schema.optional(Schema.Boolean),
	/** @deprecated Use `iconOnly`. */
	compact: Schema.optional(Schema.Boolean),
	/** left out of rows on a phone-sized screen, by CSS, so a server-rendered list already has its phone height */
	wide: Schema.optional(Schema.Boolean),
	/** the slot's width in pixels; a number, rollup or formula field fits its widest value by default */
	width: Schema.optional(Schema.Finite),
	/** a calm cell: labels a dot and a muted name (two, then "+N"), a project's plain name, nothing for an empty value */
	quiet: Schema.optional(Schema.Boolean),
	/** a bordered chip as wide as this row's own value, set against the cells after it, so the title takes the rest of the row; the column no longer lines up from row to row */
	own: Schema.optional(Schema.Boolean),
	/**
	 * on a phone, at the end of the row's second line, just before its people (the compact cells):
	 * a date, which reads with whom the row is for. Elsewhere it stays in its place
	 */
	trail: Schema.optional(Schema.Boolean),
	/** on a phone, left out of a row with a value in this other column: the filed day, where a due day shows */
	narrowYieldsTo: Schema.optional(Schema.String),
	/** a small mark from the kit's icons (icons/paths.ts) before the value: "calendar" tells a due day from another date */
	glyph: Schema.optional(Schema.String),
})
export type RecordListColumn = typeof RecordListColumn.Type

export const RecordListProps = /* @__PURE__ */ Schema.Struct({
	/** the list's accessible name: "Issues" */
	label: Schema.String,
	/** this list's id for agents, unique on the page; `list:<label>` by default */
	agentId: Schema.optional(Schema.String),
	/** the records to show, in the order the app gives them */
	records: Schema.Array(Item),
	/** the fields the records share: their kinds, choices and formats */
	fields: Schema.Array(Property),
	/** how the records show: its filter, sort, groupBy, hidden and order */
	view: Schema.optional(ViewInput),
	/** where each shown field sits in a row; every shown field, after the title, by default */
	columns: Schema.optional(Schema.Array(RecordListColumn)),
	/** single keys that open a field's picker on the focused or selected rows: `{ key: "s", field: "status" }` */
	shortcuts: Schema.optional(Schema.Array(FieldShortcut)),
	/** the keys the person changed, by the shortcuts' ids (OwnKeys.ts) */
	ownKeys: OwnKeysProp,
	/** shows a checkbox per row and the action bar; true by default */
	selectable: Schema.optional(Schema.Boolean),
	/** what the action bar offers for the selected rows */
	actions: Schema.optional(Schema.Array(ItemAction)),
	/** rows can be moved with Alt+Arrow keys or dragged, for a manually ordered list */
	reorderable: Schema.optional(Schema.Boolean),
	/** draws a quiet row of column names above the rows, as a table has; this names the title's column ("Name") */
	heads: Schema.optional(Schema.String),
	/** names a group header's + button ("New issue"), which emits `RequestedCreate` with the group; absent hides it */
	create: Schema.optional(Schema.String),
	/** a group's heading adds up a field of its rows that holds numbers ("13 pts"); nothing while the sum is none */
	sums: Schema.optional(
		Schema.Struct({ key: Schema.String, one: Schema.String, other: Schema.String }),
	),
	/** what the rows are, for "Priority for 3 issues…"; records when not given */
	noun: Schema.optional(Schema.Struct({ one: Schema.String, other: Schema.String })),
	/** what makes a record finished, so the view's `completed` window and `completedByRecency` apply */
	completion: Schema.optional(Completion),
	/** today in the reader's time zone, an ISO day, for the finished window; the device's by default */
	today: Schema.optional(Schema.String),
	/**
	 * the app holds only the first of the records and has more to give: the list emits `RequestedMore`
	 * when the reader nears its end. A failed read leaves Select all incomplete until the app retries.
	 */
	more: Schema.optional(Schema.Union([Schema.Boolean, Schema.Literal("failed")])),
	/** how many records each top group has in all, by its value, while the list holds only some: the header says this number */
	totals: Schema.optional(Schema.Record(Schema.String, Schema.Finite)),
	/** show placeholder rows while the records load */
	loading: Schema.optional(Schema.Boolean),
	/** the empty state; `create` adds a button that emits `RequestedCreate` */
	empty: Schema.optional(
		Schema.Struct({
			title: Schema.String,
			hint: Schema.optional(Schema.String),
			create: Schema.optional(Schema.String),
			/** the key that does the same from anywhere, shown as a keycap beside the button */
			createKey: Schema.optional(Schema.String),
			/** one of the kit's drawings over the words: "statuses" for issues, "views" for a saved view */
			art: Schema.optional(EmptyArtName),
		}),
	),
	/** the app's answers to edit requests */
	outcomes: Schema.optional(Schema.Array(Outcome)),
	/** a sentence about the last bulk action: "2 issues couldn't be archived: they're locked" */
	notice: Schema.optional(Schema.NullOr(Schema.String)),
	/** a row's height in pixels until measured; 40 by default */
	rowHeight: Schema.optional(Schema.Finite),
	/** for Intl formatting and sorting; the browser's language by default */
	locale: Schema.optional(Schema.String),
	/**
	 * what the app asked for when it filters or sorts the records itself, as text: another starts the
	 * list at its top, as another `view` does
	 */
	asked: Schema.optional(Schema.String),
	/** records the app just added, tinted until it takes them off the list */
	fresh: Schema.optional(Schema.Array(Schema.String)),
	/**
	 * the groups and parents folded, as the app kept them from an earlier visit (`Folded` says each
	 * change): the list starts with these folded, and takes another list the app gives
	 */
	folded: Schema.optional(Schema.Array(Schema.String)),
	/**
	 * what a right click (a long press by touch) on a record opens: its fields' choices, then the app's
	 * entries. It applies to the selection when the record is in it. Without it, the browser's own menu
	 */
	menu: Schema.optional(RecordMenu),
	/**
	 * How Space shows a record: a card over the view's top end that follows focus and the pointer
	 * while it's open ("card", the default), or a side sheet that takes focus ("sheet").
	 */
	peek: Schema.optional(Schema.Literals(["card", "sheet"])),
	/** the selection bar shows only the count, the app's actions and ✕, as in "2 selected · Actions"; true by default */
	barFields: Schema.optional(Schema.Boolean),
	/** rows have no peek button: the row's link opens the record */
	noPeekButton: Schema.optional(Schema.Boolean),
	/** on a phone a row's note leads its second line, rather than being left out: a note that is the point of the row */
	noteOnPhone: Schema.optional(Schema.Boolean),
	/**
	 * the page's main list: j, k, ↓, ↑ and x pressed outside it, where the page keys' rule lets a
	 * single key through, bring focus into it at its current row (x also selects the row)
	 */
	pageKeys: Schema.optional(Schema.Boolean),
	/**
	 * how many start columns come before the record's id: priority, id, status. The id then
	 * leaves the title and sits between them, as wide as the longest, so the columns after it line up
	 */
	prefixAt: Schema.optional(Schema.Finite),
})
export type RecordListProps = typeof RecordListProps.Type

const { RequestedEdit, ...shared } = RecordViewEvents

export const RecordListEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	...shared,
	/** all that one act changed, on one row or on every picked one, so the app can save it as one change */
	RequestedEdits: { edits: Schema.NonEmptyArray(Schema.Struct(RequestedEdit)) },
	/** a choice named in a field's picker that the field doesn't have yet (its `create`) */
	RequestedNewChoice: NewChoice,
	/**
	 * a record drawn as a link is being opened, by a press on its title or a key: the list follows the
	 * link itself, and says which, among the records it showed and in their order
	 */
	Opened: { item: Schema.String, among: Schema.Array(Schema.String) },
	/** a record's menu is opening, for these records: the app's entries can be the ones for them */
	OpenedMenu: { items: Schema.Array(Schema.String) },
	/** a group or a parent was folded or unfolded: these are the folded ones now, for the app to keep */
	Folded: { collapsed: Schema.Array(Schema.String) },
})
export type RecordListEvents = typeof RecordListEvents.Type

// --- layout ----------------------------------------------------------------------------------------

export type Entry =
	| {
			readonly _tag: "Group"
			readonly group: Group
			readonly collapsed: boolean
			readonly depth: 1 | 2
			/** while the filter hides some of the group's records: how many it has in all ("2 / 3") */
			readonly total?: number
			/** how many records the app says the group has in all, loaded or not: the header says this alone */
			readonly whole?: number
	  }
	| {
			readonly _tag: "Row"
			readonly item: Item
			readonly group: string | null
			/** with the view's `subItems`: how many rows sit right under this one, and whether they're folded */
			readonly children?: number
			readonly folded?: boolean
	  }

export interface Layout {
	readonly entries: ReadonlyArray<Entry>
	readonly keys: ReadonlyArray<string>
	readonly at: ReadonlyMap<string, number>
	readonly byId: ReadonlyMap<string, Item>
	/** the rows in display order, collapsed ones included */
	readonly order: ReadonlyArray<Item>
	/** the ids of the rows drawn now, in order: a collapsed group's rows left out */
	readonly rows: ReadonlyArray<string>
	readonly columns: ReadonlyArray<{
		readonly column: RecordListColumn
		readonly property: Property
	}>
	/** cell keys in the order arrows visit them */
	readonly cells: ReadonlyArray<string>
	readonly grouped: Property | undefined
	/** the view's `subGroupBy` field, grouping rows inside each group */
	readonly subGrouped: Property | undefined
	/** how many records the view's filter hides: "41 hidden by filters" */
	readonly hidden: number
}

/** A sub-group's value: its group's and its own, so collapsing one leaves its siblings alone. */
export const SUB = "\u001f"

export const rowKey = (id: string) => `r:${id}`
export const groupKey = (value: string) => `g:${value}`

// Layout is derived from props on every render and every update. Filtering, sorting and grouping
// thousands of rows on each keystroke would be wasteful, so the last one is kept per records array.
const layouts = new WeakMap<
	ReadonlyArray<Item>,
	{ readonly key: string; readonly fields: RecordListProps["fields"]; readonly layout: Layout }
>()

/**
 * Rows moved here before the app answers: values asked for that move a row (its group, its sort
 * field), and where a dropped row sits until the app's order shows it there.
 */
export interface Moves {
	readonly values: ReadonlyArray<{
		readonly item: string
		readonly key: string
		readonly value: Value
	}>
	readonly placed: ReadonlyArray<{
		readonly item: string
		readonly before: string | null
		readonly group: string
	}>
}

const noMoves: Moves = { values: [], placed: [] }

/** The fields whose values decide where a row sits: the view's grouping and sort. */
export const placingKeys = (props: RecordListProps): ReadonlyArray<string> => {
	const view = viewOf(props.view, "list")
	return [
		...(view.groupBy === undefined || view.groupBy === null ? [] : [view.groupBy]),
		...(view.subGroupBy === undefined || view.subGroupBy === null ? [] : [view.subGroupBy]),
		...view.sort.map((s) => s.key),
	]
}

/** Puts `item` before `before` among `items` (last for null), when both are there. */
const placeIn = (
	items: ReadonlyArray<Item>,
	item: string,
	before: string | null,
): ReadonlyArray<Item> => {
	const from = items.findIndex((i) => i.id === item)
	if (from < 0 || (before !== null && !items.some((i) => i.id === before))) {
		return items
	}
	const rest = items.filter((i) => i.id !== item)
	const to = before === null ? -1 : rest.findIndex((i) => i.id === before)
	const moved = items[from]
	if (moved === undefined) {
		return items
	}
	return to < 0 ? [...rest, moved] : [...rest.slice(0, to), moved, ...rest.slice(to)]
}

/** The rows and group headers a list draws for its props and collapsed groups, in order. */
export const layoutOf = (
	props: RecordListProps,
	collapsed: ReadonlyArray<string>,
	moves: Moves = noMoves,
): Layout => {
	const moving = moves.values.length > 0 || moves.placed.length > 0
	const cacheKey = JSON.stringify([
		props.view,
		props.columns,
		collapsed,
		props.locale,
		props.completion,
		props.today,
		props.totals,
		...(moving ? [moves.values, moves.placed] : []),
	])
	const cached = layouts.get(props.records)
	if (cached !== undefined && cached.key === cacheKey && cached.fields === props.fields) {
		return cached.layout
	}
	const view = viewOf(props.view, "list")
	const shown = visibleFields(props.fields, view)
	const columns = (props.columns ?? shown.map((p): RecordListColumn => ({ key: p.key }))).flatMap(
		(column) => {
			const property = shown.find((p) => p.key === column.key)
			return property === undefined ? [] : [{ column, property }]
		},
	)
	const cells = [
		...columns.filter((c) => c.column.at === "start").map((c) => c.property.key),
		TITLE,
		...columns.filter((c) => c.column.at !== "start").map((c) => c.property.key),
	]
	// a row asked to move sits where it's going until the app answers
	// finished records outside the view's window leave before the filter, so they never count as hidden by it
	const windowed = withinCompleted(props.records, view, props.completion, props.today)
	const records =
		moves.values.length === 0
			? windowed
			: windowed.map((item) => {
					const changed = moves.values.filter(
						(v) => v.item === item.id && !sameValue(item.values[v.key], v.value),
					)
					return changed.length === 0
						? item
						: {
								...item,
								values: {
									...item.values,
									...Object.fromEntries(changed.map((v) => [v.key, v.value])),
								},
							}
				})
	const filtered = filterItems(records, view.filter, props.fields)
	const sorted = completedByRecency(
		sortItems(filtered, props.fields, view.sort, props.locale),
		view,
		props.completion,
	)
	const grouped =
		view.groupBy === null ? undefined : props.fields.find((p) => p.key === view.groupBy)
	const subGrouped =
		grouped === undefined ||
		view.subGroupBy === undefined ||
		view.subGroupBy === null ||
		view.subGroupBy === grouped.key
			? undefined
			: props.fields.find((p) => p.key === view.subGroupBy)
	const entries: Array<Entry> = []
	const order: Array<Item> = []
	// while the filter hides records, each group says how many it has in all
	const hidden = isEmptyFilter(view.filter) ? 0 : records.length - filtered.length
	const totals = new Map<string, number>()
	if (hidden > 0 && grouped !== undefined) {
		for (const item of records) {
			const top = groupValue(item.values[grouped.key])
			totals.set(top, (totals.get(top) ?? 0) + 1)
			if (subGrouped !== undefined) {
				const sub = `${top}${SUB}${groupValue(item.values[subGrouped.key])}`
				totals.set(sub, (totals.get(sub) ?? 0) + 1)
			}
		}
	}
	const totalOf = (value: string, shown: number) => {
		const total = totals.get(value)
		return total === undefined || total <= shown ? {} : { total }
	}
	// with sub-items, each run of rows nests under its parents; a folded parent's rows are left out
	const parent =
		view.subItems === undefined ? undefined : props.fields.find((p) => p.key === view.subItems)
	const folded = collapsed.flatMap((key) => (key.startsWith("r:") ? [key.slice(2)] : []))
	const rowsOf = (given: ReadonlyArray<Item>, group: string | null, shown: boolean) => {
		const items = moves.placed.reduce((list, p) => placeIn(list, p.item, p.before), given)
		if (parent === undefined) {
			for (const item of items) {
				order.push(item)
				if (shown) {
					entries.push({ _tag: "Row", item, group })
				}
			}
			return
		}
		const open = new Set(nestRecords(items, parent.key, folded).map((row) => row.item.id))
		for (const row of nestRecords(items, parent.key)) {
			const nested =
				row.depth === (row.item.depth ?? 0) ? row.item : { ...row.item, depth: row.depth }
			// a row apart from its parent says whose it is, unless it says something else
			const item =
				row.depth === 0 &&
				nested.under !== undefined &&
				nested.note === undefined &&
				parentOf(nested, parent.key) !== null
					? { ...nested, note: nested.under }
					: nested
			order.push(item)
			if (shown && open.has(item.id)) {
				entries.push({
					_tag: "Row",
					item,
					group,
					children: row.children,
					folded: folded.includes(item.id),
				})
			}
		}
	}
	if (grouped === undefined) {
		rowsOf(sorted, null, true)
	} else {
		// with `emptyGroups`, every choice is a section, even with no rows; "No value" only when it has some
		const groups = groupItems(sorted, grouped, {
			locale: props.locale,
			all: view.emptyGroups === true,
		}).filter((g) => g.value !== "" || g.items.length > 0)
		for (const group of groups) {
			const closed = collapsed.includes(group.value)
			const whole = props.totals?.[group.value]
			entries.push({
				_tag: "Group",
				group,
				collapsed: closed,
				depth: 1,
				...totalOf(group.value, group.items.length),
				...(whole === undefined ? {} : { whole }),
			})
			if (subGrouped === undefined) {
				rowsOf(group.items, group.value, !closed)
				continue
			}
			for (const sub of groupItems(group.items, subGrouped, { locale: props.locale })) {
				const value = `${group.value}${SUB}${sub.value}`
				const subClosed = collapsed.includes(value)
				if (!closed) {
					entries.push({
						_tag: "Group",
						group: { ...sub, value },
						collapsed: subClosed,
						depth: 2,
						...totalOf(value, sub.items.length),
					})
				}
				rowsOf(sub.items, value, !closed && !subClosed)
			}
		}
	}
	const layout: Layout = {
		entries,
		keys: entries.map((e) => (e._tag === "Group" ? groupKey(e.group.value) : rowKey(e.item.id))),
		at: new Map(
			entries.map((e, index) => [e._tag === "Group" ? groupKey(e.group.value) : e.item.id, index]),
		),
		byId: new Map(order.map((i) => [i.id, i])),
		order,
		rows: entries.flatMap((e) => (e._tag === "Row" ? [e.item.id] : [])),
		columns,
		cells,
		grouped,
		subGrouped,
		hidden,
	}
	layouts.set(props.records, { key: cacheKey, fields: props.fields, layout })
	return layout
}

/** The key a folded parent row keeps in `collapsed`, beside the folded groups. */
export const foldKey = (id: string) => rowKey(id)

/** The folded ones with this one folded, or unfolded when it is folded now. */
export const togglesGroup = (
	folded: ReadonlyArray<string>,
	group: string,
	isFolded: boolean,
): ReadonlyArray<string> =>
	isFolded ? folded.filter((each) => each !== group) : [...folded, group]

/** The view with its filter cleared, for "Clear filters" under a filtered list. */
export const unfiltered = (props: RecordListProps) => {
	const view = viewOf(props.view, "list")
	return { ...view, filter: { conditions: [], match: view.filter.match } }
}

/** A column that shows only its value's glyph. */
export const iconOnly = (column: RecordListColumn) => (column.iconOnly ?? column.compact) === true

/** What a group's + asks for: a record in that group, and in its sub-group when it is one. */
export const createIn = (layout: Layout, group: string | undefined): RecordListEvents => {
	if (group === undefined) {
		return RecordListEvents.RequestedCreate({})
	}
	const [top = "", sub] = group.split(SUB)
	return sub === undefined || layout.subGrouped === undefined
		? RecordListEvents.RequestedCreate({ group })
		: RecordListEvents.RequestedCreate({
				group: top,
				values: { [layout.subGrouped.key]: sub === "" ? null : sub },
			})
}

/**
 * The width of a column of chips that draw themselves (labels, a project), from the column's widest
 * value and never from a row's own: so each begins at the same place on every row, whatever the
 * row's title or how many chips it holds (KIR-971). Labels fold into "+N" within a fixed room; a
 * project takes its longest name, the room a mark and a pill's padding need, up to 200px.
 */
export const ownSlotWidth = (labels: boolean, widestChars: number): string =>
	labels ? "160px" : `clamp(64px, calc(${widestChars} * .85ch + 44px), 200px)`
