import { Schema } from "effect"
import type { Glyph } from "./Glyph.ts"
import type { Outcome } from "./Outcome.ts"
import { isComputedKind, Value } from "./Record.ts"
import type {
	Condition,
	Filter,
	FilterOperator,
	Item,
	Property,
	PropertyKind,
	PropertyOption,
	Sort,
} from "./Record.ts"

// Records as data, with no host: reading, formatting, checking, sorting, grouping and filtering the
// values of typed properties. The browser's Property and Filter re-export these, and native views
// use them directly.

/** A change the person asked for, shown until it settles. */
export const Edit = /* @__PURE__ */ Schema.Struct({
	request: Schema.String,
	item: Schema.String,
	key: Schema.String,
	value: Value,
	/**
	 * What the cell showed when the person began this change: when its editor opened, or, for a
	 * change with no editor (a toggle, a paste, an undo), as it was made. A host that guards a write
	 * by what was there sends this, not the record's value at the time of saving: a list that is
	 * re-read while an editor is open has someone else's newer words by then, and the guard would
	 * pass over them.
	 */
	before: Schema.optional(Value),
})
export type Edit = typeof Edit.Type

/** A button above the list for the selected items: "Archive", "Mark done". */
export const ItemAction = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** a mark before the label on its button, as in "⌘ Actions" */
	hint: Schema.optional(Schema.String),
	tone: Schema.optional(Schema.Literals(["neutral", "accent", "danger"])),
	/** destructive or irreversible: an agent must name the items it applies to, and a person confirms */
	consequential: Schema.optional(Schema.Boolean),
	/**
	 * in a List: one key that runs it on the focused row, or on the selection when the focused row is
	 * in it, as `e` marks mail done
	 */
	key: Schema.optional(Schema.String),
	/**
	 * in a grid's selection bar: the records it applies to, by id; every record when absent. It shows
	 * while a picked record is one of them, and runs on those alone
	 */
	items: Schema.optional(Schema.Array(Schema.String)),
	/** in a column menu: the columns it shows on, by key; every column's menu when absent */
	columns: Schema.optional(Schema.Array(Schema.String)),
})
export type ItemAction = typeof ItemAction.Type

// --- values ------------------------------------------------------------------------------------

export const sameValue = (a: Value | undefined, b: Value | undefined): boolean => {
	const x = a ?? null
	const y = b ?? null
	if (isList(x) && isList(y)) {
		return x.length === y.length && x.every((v, i) => v === y[i])
	}
	return x === y
}

export const isEmpty = (value: Value | undefined) =>
	value === null ||
	value === undefined ||
	value === "" ||
	(Array.isArray(value) && value.length === 0)

/** Whether a value is a list (a multi-select's, a relation's, files'). A guard, because `Array.isArray` narrows a readonly list to `any[]`. */
export const isList = (value: Value | undefined): value is ReadonlyArray<string> =>
	Array.isArray(value)

/** A value as a list of strings: a list as it is, nothing for empty, else the one value. */
export const listOf = (value: Value | undefined): ReadonlyArray<string> =>
	isList(value) ? value : value === null || value === undefined ? [] : [String(value)]

/** The key of an item's title, as a column, a sort key and an edit's key. */
export const TITLE = "title"

/** An item's value for a key: its title for `title`, else its `values` entry. */
export const readValue = (item: Item, key: string): Value =>
	key === TITLE ? item.title : (item.values[key] ?? null)

export const optionOf = (property: Property, value: string) =>
	property.options?.find((o) => o.value === value)

const dateOnly = /^\d{4}-\d{2}-\d{2}$/u

// building a formatter costs far more than using one: a calendar of thousands of records formats each date
const formatters = new Map<string, Intl.DateTimeFormat>()
const formatterFor = (
	locale: string | undefined,
	utc: boolean,
	options: Intl.DateTimeFormatOptions | undefined,
) => {
	const key = `${locale ?? ""}|${utc ? "UTC" : ""}|${options === undefined ? "" : JSON.stringify(options)}`
	let format = formatters.get(key)
	if (format === undefined) {
		if (formatters.size >= 200) {
			formatters.clear()
		}
		format = new Intl.DateTimeFormat(locale, {
			month: "short",
			day: "numeric",
			timeZone: utc ? "UTC" : undefined,
			...options,
		})
		formatters.set(key, format)
	}
	return format
}

/** Formats a date value with Intl; a date without a time is shown as that calendar day everywhere. */
export const formatDate = (
	value: string,
	locale: string | undefined,
	options?: Intl.DateTimeFormatOptions,
) => {
	const utc = dateOnly.test(value)
	const date = new Date(utc ? `${value}T00:00:00Z` : value)
	if (Number.isNaN(date.getTime())) {
		return value
	}
	// the year, when the date is not of this one and the words were not asked for: "Mar 4, 2020"
	const other = (utc ? date.getUTCFullYear() : date.getFullYear()) !== new Date().getFullYear()
	return formatterFor(locale, utc, options ?? (other ? { year: "numeric" } : undefined)).format(
		date,
	)
}

/** The kind a field's values behave as: a rollup or formula behaves as its result; the rest as themselves. */
export const valueKind = (property: Property): PropertyKind =>
	isComputedKind(property.kind) ? (property.result ?? "text") : property.kind

/** A short mark for each kind, as a column header or a field list shows it. */
export const kindGlyph: Record<PropertyKind, string> = {
	text: "Aa",
	number: "#",
	date: "◷",
	select: "◉",
	multiSelect: "☰",
	person: "@",
	checkbox: "☑",
	url: "↗",
	email: "✉",
	phone: "☏",
	rating: "★",
	attachment: "⎘",
	relation: "⇄",
	rollup: "Σ",
	formula: "ƒ",
}

/** Each kind's name, as a field editor offers it. */
export const kindLabel: Record<PropertyKind, string> = {
	text: "Text",
	number: "Number",
	date: "Date",
	select: "Select",
	multiSelect: "Multi-select",
	person: "Person",
	checkbox: "Checkbox",
	url: "URL",
	email: "Email",
	phone: "Phone",
	rating: "Rating",
	attachment: "Files",
	relation: "Relation",
	rollup: "Rollup",
	formula: "Formula",
}

/** A column's width by its field's kind, in pixels, until the view says otherwise. */
export const kindWidth: Record<PropertyKind, number> = {
	text: 220,
	number: 132,
	date: 130,
	select: 150,
	multiSelect: 200,
	person: 170,
	checkbox: 96,
	url: 200,
	email: 210,
	phone: 150,
	rating: 132,
	attachment: 200,
	relation: 200,
	rollup: 120,
	formula: 140,
}

/** A rating field's most stars. */
export const ratingMax = (property: Property) =>
	Math.max(1, Math.min(10, Math.round(property.max ?? 5)))

/** A file's name from its URL: the last path segment, decoded. */
export const fileName = (url: string) => {
	const path = url.split(/[?#]/u)[0] ?? url
	const last =
		path
			.split("/")
			.filter((part) => part !== "")
			.at(-1) ?? url
	try {
		return decodeURIComponent(last)
	} catch {
		return last
	}
}

/** A file's extension, upper case and short, as its chip's mark: "PDF", "PNG". */
export const fileExtension = (url: string) => {
	const name = fileName(url)
	const dot = name.lastIndexOf(".")
	return dot < 0 ? "FILE" : name.slice(dot + 1, dot + 5).toUpperCase()
}

/** A number in the field's format: "1,234", "12.5%", "$1,200.00". */
export const formatNumber = (property: Property, value: number, locale?: string): string => {
	const format = property.format
	const digits =
		format?.decimals === undefined
			? {}
			: { minimumFractionDigits: format.decimals, maximumFractionDigits: format.decimals }
	try {
		switch (format?.style) {
			case "integer":
				return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)
			case "percent":
				return new Intl.NumberFormat(locale, {
					style: "percent",
					maximumFractionDigits: 1,
					...digits,
				}).format(value)
			case "currency":
				return new Intl.NumberFormat(locale, {
					style: "currency",
					currency: format.currency ?? "USD",
					...digits,
				}).format(value)
			default:
				return new Intl.NumberFormat(locale, digits).format(value)
		}
	} catch {
		return String(value)
	}
}

/** A phone number as dialled: digits and a leading plus, for a tel: link. */
export const dialable = (phone: string) => phone.replaceAll(/[^\d+]/gu, "")

/** A value as plain text, for screen readers, titles and agents. */
export const formatValue = (
	property: Property,
	value: Value | undefined,
	locale?: string,
): string => {
	if (isComputedKind(property.kind) && property.error !== undefined) {
		return `Error: ${property.error}`
	}
	if (isEmpty(value)) {
		return property.empty ?? ""
	}
	switch (valueKind(property)) {
		case "select":
		case "person":
			return optionOf(property, String(value))?.label ?? String(value)
		case "multiSelect":
		case "relation":
			return listOf(value)
				.map((v) => optionOf(property, v)?.label ?? v)
				.join(", ")
		case "attachment":
			return listOf(value).map(fileName).join(", ")
		case "checkbox":
			return value === true ? "Yes" : "No"
		case "number":
			return typeof value === "number" ? formatNumber(property, value, locale) : String(value)
		case "rating":
			return typeof value === "number" ? `${value} of ${ratingMax(property)}` : String(value)
		case "date":
			return formatDate(String(value), locale)
		default:
			return String(value)
	}
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const PHONE = /^\+?[\d\s().-]{5,}$/u

/** Checks a value an agent or a person sent against the property's kind and choices. */
export const invalidValue = (property: Property, value: Value): string | undefined => {
	if (isComputedKind(property.kind)) {
		return `${property.label} is computed; it can't be set.`
	}
	if (value === null) {
		return undefined
	}
	const known = (v: string) =>
		property.options === undefined || property.options.some((o) => o.value === v)
	switch (property.kind) {
		case "select":
		case "person":
			return typeof value === "string" && known(value)
				? undefined
				: `${String(value)} isn't a choice for ${property.label}.`
		case "multiSelect":
			return isList(value) && value.every(known)
				? undefined
				: `${property.label} takes a list of its choices.`
		case "relation":
			if (!isList(value) || (property.searched !== true && !value.every(known))) {
				return `${property.label} takes a list of record ids it can link.`
			}
			return property.relation?.multiple === false && value.length > 1
				? `${property.label} links one record.`
				: undefined
		case "attachment":
			return isList(value) && value.every((v) => v.trim() !== "")
				? undefined
				: `${property.label} takes a list of file URLs.`
		case "checkbox":
			return typeof value === "boolean" ? undefined : `${property.label} is true or false.`
		case "number":
			return typeof value === "number" && Number.isFinite(value)
				? undefined
				: `${property.label} is a number.`
		case "rating":
			return typeof value === "number" &&
				Number.isInteger(value) &&
				value >= 0 &&
				value <= ratingMax(property)
				? undefined
				: `${property.label} is a whole number from 0 to ${ratingMax(property)}.`
		case "date":
			return typeof value === "string" && !Number.isNaN(new Date(value).getTime())
				? undefined
				: `${property.label} is an ISO date, such as 2026-01-31.`
		case "email":
			return typeof value === "string" && EMAIL.test(value)
				? undefined
				: `${property.label} is an email address.`
		case "phone":
			return typeof value === "string" && PHONE.test(value)
				? undefined
				: `${property.label} is a phone number.`
		default:
			return typeof value === "string" ? undefined : `${property.label} is text.`
	}
}

/** Reads what a native control holds back into a value of the property's kind. */
export const parseInput = (property: Property, text: string): Value => {
	const trimmed = text.trim()
	if (trimmed === "") {
		return property.kind === "attachment" ? [] : null
	}
	switch (property.kind) {
		case "number":
		case "rating": {
			const n = Number(
				property.format?.style === "percent"
					? trimmed.replace(/%$/u, "")
					: trimmed.replaceAll(/[,\s]/gu, ""),
			)
			if (!Number.isFinite(n)) {
				return trimmed
			}
			return property.format?.style === "percent" && trimmed.endsWith("%") ? n / 100 : n
		}
		case "attachment":
			return trimmed.split(/[\s,]+/u).filter((part) => part !== "")
		case "text":
			return text
		default:
			return trimmed
	}
}

/** What a native input shows for a value. */
export const inputText = (value: Value | undefined) =>
	value === null || value === undefined || typeof value === "boolean"
		? ""
		: isList(value)
			? value.join(" ")
			: String(value)

/**
 * How a person changes a field in place: a menu of choices (select, person, multi-select,
 * relation, rating), a text input, a toggle (checkbox), or nothing (rollup, formula).
 */
export const editorOf = (property: Property): "menu" | "input" | "toggle" | "none" => {
	switch (property.kind) {
		case "select":
		case "person":
		case "multiSelect":
		case "relation":
		case "rating":
			return "menu"
		case "checkbox":
			return "toggle"
		case "rollup":
		case "formula":
			return "none"
		default:
			return "input"
	}
}

/** Whether a menu of this field picks several choices (it stays open between picks). */
export const picksMany = (property: Property) =>
	property.kind === "multiSelect" ||
	(property.kind === "relation" && property.relation?.multiple !== false)

/**
 * One pick applied to several records, as the edits it takes: a choice sets every record; a choice in a
 * field that holds several goes on every record, or comes off every record when they all hold it.
 * Records the pick wouldn't change are left out.
 */
export const pickForAll = (
	items: ReadonlyArray<Item>,
	property: Property,
	value: string | null,
): ReadonlyArray<{ readonly item: string; readonly value: Value }> => {
	const listOf = (item: Item) => {
		const current = item.values[property.key]
		return Array.isArray(current) ? current : []
	}
	if (picksMany(property)) {
		if (value === null) {
			return items.flatMap((item) =>
				listOf(item).length === 0 ? [] : [{ item: item.id, value: [] }],
			)
		}
		const adding = !items.every((item) => listOf(item).includes(value))
		return items.flatMap((item) => {
			const list = listOf(item)
			if (adding === list.includes(value)) {
				return []
			}
			return [{ item: item.id, value: adding ? [...list, value] : list.filter((v) => v !== value) }]
		})
	}
	return items.flatMap((item) =>
		sameValue(item.values[property.key], value) ? [] : [{ item: item.id, value }],
	)
}

/** The input type for a field edited as text. */
export const inputType = (property: Property) => {
	switch (property.kind) {
		case "date":
			return "date"
		case "url":
			return "url"
		case "email":
			return "email"
		case "phone":
			return "tel"
		default:
			return "text"
	}
}

/**
 * The choices a menu offers for a field: its options, or a rating's star counts. One no longer
 * offered (an archived label, a former member) is still listed while the record holds it (`held`),
 * so it can be taken off.
 */
export const choicesOf = (
	property: Property,
	held: ReadonlyArray<string> = [],
): ReadonlyArray<PropertyOption> =>
	property.kind === "rating"
		? Array.from({ length: ratingMax(property) + 1 }, (_, n) => ({
				value: String(n),
				label: n === 0 ? "No rating" : `${"★".repeat(n)}${"☆".repeat(ratingMax(property) - n)}`,
			}))
		: (property.options ?? []).filter(
				(option) => option.offered !== false || held.includes(option.value),
			)

/** A menu's picked value as the field's value: a rating's number, or the choice itself. */
export const choiceValue = (property: Property, choice: string): Value =>
	property.kind === "rating" ? Number(choice) : choice

/** Why nobody can edit a field here, or undefined: its `readOnly`, or that it's computed. */
export const fieldLocked = (property: Property): string | undefined =>
	property.readOnly ??
	(property.kind === "formula"
		? `${property.label} is a formula.`
		: property.kind === "rollup"
			? `${property.label} is a rollup.`
			: undefined)

// --- order and groups ----------------------------------------------------------------------------

// each choice's place in its list, found once per list: a sort compares thousands of records
const ranks = new WeakMap<ReadonlyArray<{ readonly value: string }>, ReadonlyMap<unknown, number>>()
const rankOf = (options: ReadonlyArray<{ readonly value: string }>) => {
	const known = ranks.get(options)
	if (known !== undefined) {
		return known
	}
	const made = new Map<unknown, number>()
	options.forEach((o, i) => {
		if (!made.has(o.value)) {
			made.set(o.value, i)
		}
	})
	ranks.set(options, made)
	return made
}

const rank = (property: Property, value: Value | undefined): number => {
	if (property.options === undefined || isEmpty(value)) {
		return Number.MAX_SAFE_INTEGER
	}
	const first = isList(value) ? value[0] : value
	return rankOf(property.options).get(first) ?? Number.MAX_SAFE_INTEGER - 1
}

/** Orders two values the way a person expects: choices in their order, text by the locale, empty last. */
export const compareValues = (
	property: Property,
	a: Value | undefined,
	b: Value | undefined,
	collator: Intl.Collator,
) => {
	const ea = isEmpty(a)
	const eb = isEmpty(b)
	if (ea || eb) {
		return ea === eb ? 0 : ea ? 1 : -1
	}
	switch (valueKind(property)) {
		case "select":
		case "multiSelect":
			return rank(property, a) - rank(property, b)
		case "person":
		case "relation":
			// linked records by their titles, then by how many
			return (
				collator.compare(formatValue(property, a), formatValue(property, b)) ||
				(isList(a) ? a.length : 1) - (isList(b) ? b.length : 1)
			)
		case "attachment":
			return (isList(a) ? a.length : 1) - (isList(b) ? b.length : 1)
		case "number":
		case "rating":
			return Number(a) - Number(b)
		case "date":
			return new Date(String(a)).getTime() - new Date(String(b)).getTime()
		case "checkbox":
			return Number(a === true) - Number(b === true)
		default:
			return collator.compare(String(a), String(b))
	}
}

const titleProperty: Property = { key: TITLE, label: "Title", kind: "text" }

// a value as the number it sorts by, for the kinds that sort by one
const numberKey = (property: Property): ((value: Value) => number) | undefined => {
	switch (valueKind(property)) {
		case "select":
		case "multiSelect":
			return (value) => rank(property, value)
		case "number":
		case "rating":
			return (value) => Number(value)
		case "date":
			return (value) => new Date(String(value)).getTime()
		case "checkbox":
			return (value) => Number(value === true)
		case "attachment":
			return (value) => (isList(value) ? value.length : 1)
		default:
			return undefined
	}
}

/**
 * A sort by choices, numbers, dates and checkboxes, with no comparisons in script: each record's
 * place under every sort, and its index last, fold into one number, and the engine sorts those
 * numbers itself. Sorting 10,000 issues by priority called a comparator 140,000 times, 130-300 ms
 * on an Android phone. Undefined when a sort reads text, or the places don't fit in one number.
 */
const sortByNumbers = (
	items: ReadonlyArray<Item>,
	sorts: ReadonlyArray<{
		readonly property: Property
		readonly key: string
		readonly sign: number
	}>,
): ReadonlyArray<Item> | undefined => {
	const n = items.length
	const keys = sorts.map((s) => numberKey(s.property))
	if (n < 2 || keys.some((k) => k === undefined)) {
		return undefined
	}
	// a record's number: its place under each sort, then its index
	const at = Float64Array.from(items, (_, i) => i)
	let radix = n
	for (let si = sorts.length - 1; si >= 0; si--) {
		const { key, sign } = sorts[si]!
		const toNumber = keys[si]!
		// each record's number, then its place among the distinct ones: empty last either way
		const numbers = new Float64Array(n)
		const empty = new Uint8Array(n)
		const places = new Map<number, number>()
		for (let i = 0; i < n; i++) {
			const value = readValue(items[i]!, key)
			if (isEmpty(value)) {
				empty[i] = 1
				continue
			}
			const x = toNumber(value)
			if (Number.isNaN(x)) {
				return undefined
			}
			numbers[i] = x
			places.set(x, 0)
		}
		const distinct = Float64Array.from(places.keys()).sort()
		const d = distinct.length
		for (let j = 0; j < d; j++) {
			places.set(distinct[j]!, sign > 0 ? j : d - 1 - j)
		}
		// this sort's place sits above the later sorts' and the index
		const base = radix
		radix *= d + 1
		if (radix > Number.MAX_SAFE_INTEGER) {
			return undefined
		}
		for (let i = 0; i < n; i++) {
			at[i] = at[i]! + (empty[i] === 1 ? d : places.get(numbers[i]!)!) * base
		}
	}
	return Array.from(at.sort(), (x) => items[x % n]!)
}

/** The items in `sort` order (stable); without a sort, as the app gave them. */
export const sortItems = (
	items: ReadonlyArray<Item>,
	properties: ReadonlyArray<Property>,
	sort: Sort | ReadonlyArray<Sort> | null | undefined,
	locale: string | undefined,
): ReadonlyArray<Item> => {
	const sorts = (sort === null || sort === undefined ? [] : "key" in sort ? [sort] : sort).flatMap(
		(s) => {
			const property = s.key === TITLE ? titleProperty : properties.find((p) => p.key === s.key)
			return property === undefined
				? []
				: [{ property, key: s.key, sign: s.direction === "asc" ? 1 : -1 }]
		},
	)
	if (sorts.length === 0) {
		return items
	}
	const fast = sortByNumbers(items, sorts)
	if (fast !== undefined) {
		return fast
	}
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" })
	// each record's values are read once, not again for every comparison
	const order = (x: ReadonlyArray<Value>, y: ReadonlyArray<Value>) => {
		for (let i = 0; i < sorts.length; i++) {
			const s = sorts[i]!
			const d = compareValues(s.property, x[i], y[i], collator)
			// empty values stay last in either direction
			if (d !== 0) {
				return isEmpty(x[i]) || isEmpty(y[i]) ? d : s.sign * d
			}
		}
		return 0
	}
	return items
		.map((item, index) => ({ item, index, values: sorts.map((s) => readValue(item, s.key)) }))
		.sort((x, y) => order(x.values, y.values) || x.index - y.index)
		.map((x) => x.item)
}

/**
 * What a record dropped among others sorted by a choice (priority) takes so the sort keeps it there:
 * the leading sort field, moved just enough to sit between its new neighbours. `others` are the
 * records around it in the order shown, without it; `before` the one it lands above (null for the
 * end). Empty when it already fits, or the field isn't a choice a person sets.
 */
export const sortedDropValues = (
	others: ReadonlyArray<Item>,
	properties: ReadonlyArray<Property>,
	sort: ReadonlyArray<Sort> | null | undefined,
	item: Item,
	before: string | null,
	locale?: string,
): Readonly<Record<string, Value>> => {
	const lead = sort?.[0]
	const property = lead === undefined ? undefined : properties.find((p) => p.key === lead.key)
	if (
		lead === undefined ||
		property === undefined ||
		property.readOnly !== undefined ||
		valueKind(property) !== "select"
	) {
		return {}
	}
	const at = before === null ? others.length : others.findIndex((i) => i.id === before)
	if (at < 0) {
		return {}
	}
	const above = others[at - 1]
	const below = others[at]
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" })
	const sign = lead.direction === "asc" ? 1 : -1
	const own = readValue(item, lead.key)
	const order = (a: Value | undefined, b: Value | undefined) => {
		const d = compareValues(property, a, b, collator)
		return isEmpty(a) || isEmpty(b) ? d : sign * d
	}
	if (above !== undefined && order(own, readValue(above, lead.key)) < 0) {
		return { [lead.key]: readValue(above, lead.key) }
	}
	if (below !== undefined && order(own, readValue(below, lead.key)) > 0) {
		return { [lead.key]: readValue(below, lead.key) }
	}
	return {}
}

export interface Group {
	/** the group's value: an option's value, "" for empty, "true"/"false" for a checkbox */
	readonly value: string
	readonly label: string
	readonly glyph?: Glyph
	readonly items: ReadonlyArray<Item>
}

/** The group an item falls in: a multi-select groups by its first choice. */
export const groupValue = (value: Value | undefined): string =>
	isEmpty(value) ? "" : isList(value) ? (value[0] ?? "") : String(value)

/**
 * Items in groups by one property. Choices come in their own order and every choice gets a group,
 * even an empty one, when `all` is set (a board's columns); otherwise only groups with items.
 */
export const groupItems = (
	items: ReadonlyArray<Item>,
	property: Property,
	options: { readonly all?: boolean; readonly locale?: string | undefined },
): ReadonlyArray<Group> => {
	const buckets = new Map<string, Array<Item>>()
	for (const item of items) {
		const key = groupValue(item.values[property.key])
		const bucket = buckets.get(key)
		if (bucket === undefined) {
			buckets.set(key, [item])
		} else {
			bucket.push(item)
		}
	}
	const empty = property.empty ?? `No ${property.label.toLowerCase()}`
	const groups: Array<Group> = []
	const seen = new Set<string>()
	const choices = property.options ?? []
	const named = property.groupOrder ?? []
	const ordered = [
		...named.flatMap((value) => choices.filter((option) => option.value === value)),
		...choices.filter((option) => !named.includes(option.value)),
	]
	for (const option of ordered) {
		seen.add(option.value)
		const bucket = buckets.get(option.value)
		if (bucket === undefined && options.all !== true) {
			continue
		}
		const group = { value: option.value, label: option.label, items: bucket ?? [] }
		groups.push(option.glyph === undefined ? group : { ...group, glyph: option.glyph })
	}
	const rest = [...buckets.keys()].filter((k) => !seen.has(k) && k !== "")
	const collator = new Intl.Collator(options.locale, { numeric: true })
	for (const key of rest.sort((a, b) => collator.compare(a, b))) {
		groups.push({
			value: key,
			label:
				property.kind === "checkbox"
					? key === "true"
						? property.label
						: `Not ${property.label.toLowerCase()}`
					: key,
			items: buckets.get(key)!,
		})
	}
	const none = buckets.get("")
	if (none !== undefined || (options.all === true && property.kind !== "checkbox")) {
		groups.push({ value: "", label: empty, items: none ?? [] })
	}
	return groups
}

// --- requests ------------------------------------------------------------------------------------

export type Shown =
	| { readonly _tag: "Settled" }
	| { readonly _tag: "Pending"; readonly value: Value; readonly request: string }
	| { readonly _tag: "Refused"; readonly message: string; readonly request: string }

/** What a cell shows given the edits waiting on it: the asked-for value, a refusal, or the app's value. */
export const shownEdit = (
	pending: ReadonlyArray<Edit>,
	outcomes: ReadonlyArray<Outcome> | undefined,
	item: Item | undefined,
	key: string,
): Shown => {
	for (let i = pending.length - 1; i >= 0; i--) {
		const edit = pending[i]!
		if (edit.item !== item?.id || edit.key !== key) {
			continue
		}
		const outcome = outcomes?.find((o) => o.request === edit.request)
		if (outcome?._tag === "Accepted") {
			return { _tag: "Settled" }
		}
		if (outcome?._tag === "Refused") {
			return { _tag: "Refused", message: outcome.reason, request: edit.request }
		}
		if (item !== undefined && sameValue(readValue(item, key), edit.value)) {
			return { _tag: "Settled" }
		}
		return { _tag: "Pending", value: edit.value, request: edit.request }
	}
	return { _tag: "Settled" }
}

/**
 * Drops the edits that have settled, the refusals the person dismissed, and any edit an item no
 * longer exists for. Keeps the newest 50, so the Model stays small however long a page is open.
 */
export const prunePending = (
	pending: ReadonlyArray<Edit>,
	items: ReadonlyArray<Item>,
	outcomes: ReadonlyArray<Outcome> | undefined,
	dismissed: ReadonlyArray<string>,
): ReadonlyArray<Edit> => {
	const byId = new Map(items.map((i) => [i.id, i]))
	const kept = pending.filter((edit, index) => {
		if (dismissed.includes(edit.request)) {
			return false
		}
		const item = byId.get(edit.item)
		if (item === undefined) {
			return false
		}
		// a later edit of the same cell replaces this one
		if (pending.slice(index + 1).some((e) => e.item === edit.item && e.key === edit.key)) {
			return false
		}
		return shownEdit([edit], outcomes, item, edit.key)._tag !== "Settled"
	})
	return kept.slice(-50)
}

/** The refusals to show: one per cell, newest last. */
export const refusals = (
	pending: ReadonlyArray<Edit>,
	items: ReadonlyArray<Item>,
	outcomes: ReadonlyArray<Outcome> | undefined,
): ReadonlyArray<{
	readonly item: string
	readonly key: string
	readonly message: string
	readonly request: string
}> => {
	const byId = new Map(items.map((i) => [i.id, i]))
	return pending.flatMap((edit) => {
		const shown = shownEdit(pending, outcomes, byId.get(edit.item), edit.key)
		return shown._tag === "Refused" && shown.request === edit.request
			? [{ item: edit.item, key: edit.key, message: shown.message, request: edit.request }]
			: []
	})
}

// --- filtering ----------------------------------------------------------------------------------

export const takesValue = (op: FilterOperator) => op !== "isEmpty" && op !== "isNotEmpty"

/** A condition still waiting for its value; it filters nothing yet. */
export const incomplete = (condition: Condition) =>
	takesValue(condition.op) && isEmpty(condition.value)

const day = (value: Value) => (typeof value === "string" ? value.slice(0, 10) : "")

const holds = (property: Property, condition: Condition, value: Value): boolean => {
	const { op } = condition
	const wanted = condition.value
	if (op === "isEmpty") {
		return isEmpty(value)
	}
	if (op === "isNotEmpty") {
		return !isEmpty(value)
	}
	switch (valueKind(property)) {
		case "attachment": {
			const names = (Array.isArray(value) ? value : []).map((url) => fileName(url).toLowerCase())
			const needle = String(wanted ?? "").toLowerCase()
			const found = names.some((name) => name.includes(needle))
			return op === "notContains" ? !found : found
		}
		case "text":
		case "url":
		case "email":
		case "phone":
		case "rollup":
		case "formula": {
			const text = String(value ?? "").toLowerCase()
			const needle = String(wanted ?? "").toLowerCase()
			return op === "contains"
				? text.includes(needle)
				: op === "notContains"
					? !text.includes(needle)
					: op === "is"
						? text === needle
						: text !== needle
		}
		case "number":
		case "rating": {
			if (typeof value !== "number" || typeof wanted !== "number") {
				return op === "isNot"
			}
			return op === "is"
				? value === wanted
				: op === "isNot"
					? value !== wanted
					: op === "gt"
						? value > wanted
						: op === "lt"
							? value < wanted
							: op === "gte"
								? value >= wanted
								: value <= wanted
		}
		case "date": {
			const a = day(value)
			const b = day(wanted)
			if (a === "") {
				return false
			}
			return op === "is" ? a === b : op === "before" ? a < b : a > b
		}
		case "select":
		case "person": {
			const choices = Array.isArray(wanted) ? wanted : [String(wanted)]
			const inside = typeof value === "string" && choices.includes(value)
			return op === "isNot" ? !inside : inside
		}
		case "multiSelect":
		case "relation": {
			const have = Array.isArray(value) ? value : []
			const choices = Array.isArray(wanted) ? wanted : []
			return op === "hasAll"
				? choices.every((c) => have.includes(c))
				: op === "hasNone"
					? !choices.some((c) => have.includes(c))
					: choices.some((c) => have.includes(c))
		}
		case "checkbox":
			return (value === true) === (wanted === true)
	}
}

/** Whether an item passes a filter. Unknown properties and conditions without a value pass. */
export const matches = (
	item: Item,
	filter: Filter,
	properties: ReadonlyArray<Property>,
): boolean => {
	/** each condition that can test something, as true or false; the rest are left out */
	const tested = (conditions: ReadonlyArray<Condition>) =>
		conditions.flatMap((condition) => {
			const property =
				condition.key === "title"
					? ({ key: "title", label: "Title", kind: "text" } satisfies Property)
					: properties.find((p) => p.key === condition.key)
			return property === undefined || incomplete(condition)
				? []
				: [holds(property, condition, readValue(item, condition.key))]
		})
	const fold = (results: ReadonlyArray<boolean>, match: Filter["match"]) =>
		match === "all" ? results.every(Boolean) : results.some(Boolean)
	const results = [
		...tested(filter.conditions),
		// a group counts as one condition; a group with nothing to test is left out like an empty condition
		...(filter.groups ?? []).flatMap((group) => {
			const inner = tested(group.conditions)
			return inner.length === 0 ? [] : [fold(inner, group.match)]
		}),
	]
	if (results.length === 0) {
		return true
	}
	return fold(results, filter.match)
}

/** Whether a filter has nothing in it: no conditions and no groups with conditions. */
export const isEmptyFilter = (filter: Filter) =>
	filter.conditions.length === 0 && (filter.groups ?? []).every((g) => g.conditions.length === 0)

/** Every condition in a filter, those in its groups included. */
export const allConditions = (filter: Filter): ReadonlyArray<Condition> => [
	...filter.conditions,
	...(filter.groups ?? []).flatMap((g) => g.conditions),
]

/** The items that pass a filter, in their order. */
export const filterItems = (
	items: ReadonlyArray<Item>,
	filter: Filter,
	properties: ReadonlyArray<Property>,
) => (isEmptyFilter(filter) ? items : items.filter((item) => matches(item, filter, properties)))

/** A record's name in a sentence: "ENG-12 Export drops the last row". */
export const recordName = (item: Item | undefined) =>
	item === undefined
		? "A record"
		: item.prefix === undefined
			? item.title
			: `${item.prefix} ${item.title}`
