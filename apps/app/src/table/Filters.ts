import { numberIn, tooLargeForCell } from "@kira/board/CellText"
import type { TableField } from "@kira/board/DataTables"
import {
	asksEmpty,
	FILTER_OPS,
	FILTER_TAKES,
	filterFits,
	ViewFilter,
} from "@kira/board/TableFilters"
import type { FilterOp, KeptFilter } from "@kira/board/TableFilters"
import type { ViewChange } from "@kira/board/TableViews"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { WEEK_STARTS_ON } from "@kira/board/ChosenFilter"
import { dayLabel, todayIso, dayFromIso } from "../Dates.ts"
import { chipInput, chipNote, chipValue, FilterButton, FilterChipRow } from "../FilterParts.ts"
import type { FilterButtonMessages, FilterChip } from "../FilterParts.ts"
import type { ChoicePickerItem } from "../ui/uicontext/components/ChoicePicker.ts"
import { IsoDate } from "../ui/uicontext/components/DateField.ts"
import { DatePicker, datePickerTrigger } from "../ui/uicontext/components/DatePicker.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { choice } from "../ui/uicontext/components/tokens.stylex.ts"
import { kindGlyph } from "../ui/uicontext/components/domain/RecordQuery.ts"
import { propertyKindOf } from "./Cells.ts"
import { choiceOptions, choicePills, holdsChoices } from "./Choices.ts"

// A table's filters, as pills over its rows: a column, how it is asked, and what with. What is kept
// is kept on the table's view, for everyone (TableFilters.ts says what each kind of column can be
// asked). One with nothing to compare with yet is a draft, this page's alone, and holds no row back.

/**
 * The Filter menu: closed, choosing a column, or ticking the choices of one filter; or closed on a
 * column whose words or number are typed in its new pill, which has the caret (the button does not).
 */
export const TableFilterMenu = UiSchema.TaggedEnum({
	Closed: {},
	Typing: {},
	Fields: { query: Schema.String },
	Values: { filter: Schema.String, query: Schema.String },
})
export type TableFilterMenu = typeof TableFilterMenu.Type

export const FilterText = Schema.Struct({
	filter: Schema.String,
	text: Schema.String,
	invalid: Schema.optional(Schema.Boolean),
})

/** What this page holds of one view's filters: its menu, and the one not finished. */
export const Filtering = Schema.Struct({
	/** the view they are of: another view's tab starts with none */
	view: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed(""))),
	menu: TableFilterMenu,
	draft: Schema.NullOr(ViewFilter),
	/** The field keeps unsaved text across redraws and after an invalid number is entered. */
	typing: Schema.NullOr(FilterText).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * rows made or edited here while something narrowed them: they stay shown, whatever they hold,
	 * until what narrows them changes, so a new row or an edit never vanishes under the caret
	 */
	kept: Schema.Array(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed<ReadonlyArray<string>>([])),
	),
})
export type Filtering = typeof Filtering.Type
export const notFiltering = (view: string): Filtering => ({
	view,
	menu: TableFilterMenu.Closed(),
	draft: null,
	typing: null,
	kept: [],
})
/** What the page holds of this view's filters: nothing, when what it holds is another's. */
export const filteringOf = (held: Filtering, view: string): Filtering =>
	held.view === view ? held : notFiltering(view)

/** What a step does: what the page holds next, and what it asks the table to keep. */
export interface FilterStep {
	readonly filtering: Filtering
	readonly changes: ReadonlyArray<ViewChange>
}

/** The table a step is of: its view, the filters kept there, and its live columns. */
export interface Filtered {
	readonly view: string
	/** those applied: asked of a live column, in a way this page knows */
	readonly filters: ReadonlyArray<ViewFilter>
	/** those kept and not applied, each with why */
	readonly skipped: ReadonlyArray<SkippedFilter>
	readonly fields: ReadonlyArray<TableField>
}

/** A filter that holds no row back, and what its pill says of it. */
interface SkippedFilter {
	readonly id: string
	readonly label: string
	readonly why: string
}

/** A view's filters, parted into those applied and those that can't be. */
export const filteredBy = (
	view: { readonly id: string; readonly filters: ReadonlyArray<KeptFilter> },
	fields: ReadonlyArray<TableField>,
): Filtered => {
	const filters: Array<ViewFilter> = []
	const skipped: Array<SkippedFilter> = []
	for (const filter of view.filters) {
		const field = fields.find((each) => each.id === filter.field)
		if (field === undefined || field.retired) {
			skipped.push({
				id: filter.id,
				label: field?.name ?? "A column that is gone",
				why: "not applied: its column is retired",
			})
		} else if (filterFits(field.kind, filter)) {
			filters.push(filter)
		} else {
			skipped.push({
				id: filter.id,
				label: field.name,
				why: "not applied: this page can't ask its column that",
			})
		}
	}
	return { view: view.id, filters, skipped, fields: fields.filter((field) => !field.retired) }
}

/** The filters as the pills show them: those kept, then the draft. */
const pillsOf = ({ filters }: Filtered, { draft }: Filtering) =>
	draft === null ? filters : [...filters.filter((each) => each.id !== draft.id), draft]

/** A filter as it now is: kept once it has all it asks with, a draft until then. */
export const edited = (of: Filtered, held: Filtering, filter: ViewFilter): FilterStep => {
	const { id } = filter
	const filtering = held.typing?.filter === id ? { ...held, typing: null } : held
	const kind = of.fields.find((field) => field.id === filter.field)?.kind
	if (kind === undefined) {
		return { filtering, changes: [] }
	}
	if (filterFits(kind, filter)) {
		return {
			filtering: {
				...filtering,
				draft: filtering.draft?.id === filter.id ? null : filtering.draft,
			},
			changes: [{ _tag: "Filtered", view: of.view, filter }],
		}
	}
	return {
		filtering: { ...filtering, draft: filter },
		// one that was kept no longer asks anything: it comes off the table, and waits here
		changes: of.filters.some((each) => each.id === id)
			? [{ _tag: "Unfiltered", view: of.view, filter: id }]
			: [],
	}
}

/** A filter taken off. */
export const removed = (of: Filtered, filtering: Filtering, id: string): FilterStep =>
	filtering.draft?.id === id
		? { filtering: { ...filtering, draft: null }, changes: [] }
		: { filtering, changes: [{ _tag: "Unfiltered", view: of.view, filter: id }] }

/** Every filter taken off. */
export const cleared = (of: Filtered): FilterStep => ({
	filtering: notFiltering(of.view),
	changes: [...of.filters, ...of.skipped].map(({ id }) => ({
		_tag: "Unfiltered",
		view: of.view,
		filter: id,
	})),
})

const choicesIn = ({ value }: ViewFilter): ReadonlyArray<string> =>
	typeof value === "object" && value !== null ? value : []

/** A pick in the menu: a column begins a filter, and a choice is ticked or unticked in one. */
export const picked = (of: Filtered, filtering: Filtering, value: string): FilterStep =>
	TableFilterMenu.match(filtering.menu, {
		Closed: (): FilterStep => ({ filtering, changes: [] }),
		Typing: (): FilterStep => ({ filtering, changes: [] }),
		Fields: () => {
			const field = of.fields.find((each) => each.id === value)
			if (field === undefined) {
				return { filtering, changes: [] }
			}
			// Two people can start filters on the same column before either saves.
			const filter: ViewFilter = {
				id: crypto.randomUUID(),
				field: field.id,
				op: FILTER_OPS[field.kind][0],
				value: null,
			}
			const takes = FILTER_TAKES[field.kind]
			const menu =
				takes === "choices"
					? TableFilterMenu.Values({ filter: filter.id, query: "" })
					: takes === "words" || takes === "number"
						? TableFilterMenu.Typing()
						: TableFilterMenu.Closed()
			return edited(of, { ...filtering, menu }, filter)
		},
		Values: ({ filter: id }) => {
			const filter = pillsOf(of, filtering).find((each) => each.id === id)
			if (filter === undefined) {
				return { filtering, changes: [] }
			}
			const had = choicesIn(filter)
			const now = had.includes(value) ? had.filter((each) => each !== value) : [...had, value]
			return edited(
				of,
				{ ...filtering, menu: TableFilterMenu.Values({ filter: id, query: "" }) },
				{ ...filter, value: now.length === 0 ? null : now },
			)
		},
	})

/** A filter asked another way: what it compares with stays, unless it compares with nothing now. */
export const askedBy = (
	of: Filtered,
	filtering: Filtering,
	filter: ViewFilter,
	op: FilterOp,
): FilterStep => {
	const kind = of.fields.find((field) => field.id === filter.field)?.kind
	const value = asksEmpty(op) ? null : filter.value
	// a choice still to be made is offered at once
	const menu =
		kind !== undefined && FILTER_TAKES[kind] === "choices" && !asksEmpty(op) && value === null
			? TableFilterMenu.Values({ filter: filter.id, query: "" })
			: filtering.menu
	return edited(of, { ...filtering, menu }, { ...filter, op, value })
}

const OP_WORDS: Readonly<Record<FilterOp, string>> = {
	contains: "contains",
	notContains: "doesn't contain",
	is: "is",
	isNot: "is not",
	gt: "is more than",
	gte: "is at least",
	lt: "is less than",
	lte: "is at most",
	before: "is before",
	after: "is after",
	hasAny: "has any of",
	hasAll: "has all of",
	hasNone: "has none of",
	isEmpty: "is empty",
	isNotEmpty: "is not empty",
}
/** How a column is asked, in words: a checkbox is checked or not, never "empty". */
const asks = ({ kind }: TableField, op: FilterOp): string =>
	kind === "checkbox" && asksEmpty(op)
		? op === "isEmpty"
			? "is not checked"
			: "is checked"
		: OP_WORDS[op]

/** What a pill's value is typed in, which takes the caret as the filter is begun. */
export const FilterValue = Html.ref("TableFilters.value", "input")

type People = ReadonlyArray<{ readonly email: string; readonly name: string }>

/** What a filter on this column can be: its choices, or the people. */
const choicesOf = (field: TableField, people: People) =>
	field.kind === "person"
		? people.map(({ email, name }) => ({ value: email, label: name }))
		: choiceOptions(field.choices).map(({ value, label, tone }) => ({
				value,
				label,
				glyph: { _tag: "Swatch" as const, color: choice[tone] },
			}))

/** The Filter button and its menu: the columns, or the choices of one filter. */
export const filterButton = <M>(
	h: Html.H<M>,
	options: {
		readonly of: Filtered
		readonly filtering: Filtering
		readonly people: People
		/** the key that opens it, as this person has it */
		readonly shortcut: string
		readonly messages: FilterButtonMessages<M>
	},
) => {
	const { of, filtering, people, messages } = options
	const { menu } = filtering
	const open = menu._tag === "Fields" || menu._tag === "Values"
	const pills = pillsOf(of, filtering)
	const filter = menu._tag === "Values" ? pills.find((each) => each.id === menu.filter) : undefined
	const field = of.fields.find((each) => each.id === filter?.field)
	const items: ReadonlyArray<ChoicePickerItem> = !open
		? []
		: menu._tag === "Fields"
			? of.fields.map(({ id, name }) => ({
					value: id,
					label: name,
					checked: pills.some((each) => each.field === id),
				}))
			: field === undefined || filter === undefined
				? []
				: choicesOf(field, people).map((choice) => ({
						...choice,
						checked: choicesIn(filter).includes(choice.value),
					}))
	return FilterButton(h, {
		open,
		caretLeft: menu._tag === "Typing",
		lit: pills.length > 0,
		query: open ? menu.query : "",
		items,
		none: ":none",
		field: field?.name,
		multi: true,
		shortcut: options.shortcut,
		messages,
	})
}

/** What a pill shows after how it is asked: null for nothing, left out for its choices. */
interface FilterValueShown<M> {
	readonly value?: View.Input<M, never> | null
}

/** The filters, a pill each: its column, how it is asked, what with, and its remove. */
export const filterPills = <M>(
	h: Html.H<M>,
	options: {
		readonly of: Filtered
		readonly filtering: Filtering
		readonly people: People
		/** the reader may not change the view: its filters are said, with nothing to press */
		readonly fixed: boolean
		readonly asked: (filter: ViewFilter, op: FilterOp) => M
		readonly typed: (typing: typeof FilterText.Type) => M
		readonly valued: (filter: ViewFilter) => M
		readonly removed: (id: string) => M
		readonly reopened: (id: string) => M
		readonly added: M
		readonly cleared: M
	},
) => {
	const { of, filtering, people } = options
	const how = (filter: ViewFilter, field: TableField) =>
		Menu(h, {
			key: `how:${filter.id}`,
			props: {
				label: asks(field, filter.op),
				title: field.name,
				size: "sm",
				emphasis: "ghost",
				quiet: true,
				closeOnPick: true,
				entries: [
					{
						_tag: "Radio",
						group: "how",
						value: filter.op,
						options: FILTER_OPS[field.kind].map((op) => ({ value: op, label: asks(field, op) })),
					},
				],
			},
			onEmit: only({
				RequestedPickRadio: ({ value }) => {
					const op = FILTER_OPS[field.kind].find((each) => each === value)
					return op === undefined ? undefined : options.asked(filter, op)
				},
			}),
		})
	const invalid = filtering.typing?.invalid === true ? filtering.typing.filter : null
	const errorId = h.id("filter-number-error")
	const typed = (filter: ViewFilter, field: TableField, number: boolean) => {
		const input = Input(h, { invalid: invalid === filter.id }).attrs({
			type: "text",
			inputmode: number ? "decimal" : undefined,
			maxlength: "200",
			"aria-label": `${field.name} ${asks(field, filter.op)}`,
			"aria-describedby": invalid === filter.id ? errorId : undefined,
			placeholder: number ? "Number" : "Words",
			...chipInput(),
		})
		return (filter.id === filtering.draft?.id ? input.ref(FilterValue) : input)
			.value(
				filtering.typing?.filter === filter.id
					? filtering.typing.text
					: typeof filter.value === "object"
						? ""
						: String(filter.value),
			)
			.on("input", ({ value }) => options.typed({ filter: filter.id, text: value }))
			.on("change", ({ value }) => {
				const words = value.trim()
				if (words === "" || !number) {
					return options.valued({ ...filter, value: words === "" ? null : words })
				}
				const parsed = numberIn(words)
				return parsed === undefined || tooLargeForCell(parsed)
					? options.typed({ filter: filter.id, text: value, invalid: true })
					: options.valued({ ...filter, value: parsed })
			})
	}
	const day = (filter: ViewFilter, field: TableField) => {
		const value = Option.getOrNull(Schema.decodeUnknownOption(IsoDate)(filter.value))
		const words = dayLabel(dayFromIso(value)) ?? "Pick a day"
		const id = h.id(`filter-day-${filter.id}`)
		return DatePicker(h, {
			key: `day:${filter.id}`,
			props: {
				label: field.name,
				id,
				look: "trigger",
				value,
				today: todayIso(),
				firstDayOfWeek: WEEK_STARTS_ON,
			},
			onEmit: { Picked: ({ value: next }) => options.valued({ ...filter, value: next }) },
			slots: {
				trigger: h.button
					.attrs({
						...datePickerTrigger(id),
						"aria-label": `${field.name} ${asks(field, filter.op)}: ${words}`,
						...chipValue(value === null),
					})
					.children(words),
			},
		})
	}
	const valueOf = (filter: ViewFilter, field: TableField): FilterValueShown<M> => {
		if (asksEmpty(filter.op)) {
			return { value: null }
		}
		switch (FILTER_TAKES[field.kind]) {
			case "words": {
				return { value: typed(filter, field, false) }
			}
			case "number": {
				return { value: typed(filter, field, true) }
			}
			case "day": {
				return { value: day(filter, field) }
			}
			// picked from the Filter menu, as an issue's are
			case "choices": {
				return {}
			}
			case "nothing": {
				return { value: null }
			}
		}
	}
	const skipped = of.skipped.map(({ id, label, why }) => ({
		key: id,
		label,
		icon: "filter" as const,
		words: why,
		is: false,
		asks: { how: chipNote(h, why), value: null },
	}))
	const applied = pillsOf(of, filtering).flatMap((filter): ReadonlyArray<FilterChip<string, M>> => {
		const field = of.fields.find((each) => each.id === filter.field)
		if (field === undefined) {
			return []
		}
		const choices = choicesOf(field, people)
		const kept = choicesIn(filter)
		const named = kept
			.map((value) => choices.find((each) => each.value === value)?.label ?? value)
			.join(", ")
		if (options.fixed) {
			const day = Option.getOrNull(Schema.decodeUnknownOption(IsoDate)(filter.value))
			const value =
				FILTER_TAKES[field.kind] === "choices"
					? named
					: FILTER_TAKES[field.kind] === "day"
						? (dayLabel(dayFromIso(day)) ?? "")
						: String(filter.value ?? "")
			const words = [
				asks(field, filter.op),
				...(asksEmpty(filter.op) || value === "" ? [] : [value]),
			].join(" ")
			return [
				{
					key: filter.id,
					label: field.name,
					icon: { mark: kindGlyph[propertyKindOf(field.kind)] },
					words,
					is: false,
					asks: { how: chipNote(h, words), value: null },
				},
			]
		}
		return [
			{
				key: filter.id,
				label: field.name,
				icon: { mark: kindGlyph[propertyKindOf(field.kind)] },
				...(holdsChoices(field.kind) && kept.length > 0
					? { drawn: choicePills(h, field.choices, kept) }
					: {}),
				words: named || "Choose…",
				is: false,
				asks: { how: how(filter, field), ...valueOf(filter, field) },
			},
		]
	})
	return FilterChipRow(h, {
		chips: [...applied, ...skipped],
		more:
			!options.fixed &&
			applied.some((chip) => chip.key === invalid) &&
			InlineNotice(h, {
				id: errorId,
				tone: "danger",
				size: "sm",
				text: "Enter a number to apply this filter.",
			}),
		fixed: options.fixed,
		removed: options.removed,
		reopened: options.reopened,
		added: options.added,
		cleared: options.cleared,
	})
}
