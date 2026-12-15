import { Effect, Option, Schema } from "effect"
import type { TableField } from "./DataTables.ts"
import { refusal } from "./Refused.ts"
import { filterFits, FILTERS_A_VIEW, ViewFilter } from "./TableFilters.ts"

// How a table is shown: its views, each with its columns' order, widths and which are hidden, and
// the filters its rows pass. They are the table's, the same for everyone, kept on it as one value.
// What changes one names the part that moves, so two people changing different parts of a view both
// have their way. A table nobody has arranged has one view, which shows every column as it was added.

/** A field's id: opaque, made by whoever adds it, never used again in its table. */
export const FieldId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,40}$/u))

/** The most fields one table has, retired ones counted. */
export const FIELDS_A_TABLE = 200

/** A column's narrowest and widest, in pixels: what dragging its edge gives in the grid. */
export const NARROWEST = 72
export const WIDEST = 800

const Width = Schema.Int.check(Schema.isBetween({ minimum: NARROWEST, maximum: WIDEST }))
const Fields = Schema.Array(FieldId).check(Schema.isMaxLength(FIELDS_A_TABLE))
const none = Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<string>>([]))

export const TableView = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,40}$/u)),
	/** its columns in order; one not named comes after them, in the order the fields were added */
	order: Fields.pipe(none),
	hidden: Fields.pipe(none),
	/** by field id; one not named has its kind's width */
	widths: Schema.Record(FieldId, Width).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed<{ readonly [field: string]: number }>({})),
	),
	/** what its rows pass, every one of them */
	filters: Schema.Array(ViewFilter)
		.check(Schema.isMaxLength(FILTERS_A_VIEW))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<ViewFilter>>([]))),
})
export type TableView = typeof TableView.Type

/** The view a table has before anyone arranges it. */
export const FIRST_VIEW: TableView = {
	id: "first",
	order: [],
	hidden: [],
	widths: {},
	filters: [],
}

export const TableViews = Schema.NonEmptyArray(TableView)
export type TableViews = typeof TableViews.Type
const FIRST: TableViews = [FIRST_VIEW]

/** A table's views, for an answer: one from a board of before they were kept says none. */
export const ViewsAnswered = TableViews.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed([FIRST_VIEW] as const)),
)

const readViews = Schema.decodeUnknownOption(Schema.fromJsonString(TableViews))

/** A table's views as stored, or null for a table nobody has arranged. */
export const ViewsText = Schema.NullOr(
	Schema.String.check(
		Schema.makeFilter((text) => Option.isSome(readViews(text)) || "views as stored"),
	),
)

/**
 * A table's views as kept, or the first one alone for a table nobody has arranged. Undefined when
 * what is kept can't be read: it is shown plain (`viewsFor`), and left as it is until it can.
 */
export const viewsOf = (text: string | null): TableViews | undefined =>
	text === null ? FIRST : Option.getOrUndefined(readViews(text))

type Field = Pick<TableField, "id" | "kind" | "retired">

/** A table's views as they are answered: only its live columns are named in them. */
export const viewsFor = (text: string | null, fields: ReadonlyArray<Field>): TableViews => {
	const live = new Map(
		fields.flatMap((field) => (field.retired ? [] : [[field.id, field.kind] as const])),
	)
	const each = (view: TableView): TableView => ({
		...view,
		order: view.order.filter((field) => live.has(field)),
		hidden: view.hidden.filter((field) => live.has(field)),
		widths: Object.fromEntries(Object.entries(view.widths).filter(([field]) => live.has(field))),
		filters: view.filters.filter((filter) => {
			const kind = live.get(filter.field)
			return kind !== undefined && filterFits(kind, filter)
		}),
	})
	const [first, ...rest] = viewsOf(text) ?? FIRST
	return [each(first), ...rest.map(each)]
}

/**
 * One change to a table's views: the one part that moves, and what it is now. A line of the table's
 * history holds two, the part before and after, so an undo puts back that part and no other.
 */
export const ViewChange = Schema.Union([
	/** null: its kind's width */
	Schema.TaggedStruct("Widened", {
		view: Schema.String,
		field: FieldId,
		width: Schema.NullOr(Width),
	}),
	Schema.TaggedStruct("Ordered", { view: Schema.String, fields: Fields }),
	Schema.TaggedStruct("Shown", { view: Schema.String, field: FieldId, shown: Schema.Boolean }),
	/** a filter added, or the one of its id changed */
	Schema.TaggedStruct("Filtered", { view: Schema.String, filter: ViewFilter }),
	/** a filter taken off, by its id */
	Schema.TaggedStruct("Unfiltered", { view: Schema.String, filter: Schema.String }),
])
export type ViewChange = typeof ViewChange.Type

const moved = (view: TableView, change: ViewChange): TableView => {
	switch (change._tag) {
		case "Widened": {
			const { [change.field]: _, ...others } = view.widths
			return {
				...view,
				widths: change.width === null ? others : { ...others, [change.field]: change.width },
			}
		}
		case "Ordered": {
			return { ...view, order: [...new Set(change.fields)] }
		}
		case "Shown": {
			const others = view.hidden.filter((field) => field !== change.field)
			return { ...view, hidden: change.shown ? others : [...others, change.field] }
		}
		case "Filtered": {
			const { filter } = change
			return {
				...view,
				filters: view.filters.some((each) => each.id === filter.id)
					? view.filters.map((each) => (each.id === filter.id ? filter : each))
					: [...view.filters, filter],
			}
		}
		case "Unfiltered": {
			return { ...view, filters: view.filters.filter((each) => each.id !== change.filter) }
		}
	}
}

/** The views with one changed: what the board keeps, and what a page shows until it has. */
export const changedViews = ([first, ...rest]: TableViews, change: ViewChange): TableViews => {
	const each = (view: TableView) => (view.id === change.view ? moved(view, change) : view)
	return [each(first), ...rest.map(each)]
}

/** The part a change moves as it is in these views, or undefined when they have no such view. */
export const partNow = (views: TableViews, change: ViewChange): ViewChange | undefined => {
	const view = views.find((each) => each.id === change.view)
	if (view === undefined) {
		return undefined
	}
	switch (change._tag) {
		case "Widened": {
			return { ...change, width: view.widths[change.field] ?? null }
		}
		case "Ordered": {
			return { ...change, fields: view.order }
		}
		case "Shown": {
			return { ...change, shown: !view.hidden.includes(change.field) }
		}
		case "Filtered":
		case "Unfiltered": {
			const id = change._tag === "Filtered" ? change.filter.id : change.filter
			const filter = view.filters.find((each) => each.id === id)
			return filter === undefined
				? { _tag: "Unfiltered", view: view.id, filter: id }
				: { _tag: "Filtered", view: view.id, filter }
		}
	}
}

/** Whether two changes leave their part the same. */
export const samePart = Schema.toEquivalence(ViewChange)

const ChangeText = Schema.fromJsonString(ViewChange)
/** A part as a line of history holds it. */
export const partText = Schema.encodeSync(ChangeText)
const readPart = Schema.decodeUnknownOption(ChangeText)

/** Puts back the one part a line changed, where it still stands; see `RecordType.parts`. */
export const revertView = (kept: string | null, was: unknown, now: unknown) => {
	const views = viewsOf(kept)
	const before = Option.getOrUndefined(readPart(was))
	const after = Option.getOrUndefined(readPart(now))
	const current = views && after && partNow(views, after)
	return views && before && after && current && samePart(current, after)
		? {
				full: JSON.stringify(changedViews(views, before)),
				was: partText(after),
				now: partText(before),
			}
		: undefined
}

/** The columns a change names. */
const namedIn = (change: ViewChange): ReadonlyArray<string> => {
	switch (change._tag) {
		case "Ordered": {
			return change.fields
		}
		case "Widened":
		case "Shown": {
			return [change.field]
		}
		case "Filtered": {
			return [change.filter.field]
		}
		case "Unfiltered": {
			return []
		}
	}
}

/** Refuses a change of a view or a field the table does not have, or a filter it cannot keep. */
export const checkChange = (
	views: TableViews,
	fields: ReadonlyArray<Field>,
	change: ViewChange,
): void => {
	const view = views.find((each) => each.id === change.view)
	if (view === undefined) {
		throw refusal("NotFound", "This table has no view like that.")
	}
	const kinds = new Map(fields.map((field) => [field.id, field.kind]))
	if (namedIn(change).some((field) => !kinds.has(field))) {
		throw refusal("BadInput", "There is no field like that in this table.")
	}
	if (change._tag !== "Filtered") {
		return
	}
	const { filter } = change
	const kind = kinds.get(filter.field)
	if (kind === undefined || !filterFits(kind, filter)) {
		throw refusal("BadInput", "That filter asks something its column can't answer.")
	}
	if (
		view.filters.length >= FILTERS_A_VIEW &&
		!view.filters.some((each) => each.id === filter.id)
	) {
		throw refusal("BadInput", `A view has at most ${FILTERS_A_VIEW} filters.`)
	}
}
