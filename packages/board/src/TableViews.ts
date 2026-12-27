import { Effect, Option, Schema } from "effect"
import type { TableField } from "./DataTables.ts"
import { onOneLineText } from "./Values.ts"
import { refusal } from "./Refused.ts"
import { filterFits, FILTERS_A_VIEW, KeptFilter } from "./TableFilters.ts"

// How a table is shown: its views, each a tab with its layout, its columns' order, widths and which
// are hidden, the filters its rows pass, and how they are sorted and grouped. They are the table's,
// the same for everyone, kept on it as one value. What changes one names the part that moves, so two
// people changing different parts of a view both have their way. A table nobody has arranged has one
// view, with the title first and the remaining columns in the order they were added.

/** A field's id: opaque, made by whoever adds it, never used again in its table. */
export const FieldId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,40}$/u))

/** The most fields one table has, retired ones counted. */
export const FIELDS_A_TABLE = 200

/** A column's narrowest and widest, in pixels: what dragging its edge gives in the grid. */
const NARROWEST = 72
export const WIDEST = 800

const Width = Schema.Int.check(Schema.isBetween({ minimum: NARROWEST, maximum: WIDEST }))
const Fields = Schema.Array(FieldId).check(Schema.isMaxLength(FIELDS_A_TABLE))
// piped where it is made, not through a name for the default alone: on its own that has no schema to
// take its type from, and every reader of a view's columns lost theirs
const NamedFields = Fields.pipe(
	Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<string>>([])),
)

/** The most views one table has. */
export const VIEWS_A_TABLE = 30

/** How a view draws its rows: a grid, or a board with a column for each choice of its status. */
export const ViewLayout = Schema.Literals(["grid", "board"])
export type ViewLayout = typeof ViewLayout.Type

/** Rows in the order of a column's cells; those alike go by the next. */
const SortBy = Schema.Struct({ field: FieldId, direction: Schema.Literals(["asc", "desc"]) })
export type SortBy = typeof SortBy.Type

const Name = Schema.String.check(Schema.isTrimmed(), Schema.isMaxLength(100))

/** What a view is, but for its id. */
const Shape = {
	/** what its tab says; "" for the view a table came with, until someone names it */
	name: Name.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	layout: ViewLayout.pipe(Schema.withDecodingDefaultKey(Effect.succeed("grid" as const))),
	/** its columns in order; one not named comes after them, in the order the fields were added */
	order: NamedFields,
	hidden: NamedFields,
	/** by field id; one not named has its kind's width */
	widths: Schema.Record(FieldId, Width).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed<{ readonly [field: string]: number }>({})),
	),
	/** what its rows pass, every one of them */
	filters: Schema.Array(KeptFilter)
		.check(Schema.isMaxLength(FILTERS_A_VIEW))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<KeptFilter>>([]))),
	/** none: the order the rows were added */
	sort: Schema.Array(SortBy)
		.check(Schema.isMaxLength(5))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<SortBy>>([]))),
	/** the column whose choices the rows are gathered under, if any */
	group: Schema.NullOr(FieldId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
}
/** A view before it has an id. */
export const NewView = Schema.Struct(Shape)
export type NewView = typeof NewView.Type
export const TableView = Schema.Struct({
	id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,60}$/u)),
	...Shape,
})
export type TableView = typeof TableView.Type

/** The grid pins the first live text field as its title. */
export const titleFieldOf = (fields: ReadonlyArray<TableField>) =>
	fields.find((field) => !field.retired && field.kind === "text")

/** A saved view can still hide a field that has since become the title. */
export const columnsInView = (
	fields: ReadonlyArray<TableField>,
	view: Pick<TableView, "order" | "hidden">,
) => {
	const title = titleFieldOf(fields)
	const hidden = view.hidden.filter((id) => id !== title?.id)
	const place = ({ id }: TableField) => {
		const at = view.order.indexOf(id)
		return at < 0 ? view.order.length : at
	}
	const shown = [
		...(title === undefined ? [] : [title]),
		...fields
			.filter((field) => !field.retired && field !== title && !hidden.includes(field.id))
			.toSorted((a, b) => place(a) - place(b)),
	]
	return { shown, hidden }
}

/** The view a table has before anyone arranges it. */
export const FIRST_VIEW: TableView = {
	id: "first",
	name: "",
	layout: "grid",
	order: [],
	hidden: [],
	widths: {},
	filters: [],
	sort: [],
	group: null,
}

export const TableViews = Schema.NonEmptyArray(TableView)
export type TableViews = typeof TableViews.Type

/** What an unnamed view is called: the first is all the rows whatever its layout, another its layout. */
const called = (view: TableView, first: boolean) =>
	view.name !== "" ? view.name : first || view.layout !== "board" ? "All rows" : "Board"

/** The saved name or the numbered default for an unnamed tab. */
export const viewTitle = (view: TableView, views: ReadonlyArray<TableView>): string => {
	if (view.name !== "") {
		return view.name
	}
	const at = views.findIndex((each) => each.id === view.id)
	const name = called(view, at === 0)
	const before = views.slice(0, at).filter((each, index) => called(each, index === 0) === name)
	return at < 0 || before.length === 0 ? name : `${name} ${before.length + 1}`
}

/** Number every colliding tab so a bare name stays ambiguous. Skip labels already in use. */
export const viewName = (view: TableView, views: ReadonlyArray<TableView>): string => {
	const title = viewTitle(view, views)
	const key = onOneLineText(title).toLowerCase()
	const names = views.map((each) => onOneLineText(viewTitle(each, views)).toLowerCase())
	const same = views.filter((_, index) => names[index] === key)
	if (same.length < 2) {
		return title
	}
	let number = 0
	for (const each of same) {
		do {
			number += 1
		} while (names.includes(`${key} (${number})`))
		if (each.id === view.id) {
			break
		}
	}
	return `${title} (${number})`
}

const FIRST: TableViews = [FIRST_VIEW]

/**
 * A table's views, for an answer: one from a board of before they were kept says none, and one a
 * page open since before can't read (a layout it has never heard of) costs it the views, not the
 * whole table.
 */
export const ViewsAnswered = TableViews.pipe(
	Schema.catchDecoding(() => Effect.succeedSome([FIRST_VIEW] as const)),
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

/**
 * A table's views as they are answered: their columns, sort and group name live columns alone. A
 * filter of a retired one stays, so whoever reads the view is told it is there and not applied.
 */
export const viewsFor = (text: string | null, fields: ReadonlyArray<Field>): TableViews => {
	const live = new Set(fields.flatMap((field) => (field.retired ? [] : [field.id])))
	const each = (view: TableView): TableView => ({
		...view,
		order: view.order.filter((field) => live.has(field)),
		hidden: view.hidden.filter((field) => live.has(field)),
		widths: Object.fromEntries(Object.entries(view.widths).filter(([field]) => live.has(field))),
		sort: view.sort.filter(({ field }) => live.has(field)),
		group: view.group !== null && live.has(view.group) ? view.group : null,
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
	Schema.TaggedStruct("Filtered", { view: Schema.String, filter: KeptFilter }),
	/** a filter taken off, by its id */
	Schema.TaggedStruct("Unfiltered", { view: Schema.String, filter: Schema.String }),
	Schema.TaggedStruct("Sorted", { view: Schema.String, sort: NewView.fields.sort }),
	Schema.TaggedStruct("Grouped", { view: Schema.String, group: NewView.fields.group }),
	Schema.TaggedStruct("LaidOut", { view: Schema.String, layout: ViewLayout }),
	Schema.TaggedStruct("Named", { view: Schema.String, name: Name }),
	/** a view added after the rest, under a new id */
	Schema.TaggedStruct("Added", { view: TableView.fields.id, as: NewView }),
	Schema.TaggedStruct("Removed", { view: Schema.String }),
	/** a view put right after another, or first of all for null; the first is what the table shows */
	Schema.TaggedStruct("Placed", { view: Schema.String, after: Schema.NullOr(Schema.String) }),
])
export type ViewChange = typeof ViewChange.Type

/** A rename checks the original stored name. History records only the resulting change. */
export const ViewEdit = Schema.Union([
	ViewChange,
	Schema.TaggedStruct("Rename", { view: Schema.String, name: Name, was: Name }),
])
export type ViewEdit = typeof ViewEdit.Type

export const viewChangeOf = (edit: ViewEdit): ViewChange =>
	edit._tag === "Rename" ? { _tag: "Named", view: edit.view, name: edit.name } : edit

/** A change of a view that is there, and not of which there are. */
type PartChange = Exclude<ViewChange, { readonly _tag: "Added" | "Removed" | "Placed" }>

const moved = (view: TableView, change: PartChange): TableView => {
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
		case "Sorted": {
			return { ...view, sort: change.sort }
		}
		case "Grouped": {
			return { ...view, group: change.group }
		}
		case "LaidOut": {
			return { ...view, layout: change.layout }
		}
		case "Named": {
			return { ...view, name: change.name }
		}
	}
}

/** The views with one changed: what the board keeps, and what a page shows until it has. */
export const changedViews = (views: TableViews, change: ViewChange): TableViews => {
	const [first, ...rest] = views
	if (change._tag === "Added") {
		return views.some((view) => view.id === change.view)
			? views
			: [...views, { id: change.view, ...change.as }]
	}
	if (change._tag === "Removed") {
		// a table is always shown some way: its only view stays
		const [left, ...others] = views.filter((view) => view.id !== change.view)
		return left === undefined ? views : [left, ...others]
	}
	if (change._tag === "Placed") {
		const placed = views.find((view) => view.id === change.view)
		const others = views.filter((view) => view.id !== change.view)
		const at = others.findIndex((view) => view.id === change.after)
		// after a view that is gone there is no place: it stays where it is
		if (placed === undefined || (change.after !== null && at === -1)) {
			return views
		}
		const [head, ...tail] = [...others.slice(0, at + 1), placed, ...others.slice(at + 1)]
		return head === undefined ? views : [head, ...tail]
	}
	const each = (view: TableView) => (view.id === change.view ? moved(view, change) : view)
	return [each(first), ...rest.map(each)]
}

/** The part a change moves as it is in these views, or undefined when they have no such view. */
export const partNow = (views: TableViews, change: ViewChange): ViewChange | undefined => {
	const view = views.find((each) => each.id === change.view)
	if (change._tag === "Added" || change._tag === "Removed") {
		if (view === undefined) {
			return { _tag: "Removed", view: change.view }
		}
		const { id, ...as } = view
		return { _tag: "Added", view: id, as }
	}
	if (view === undefined) {
		return undefined
	}
	if (change._tag === "Placed") {
		return { ...change, after: views[views.indexOf(view) - 1]?.id ?? null }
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
		case "Sorted": {
			return { ...change, sort: view.sort }
		}
		case "Grouped": {
			return { ...change, group: view.group }
		}
		case "LaidOut": {
			return { ...change, layout: view.layout }
		}
		case "Named": {
			return { ...change, name: view.name }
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
	if (!views || !before || !after || !current || !samePart(current, after)) {
		return undefined
	}
	const back = changedViews(views, before)
	// the only view left, taken back by undoing its adding: it stays
	const done = partNow(back, before)
	return done !== undefined && samePart(done, before)
		? { full: JSON.stringify(back), was: partText(after), now: partText(before) }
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
		case "Sorted": {
			return change.sort.map(({ field }) => field)
		}
		case "Grouped": {
			return change.group === null ? [] : [change.group]
		}
		// a view as it was may name columns gone since: they are left out as it is read
		case "Added":
		case "Removed":
		case "Placed":
		case "Unfiltered":
		case "LaidOut":
		case "Named": {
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
	if (change._tag === "Added") {
		if (view !== undefined) {
			throw refusal("BadInput", "This table has a view with that id.")
		}
		if (views.length >= VIEWS_A_TABLE) {
			throw refusal("BadInput", `A table has at most ${VIEWS_A_TABLE} views.`)
		}
		return
	}
	if (change._tag === "Removed" && views.length === 1) {
		throw refusal("BadInput", "A table keeps at least one view.")
	}
	if (view === undefined) {
		throw refusal("NotFound", "This table has no view like that.")
	}
	const kinds = new Map(fields.map((field) => [field.id, field.kind]))
	if (namedIn(change).some((field) => !kinds.has(field))) {
		throw refusal("BadInput", "There is no field like that in this table.")
	}
	if (
		change._tag === "Placed" &&
		change.after !== null &&
		(change.after === change.view || !views.some((each) => each.id === change.after))
	) {
		throw refusal("NotFound", "There is no view like that to put it after.")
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
