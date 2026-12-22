import { CHECKED, choicesIn } from "./DataTables.ts"
import type { Cells, CellValue, LinkPlace, TableField } from "./DataTables.ts"
import { filterFits } from "./TableFilters.ts"
import type { KeptFilter, ViewFilter } from "./TableFilters.ts"
import type { SortBy } from "./TableViews.ts"

// Which of a table's rows are asked for, and in what order. What each kind of column can be asked is
// TableFilters.ts's; whether a row answers it, and which of two rows comes first, are here alone, so
// everyone who asks the same of the same rows is given the same ones in the same order.

/** A row as far as it can be asked about. */
export interface RowAsked {
	readonly id: string
	readonly createdAt: number
	readonly cells: Cells
	readonly links: ReadonlyArray<LinkPlace>
}

/** What a cell that points at someone or something is called: what rows are sorted by there. */
export interface Called {
	readonly person: (email: string) => string
	/** what issue keys begin with here: KIR */
	readonly prefix: string
}

type LinkValue = Extract<CellValue, { readonly type: string }>

/** What each kind of record is called where its name isn't read. */
const CALLED: Readonly<Record<LinkValue["type"], string>> = {
	issue: "An issue",
	project: "A project",
	doc: "A doc",
	row: "A row",
	table: "A table",
}

/** A link in words: an issue by its key and title, anything else by its title, or that it is gone. */
export const linkSaid = (
	link: LinkValue,
	places: ReadonlyArray<LinkPlace>,
	prefix: string,
): string => {
	const place = places.find((each) => each.type === link.type && each.id === link.id)
	if (place === undefined) {
		return CALLED[link.type]
	}
	if (place.title === null) {
		return `${CALLED[link.type]} that is gone`
	}
	const title = place.title.trim() === "" ? "Untitled" : place.title
	return place.number === null ? title : `${prefix}-${place.number} ${title}`
}

const isEmptyCell = (value: CellValue | undefined) =>
	value === undefined || value === null || value === ""

/** Whether one cell answers one filter that its column's kind can be asked (`filterFits`). */
const answers = (field: TableField, value: CellValue | undefined, filter: ViewFilter): boolean => {
	const { op, value: wanted } = filter
	if (op === "isEmpty" || op === "isNotEmpty") {
		// a checkbox is asked by whether it is checked
		const empty = field.kind === "checkbox" ? value !== CHECKED : isEmptyCell(value)
		return empty === (op === "isEmpty")
	}
	switch (field.kind) {
		case "text":
		case "url":
		case "email":
		case "phone": {
			const text = String(value ?? "").toLowerCase()
			const words = String(wanted ?? "").toLowerCase()
			return op === "contains"
				? text.includes(words)
				: op === "notContains"
					? !text.includes(words)
					: (text === words) === (op === "is")
		}
		case "number": {
			if (typeof value !== "number" || typeof wanted !== "number") {
				// a cell with no number is not that number, and is neither more nor less than it
				return op === "isNot"
			}
			return op === "is"
				? value === wanted
				: op === "isNot"
					? value !== wanted
					: op === "gt"
						? value > wanted
						: op === "gte"
							? value >= wanted
							: op === "lt"
								? value < wanted
								: value <= wanted
		}
		case "date": {
			if (typeof value !== "string" || typeof wanted !== "string" || value === "") {
				return false
			}
			// a day is written so that it reads in order
			return op === "is" ? value === wanted : op === "before" ? value < wanted : value > wanted
		}
		case "choice":
		case "status":
		case "person": {
			const names = typeof wanted === "object" && wanted !== null ? wanted : [String(wanted)]
			return (typeof value === "string" && names.includes(value)) === (op === "is")
		}
		case "multi": {
			const held = choicesIn(value)
			const names = typeof wanted === "object" && wanted !== null ? wanted : [String(wanted)]
			return op === "hasAll"
				? names.every((name) => held.includes(name))
				: names.some((name) => held.includes(name)) === (op === "hasAny")
		}
		// asked only whether there is one, or whether it is checked: above
		case "link":
		case "checkbox":
			return true
	}
}

/**
 * The test a row passes to be shown: every filter its table's live columns can be asked. One of a
 * column retired since, or asked in a way this build doesn't know, holds no row back.
 */
export const passesFilters = (
	fields: ReadonlyArray<TableField>,
	filters: ReadonlyArray<KeptFilter>,
): ((cells: Cells) => boolean) => {
	const asked = filters.flatMap((filter) => {
		const field = fields.find((each) => each.id === filter.field && !each.retired)
		return field !== undefined && filterFits(field.kind, filter) ? [{ field, filter }] : []
	})
	return (cells) => asked.every(({ field, filter }) => answers(field, cells[field.id], filter))
}

export interface RowPosition {
	readonly id: string
	readonly createdAt: number
	readonly values: ReadonlyArray<number | string | null>
}

/**
 * Which of two rows comes first: by each sort in turn, choices in their column's order, people and
 * links by what they are called, words as a person orders them, and empty last whichever way. Rows
 * alike in all of it stay in the order they were added, so no two rows ever tie and the order is the
 * same each time it is asked.
 */
export const rowOrdering = (
	fields: ReadonlyArray<TableField>,
	sort: ReadonlyArray<SortBy>,
	called: Called,
	locale?: string,
) => {
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" })
	const sorts = sort.flatMap(({ field: id, direction }) => {
		const field = fields.find((each) => each.id === id && !each.retired)
		return field === undefined
			? []
			: [
					{
						field,
						sign: direction === "asc" ? 1 : -1,
						places: new Map(field.choices.map((choice, at) => [choice.name, at])),
					},
				]
	})
	/** What a cell is put in order by: a number, words, or nothing. */
	const standing = (
		{ field, places }: (typeof sorts)[number],
		row: RowAsked,
	): number | string | null => {
		const value = row.cells[field.id]
		switch (field.kind) {
			case "checkbox":
				return value === CHECKED ? 1 : 0
			case "choice":
			case "status":
			case "multi": {
				const [first] = field.kind === "multi" ? choicesIn(value) : value === "" ? [] : [value]
				// one its column no longer offers comes after those it does
				return typeof first === "string" ? (places.get(first) ?? places.size) : null
			}
			case "person":
				return typeof value === "string" && value !== "" ? called.person(value) : null
			case "link":
				return typeof value === "object" && value !== null
					? linkSaid(value, row.links, called.prefix)
					: null
			case "text":
			case "number":
			case "date":
			case "url":
			case "email":
			case "phone":
				return value === undefined || value === "" || typeof value === "object" ? null : value
		}
	}
	// each row is read once, not again for every comparison
	const read = new WeakMap<RowAsked, RowPosition>()
	const position = (row: RowAsked): RowPosition => {
		const known = read.get(row) ?? {
			id: row.id,
			createdAt: row.createdAt,
			values: sorts.map((each) => standing(each, row)),
		}
		read.set(row, known)
		return known
	}
	const valid = (values: RowPosition["values"]) =>
		values.length === sorts.length &&
		sorts.every(({ field }, at) => {
			const value = values[at]
			if (field.kind === "checkbox") {
				return value === 0 || value === 1
			}
			if (value === null) {
				return true
			}
			switch (field.kind) {
				case "choice":
				case "status":
				case "multi":
					return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
				case "number":
					return typeof value === "number"
				default:
					return typeof value === "string"
			}
		})
	const compare = (a: RowPosition, b: RowPosition) => {
		const first = a.values
		const second = b.values
		for (const [at, { sign }] of sorts.entries()) {
			const [x, y] = [first[at] ?? null, second[at] ?? null]
			if (x === null || y === null) {
				if (x !== y) {
					return x === null ? 1 : -1
				}
				continue
			}
			const apart =
				typeof x === "number" && typeof y === "number"
					? x - y
					: collator.compare(String(x), String(y))
			if (apart !== 0) {
				return sign * apart
			}
		}
		return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	}
	return {
		position,
		valid,
		compare: (a: RowAsked, b: RowAsked) => compare(position(a), position(b)),
		after: (from: RowPosition, row: RowAsked) => compare(from, position(row)) < 0,
	}
}

export const rowOrder = (...args: Parameters<typeof rowOrdering>) => rowOrdering(...args).compare
