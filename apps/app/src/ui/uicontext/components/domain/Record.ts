import { Schema } from "effect"
import { Glyph } from "./Glyph.ts"
import { RecordChartConfig } from "./RecordChartConfig.ts"
import { OptionTone } from "./OptionTone.ts"
import { AiFill } from "./AiFill.ts"

// a choice's color lives on its own, so a block or a comment can name one without the whole record
export { OptionTone } from "./OptionTone.ts"

// Records and fields: the structured data every record view shares. A field is a typed attribute
// ("Status", a select); a record is one item with a value per field. A view says how records are
// shown: a layout with its filter, sort, grouping and hidden fields. List, Data Grid, Board,
// Calendar, Gallery, Timeline and Form View all take `records`, `fields` and `view` and emit the
// same events, so switching a grid to a board is changing `view.layout`. A chart reads the same records.
//
// The record views and Property.ts also know these by their older names: Item (Record), Property
// (Field), Value (FieldValue), PropertyKind (FieldKind) and PropertyOption (FieldOption).

export const PropertyKind = /* @__PURE__ */ Schema.Literals([
	"text",
	"number",
	"date",
	"select",
	"multiSelect",
	"person",
	"checkbox",
	"url",
	"email",
	"phone",
	"rating",
	"attachment",
	"relation",
	"rollup",
	"formula",
])
export type PropertyKind = typeof PropertyKind.Type

/** Every field kind, in the order a field editor offers them. */
export const fieldKinds: ReadonlyArray<PropertyKind> = PropertyKind.literals

/** Kinds whose values the app computes: never edited by a person, and they can fail. */
export const isComputedKind = (kind: PropertyKind) => kind === "rollup" || kind === "formula"

/** What a rollup or formula produces, so it formats, sorts and filters like that kind. */
export const ResultKind = /* @__PURE__ */ Schema.Literals(["text", "number", "date", "checkbox"])
export type ResultKind = typeof ResultKind.Type

/**
 * How a number reads: "1,234.5" (number), "1,235" (integer), "12.5%" (percent, from 0.125),
 * "$1,234.50" (currency, with `currency`). `decimals` fixes the fraction digits.
 */
export const NumberFormat = /* @__PURE__ */ Schema.Struct({
	style: Schema.Literals(["number", "integer", "percent", "currency"]),
	currency: Schema.optional(Schema.String),
	decimals: Schema.optional(Schema.Number),
	/** for percent: a small ring filled that far, drawn before the number */
	ring: Schema.optional(Schema.Boolean),
})
export type NumberFormat = typeof NumberFormat.Type

/** How a rollup folds the values it reads through a relation. */
export const RollupAggregate = /* @__PURE__ */ Schema.Literals([
	"count",
	"sum",
	"average",
	"min",
	"max",
	"earliest",
	"latest",
	"showAll",
])
export type RollupAggregate = typeof RollupAggregate.Type

/** One choice of a select, multi-select or person field, in the order the app wants them shown. */
export const PropertyOption = /* @__PURE__ */ Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	glyph: Schema.optional(Glyph),
	/** shows the choice as a colored pill (a database's select) instead of a glyph and a label */
	tone: Schema.optional(OptionTone),
	/** false: a value a record may hold (it comes with another change) that no picker offers; still shown, grouped and filtered by */
	offered: Schema.optional(Schema.Boolean),
	/** dim words after the label in a picker, telling like-named choices apart: "3d ago" */
	hint: Schema.optional(Schema.String),
	/**
	 * Shows the choice on a record as a chip with this mark, saying `note` on hover: a project's own
	 * icon, with its status in the note. A picker's list still draws `glyph`.
	 */
	chip: Schema.optional(Schema.Struct({ glyph: Glyph, note: Schema.String })),
	/** a relation's record: its own page, so its chip opens it */
	href: Schema.optional(Schema.String),
})
export type PropertyOption = typeof PropertyOption.Type

export const Property = /* @__PURE__ */ Schema.Struct({
	/** the key into each item's `values`: "status" */
	key: Schema.String,
	label: Schema.String,
	kind: PropertyKind,
	/**
	 * for select, multiSelect and person: every choice, in order (a status workflow's order). For a
	 * relation: the records it can link, with their titles as labels.
	 */
	options: Schema.optional(Schema.Array(PropertyOption)),
	/** the order its groups come in, by choice; the order of `options` where it is left out */
	groupOrder: Schema.optional(Schema.Array(Schema.String)),
	/** what the field is for, shown under its name in a form and a field editor */
	description: Schema.optional(Schema.String),
	/** for number, and rollup and formula results: how the number reads */
	format: Schema.optional(NumberFormat),
	/** for rating: the most stars, 5 by default */
	max: Schema.optional(Schema.Number),
	/** for relation: the collection it links to ("Companies"), and whether it links many records */
	relation: Schema.optional(
		Schema.Struct({ target: Schema.String, multiple: Schema.optional(Schema.Boolean) }),
	),
	/** for rollup: the relation it reads through, the field it reads there, and how it folds them */
	rollup: Schema.optional(
		Schema.Struct({ relation: Schema.String, field: Schema.String, aggregate: RollupAggregate }),
	),
	/** for formula: the expression the app evaluates: `prop("Estimate") * 2` */
	formula: Schema.optional(Schema.String),
	/** for rollup and formula: the kind of value it produces; text by default */
	result: Schema.optional(ResultKind),
	/**
	 * for rollup and formula: why the whole field can't compute ("Unknown field Estimat"); every cell
	 * shows the error state. One cell's own error is its `cells[key].status`.
	 */
	error: Schema.optional(Schema.String),
	/** why nobody can edit it here ("Computed from Estimate"); absent means editable */
	readOnly: Schema.optional(Schema.String),
	/** what an empty value reads as: "No assignee" */
	empty: Schema.optional(Schema.String),
	/** a single choice that always holds a value: its menu offers no "No …" to clear it */
	required: Schema.optional(Schema.Boolean),
	/**
	 * select and multiSelect: a name typed into the picker that no choice has can become one. The
	 * picker's row reads this and the name ("New label “perf”"), and picking it asks the app for
	 * `RequestedNewChoice`.
	 */
	create: Schema.optional(Schema.String),
	/**
	 * relation: `options` are only those found so far. Its menu asks for what is typed in it with
	 * `RequestedOptions`, and a pasted value not among them is asked for too: the app says whether it is one.
	 */
	searched: Schema.optional(Schema.Boolean),
	/**
	 * how an empty value looks in a cell, a row or a card: nothing ("blank"), a faint ring where an
	 * avatar or status would be ("ring"), "–" ("dash"), or the `empty` words ("label"). Quiet by
	 * default: a ring for a person, nothing otherwise. A property panel always shows the words.
	 */
	emptyAs: Schema.optional(Schema.Literals(["blank", "ring", "dash", "label"])),
	/**
	 * another field its menu offers too, under a heading, after its own choices: who does the work,
	 * beside who it belongs to. A pick there sets that field and leaves this one; the choice that field
	 * holds, picked again, clears it. Read by a list, a board and their menus (ChoicePicker.core.ts).
	 */
	also: Schema.optional(
		Schema.Struct({
			/** the other field's key, which its edits name: "delegate" */
			key: Schema.String,
			heading: Schema.String,
			/** what the other field reads as with nothing in it: "No bot" */
			empty: Schema.String,
			options: Schema.Array(PropertyOption),
		}),
	),
	/** an AI property: the app's model writes each cell from the record's other values (domain/AiProperty.ts) */
	ai: Schema.optional(AiFill),
})
export type Property = typeof Property.Type

/**
 * A field's value. text, url, email, phone: a string; number, rating: a number; date: an ISO date or
 * date-time string; select, person: an option's value; multiSelect: option values; checkbox: a
 * boolean; attachment: file URLs (a file's name is its last path segment); relation: linked record
 * ids; rollup and formula: what the app computed, of the field's `result` kind.
 */
export const Value = /* @__PURE__ */ Schema.Union([
	Schema.Null,
	Schema.String,
	Schema.Number,
	Schema.Boolean,
	Schema.Array(Schema.String),
])
export type Value = typeof Value.Type

/** Who or what set a value, when it wasn't the person typing: "Autofill", "Field agent, run by Ana". */
export const Provenance = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	agent: Schema.Boolean,
})
export type Provenance = typeof Provenance.Type

/** What a cell says beyond its value. */
export const CellState = /* @__PURE__ */ Schema.Struct({
	setBy: Schema.optional(Provenance),
	/** generating: an agent is filling it; outdated: its inputs changed; error: filling it failed */
	status: Schema.optional(Schema.Literals(["generating", "outdated", "error"])),
	/** a short reason for the status: "Inputs changed", "No credits left" */
	note: Schema.optional(Schema.String),
	/** why this person can't edit this cell: "Only Ana can edit" */
	locked: Schema.optional(Schema.String),
	/**
	 * a button in the cell: "Run agent" on a cell an agent never filled, "Retry" after an error, or a
	 * button field's press. Clicking it emits `RequestedCellAction` with this id.
	 */
	action: Schema.optional(Schema.Struct({ id: Schema.String, label: Schema.String })),
	/** someone else just changed it: "Ana", "the Weekly triage rule". The cell flashes once. */
	changed: Schema.optional(Schema.String),
	/** its words in a colour that says something: "danger" for a day past that is still owed */
	tone: Schema.optional(Schema.Literals(["danger"])),
})
export type CellState = typeof CellState.Type

/** One record: a row in a list or table, a card on a board, a bar on a timeline. */
export const Item = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	/** a real link to the item's page */
	href: Schema.optional(Schema.String),
	/** a short identifier shown before the title: "ENG-12" */
	prefix: Schema.optional(Schema.String),
	values: Schema.Record(Schema.String, Value),
	cells: Schema.optional(Schema.Record(Schema.String, CellState)),
	/** a muted line after the title: "Waiting for review", "Changed by the rule Weekly triage" */
	note: Schema.optional(Schema.String),
	/** what it's about, for a peek to show and rows to leave out: an issue's description as plain text */
	summary: Schema.optional(Schema.String),
	/** something is working on it (a spinner mark): "Suggestions processing" */
	busy: Schema.optional(Schema.String),
	/** draws attention: rows that need the person */
	attention: Schema.optional(Schema.Boolean),
	/** why the whole item is read-only here: "This is a duplicate" */
	locked: Schema.optional(Schema.String),
	/** nesting under the item above it, for child items: 0 at the top */
	depth: Schema.optional(Schema.Number),
})
export type Item = typeof Item.Type

/** How a view is ordered: by a field's key, or "title". */
export const Sort = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	direction: Schema.Literals(["asc", "desc"]),
})
export type Sort = typeof Sort.Type

// --- filters ---------------------------------------------------------------------------------------

export const FilterOperator = /* @__PURE__ */ Schema.Literals([
	"contains",
	"notContains",
	"is",
	"isNot",
	"gt",
	"lt",
	"gte",
	"lte",
	"before",
	"after",
	"hasAny",
	"hasAll",
	"hasNone",
	"isEmpty",
	"isNotEmpty",
])
export type FilterOperator = typeof FilterOperator.Type

/** One test on a field: `{ key: "status", op: "is", value: ["todo"] }`. */
export const Condition = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	op: FilterOperator,
	value: Value,
})
export type Condition = typeof Condition.Type

/** Conditions that all, or any, must hold. */
/** Conditions that all, or any, must hold, inside a filter: "(Stage is Won or Stage is Lost)". */
export const FilterGroup = /* @__PURE__ */ Schema.Struct({
	conditions: Schema.Array(Condition),
	match: Schema.Literals(["all", "any"]),
})
export type FilterGroup = typeof FilterGroup.Type

export const Filter = /* @__PURE__ */ Schema.Struct({
	conditions: Schema.Array(Condition),
	match: Schema.Literals(["all", "any"]),
	/**
	 * groups that count as one condition each, after `conditions`: "Owner is Ana and (Stage is Won
	 * or Amount > 50,000)". An empty group filters nothing.
	 */
	groups: Schema.optional(Schema.Array(FilterGroup)),
})
export type Filter = typeof Filter.Type

export const emptyFilter: Filter = { conditions: [], match: "all" }

// --- views -------------------------------------------------------------------------------------------

export const ViewLayout = /* @__PURE__ */ Schema.Literals([
	"table",
	"list",
	"board",
	"calendar",
	"gallery",
	"timeline",
	"form",
	"chart",
])
export type ViewLayout = typeof ViewLayout.Type

/** One field as a form asks for it. Fields a form doesn't list aren't asked for. */
export const FormField = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	/** the question, when it should read differently from the field's name */
	label: Schema.optional(Schema.String),
	/** a sentence under the question: "We reply within a day" */
	help: Schema.optional(Schema.String),
	required: Schema.optional(Schema.Boolean),
	/** kept out of the form; its value in `defaults` still goes with every response */
	hidden: Schema.optional(Schema.Boolean),
	/**
	 * asked only while an earlier answer meets this condition: `{ key: "kind", op: "is", value:
	 * ["bug"] }` asks "Steps to reproduce" only for a bug. While it's not asked, its answer is dropped.
	 */
	when: Schema.optional(Condition),
})
export type FormField = typeof FormField.Type

/** A public form over a collection: each response creates a record. */
export const FormConfig = /* @__PURE__ */ Schema.Struct({
	title: Schema.String,
	description: Schema.optional(Schema.String),
	fields: Schema.Array(FormField),
	/** values every response carries, such as a hidden "Source: Web form" */
	defaults: Schema.optional(Schema.Record(Schema.String, Value)),
	submitLabel: Schema.optional(Schema.String),
	/** what the person reads once their response is in */
	success: Schema.optional(Schema.String),
	/** why the form takes no responses now; absent means it's open */
	closed: Schema.optional(Schema.String),
})
export type FormConfig = typeof FormConfig.Type

/** Which finished records a view shows: all, those finished in the past day, week or month, or none. */
export const CompletedWindow = /* @__PURE__ */ Schema.Literals([
	"all",
	"day",
	"week",
	"month",
	"none",
])
export type CompletedWindow = typeof CompletedWindow.Type

/**
 * How records are shown. One schema for every layout, so a saved view keeps all of it and switching
 * layouts keeps the filter, sort and hidden fields. Layout-specific parts are optional: `start` is
 * the date field a calendar places records by and a timeline starts bars at, `end` where a
 * timeline's bars end, `cover` a gallery's image field, `form` a form's questions.
 */
export const View = /* @__PURE__ */ Schema.Struct({
	layout: ViewLayout,
	filter: Filter,
	/** applied in order: the first key, then the next among equals */
	sort: Schema.Array(Sort),
	/** a field key to group by: a list's sections, a board's columns, a grid's group rows */
	groupBy: Schema.NullOr(Schema.String),
	/** a second field to group by inside each group: a list's nested sections */
	subGroupBy: Schema.optional(Schema.NullOr(Schema.String)),
	/** field keys this view doesn't show */
	hidden: Schema.Array(Schema.String),
	/** field keys in the order this view shows them; the fields' own order for any not listed */
	order: Schema.optional(Schema.Array(Schema.String)),
	/** column widths in pixels, by field key */
	widths: Schema.optional(Schema.Record(Schema.String, Schema.Number)),
	/** how many shown fields after the title stay put while the rest scroll sideways; none by default */
	frozen: Schema.optional(Schema.Number),
	start: Schema.optional(Schema.String),
	end: Schema.optional(Schema.String),
	cover: Schema.optional(Schema.String),
	form: Schema.optional(FormConfig),
	/** what each field's column adds up to under the rows, by field key: "sum", "count_empty" (see domain/Calculation.ts) */
	calculations: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	/** a chart's settings: what it groups by and how it adds up (see domain/RecordChart.ts) */
	chart: Schema.optional(RecordChartConfig),
	/**
	 * a relation field naming each record's parent: a table or list nests rows under their parent,
	 * and a parent folds them away (see domain/RecordTree.ts)
	 */
	subItems: Schema.optional(Schema.String),
	/** which finished records show (see domain/Completion.ts): all by default */
	completed: Schema.optional(CompletedWindow),
	/** finished records in the order they were finished, latest first, instead of the view's order */
	completedByRecency: Schema.optional(Schema.Boolean),
	/** groups with no records still show: a list's sections, a board's columns. A board shows them by default, a list doesn't */
	emptyGroups: Schema.optional(Schema.Boolean),
})
export type View = typeof View.Type

/** A named view. `shared` views are everyone's; others are the person's own. */
export const SavedView = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	view: View,
	shared: Schema.optional(Schema.Boolean),
})
export type SavedView = typeof SavedView.Type

/** A view with nothing filtered, sorted, grouped or hidden, plus `parts`. */
export const defaultView = (layout: ViewLayout = "table", parts: ViewInput = {}): View => {
	const view: { -readonly [K in keyof View]: View[K] } = {
		layout: parts.layout ?? layout,
		filter: parts.filter ?? emptyFilter,
		sort: parts.sort ?? [],
		groupBy: parts.groupBy ?? null,
		hidden: parts.hidden ?? [],
	}
	if (parts.subGroupBy !== undefined) {
		view.subGroupBy = parts.subGroupBy
	}
	if (parts.order !== undefined) {
		view.order = parts.order
	}
	if (parts.widths !== undefined) {
		view.widths = parts.widths
	}
	if (parts.frozen !== undefined) {
		view.frozen = parts.frozen
	}
	if (parts.start !== undefined) {
		view.start = parts.start
	}
	if (parts.end !== undefined) {
		view.end = parts.end
	}
	if (parts.cover !== undefined) {
		view.cover = parts.cover
	}
	if (parts.form !== undefined) {
		view.form = parts.form
	}
	if (parts.calculations !== undefined) {
		view.calculations = parts.calculations
	}
	if (parts.chart !== undefined) {
		view.chart = parts.chart
	}
	if (parts.subItems !== undefined) {
		view.subItems = parts.subItems
	}
	if (parts.completed !== undefined) {
		view.completed = parts.completed
	}
	if (parts.completedByRecency !== undefined) {
		view.completedByRecency = parts.completedByRecency
	}
	if (parts.emptyGroups !== undefined) {
		view.emptyGroups = parts.emptyGroups
	}
	return view
}

/** A whole view from a partial one, so a component can take `view` as loosely as people write it. */
export const viewOf = (view: ViewInput | null | undefined, layout: ViewLayout = "table"): View =>
	defaultView(layout, view ?? {})

/** A partial view, as record views take it: `{ groupBy: "status" }` is a whole view's worth. */
export const ViewInput = /* @__PURE__ */ Schema.Struct({
	layout: Schema.optional(ViewLayout),
	filter: Schema.optional(Filter),
	sort: Schema.optional(Schema.Array(Sort)),
	groupBy: Schema.optional(Schema.NullOr(Schema.String)),
	subGroupBy: Schema.optional(Schema.NullOr(Schema.String)),
	hidden: Schema.optional(Schema.Array(Schema.String)),
	order: Schema.optional(Schema.Array(Schema.String)),
	widths: Schema.optional(Schema.Record(Schema.String, Schema.Number)),
	frozen: Schema.optional(Schema.Number),
	start: Schema.optional(Schema.String),
	end: Schema.optional(Schema.String),
	cover: Schema.optional(Schema.String),
	form: Schema.optional(FormConfig),
	calculations: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	chart: Schema.optional(RecordChartConfig),
	subItems: Schema.optional(Schema.String),
	completed: Schema.optional(CompletedWindow),
	completedByRecency: Schema.optional(Schema.Boolean),
	emptyGroups: Schema.optional(Schema.Boolean),
})
export type ViewInput = typeof ViewInput.Type

const ViewJson = /* @__PURE__ */ Schema.fromJsonString(View)

/** A view as text, for a URL's search or for storage. Keys come out in one order, so equal views encode alike. */
export const encodeView = (view: View): string => {
	const whole = viewOf(view)
	const canonical: Record<string, unknown> = {}
	for (const key of Object.keys(whole).sort()) {
		const value = (whole as Record<string, unknown>)[key]
		if (value !== undefined) {
			canonical[key] = value
		}
	}
	return Schema.encodeSync(ViewJson)(canonical as View)
}

/** The view `encodeView` wrote, or null when the text isn't one. */
export const decodeView = (text: string): View | null => {
	try {
		return Schema.decodeUnknownSync(ViewJson)(text)
	} catch {
		return null
	}
}

/** Whether two views show the same records the same way: a saved view's "unsaved changes". */
export const sameView = (a: ViewInput, b: ViewInput): boolean =>
	encodeView(viewOf(a)) === encodeView(viewOf(b))

/** The fields a view shows, in its order, without its hidden ones. */
export const visibleFields = <F extends { readonly key: string }>(
	fields: ReadonlyArray<F>,
	view: ViewInput,
): ReadonlyArray<F> => {
	const order = view.order ?? []
	const hidden = view.hidden ?? []
	const rank = (key: string) => {
		const at = order.indexOf(key)
		return at < 0 ? order.length + fields.findIndex((f) => f.key === key) : at
	}
	return fields.filter((f) => !hidden.includes(f.key)).sort((a, b) => rank(a.key) - rank(b.key))
}

// --- the events every record view emits -------------------------------------------------------------

/**
 * A new choice for a field, named in its picker: the app adds it to the field's `options` and gives
 * it to `items` (one value replaced, or one more in a field that holds several).
 */
export const NewChoice = {
	/** the field */
	key: Schema.String,
	/** the name as typed, trimmed */
	label: Schema.String,
	/** the records it goes on: the one picked from, or the selection */
	items: Schema.Array(Schema.String),
}

/**
 * The events record views share, as fields for `UiSchema.TaggedEnum`: spread them into a view's
 * events, or take the ones a layout emits (`RequestedOpen: RecordViewEvents.RequestedOpen`), as
 * Calendar does. A host's one set of handlers still fits every layout.
 */
export const RecordViewEvents = {
	/** a value the person changed; answer through `outcomes` with the same `request` */
	// `before`: what the cell showed as the change began; see `Edit` in RecordQuery
	RequestedEdit: {
		request: Schema.String,
		item: Schema.String,
		key: Schema.String,
		value: Value,
		before: Schema.optional(Value),
	},
	/** open the record's page: `$.run(Router.push(AppRoute, AppRoute.Deal({ params: { id: item } })))` */
	RequestedOpen: { item: Schema.String },
	/** a new record, in the group it was added from ("" for the empty group) */
	RequestedCreate: {
		group: Schema.optional(Schema.String),
		/** the title typed where it was added (a board's quick add); absent when the app asks for one */
		title: Schema.optional(Schema.String),
		/** values the new record starts with: the day a calendar added it on, the dates a timeline drew */
		values: Schema.optional(Schema.Record(Schema.String, Value)),
	},
	/** one of the view's actions, on these records */
	RequestedAction: { action: Schema.String, items: Schema.Array(Schema.String) },
	/** move `item` before `before`, or last when it's null */
	RequestedReorder: { item: Schema.String, before: Schema.NullOr(Schema.String) },
	/** the person changed how the view shows records (its sort, grouping, widths); pass it back as `view` */
	RequestedView: { view: View },
	/** the selection changed */
	Selected: { items: Schema.Array(Schema.String) },
	/** the reader neared the end of the records the app gave, and the app said it has `more` */
	RequestedMore: {},
} as const

/** A single key that opens a field's picker on the focused or selected records: `s` for Status. */
export const FieldShortcut = /* @__PURE__ */ Schema.Struct({
	key: Schema.String,
	field: Schema.String,
})
export type FieldShortcut = typeof FieldShortcut.Type

// The domain's names for the same schemas (each name is both the schema and its type).
export {
	Item as Record,
	Property as Field,
	Value as FieldValue,
	PropertyKind as FieldKind,
	PropertyOption as FieldOption,
}
