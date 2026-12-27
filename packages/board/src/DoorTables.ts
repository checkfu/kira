import { escapeMarkdown } from "./LinkAddress.ts"
import { digestOf } from "./TextDigest.ts"
import { Equal, Schema } from "effect"
import type { Board } from "./Board.ts"
import { CELL_TEXT, CHECKED, choicesCell, choicesIn, Link, linkedCell } from "./DataTables.ts"
import type {
	CellValue,
	Choice,
	DataRow,
	DataTable,
	FieldChange,
	TableField,
} from "./DataTables.ts"
import { tablesNamed } from "./DocLinks.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import type {
	Acts,
	CellsGiven,
	ColumnAsked,
	Done,
	DoorCall,
	RowsWanted,
	RowShown,
	TableHit,
	TableInFull,
	TableSummary,
	TableViewShown,
} from "./DoorSchemas.ts"
import { csvPage, ROWS_IN_A_SHEET, tableSheet } from "./Csv.ts"
import { ADDED_WITH } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { passesFilters, rowOrdering } from "./RowsAsked.ts"
import { isCalendarDay, onOneLineText } from "./Values.ts"
import { asksEmpty, FILTER_OPS, FILTER_TAKES, filterFits } from "./TableFilters.ts"
import type { ViewFilter } from "./TableFilters.ts"
import { columnsInView, FIRST_VIEW, titleFieldOf, viewName, viewTitle } from "./TableViews.ts"
import type { SortBy, TableView, ViewChange } from "./TableViews.ts"

// Tables as an agent connected over MCP reads and writes them: a table and a row by its id, a column
// by its name, and each cell as a plain value of its column's kind. What a value has to be is said
// with the column's name when it isn't that.

/** How many rows one read of a table answers, unless it asks for fewer or more. */
const ROWS_READ = 50
/** How many tables a search lists. */
const TABLES_FOUND = 20

/** The choices a status column starts with when none are given, as the page starts one. */
const STATUS_CHOICES: ReadonlyArray<Choice> = [
	{ name: "Not started", group: "todo" },
	{ name: "In progress", group: "doing" },
	{ name: "Done", group: "done" },
]

/**
 * Where a page of rows ended: the last row it held, as it stood then. The next page is what comes
 * after that row in the same order, so a row changed or archived in between moves no other.
 */
const Place = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.String,
		at: Schema.Int,
		version: Schema.Literal(2),
		query: Schema.String,
		values: Schema.Array(Schema.Union([Schema.String, Schema.Finite, Schema.Null])),
	}),
)
const readPlace = Schema.decodeUnknownOption(Place)
const placeText = Schema.encodeSync(Place)
const isLink = Schema.is(Link)
const isWords = Schema.is(Schema.Array(Schema.String))

/** Names as a sentence lists them. */
const named = (names: ReadonlyArray<string>) => names.join(", ")

/** Runs `work`, and says where in the call it was when it is refused: "Row 3: …". */
const within = <A>(where: string, work: () => A): A => {
	try {
		return work()
	} catch (error) {
		throw isRefused(error) ? refusal(error.tag, `${where}${error.message}`) : error
	}
}

/** What a column of this kind takes, for a refusal. */
const takes = (field: TableField): string => {
	const choices = named(field.choices.map((choice) => choice.name))
	switch (field.kind) {
		case "text":
			return `words, ${CELL_TEXT.toLocaleString("en")} characters at most`
		case "number":
			return "a number"
		case "date":
			return "a day, like 2026-12-31"
		case "checkbox":
			return "true or false"
		case "choice":
		case "status":
			return `one of its choices: ${choices}`
		case "multi":
			return `a list of its choices: ${choices}`
		case "person":
			return '"me", or the email or name of someone here'
		case "link":
			return 'an issue\'s key, like "KIR-12", or {"type": "issue", "project", "doc", "row" or "table", "id"} of something here'
		case "url":
			return "a web address, like https://example.com"
		case "email":
			return "an email address"
		case "phone":
			return "a phone number"
	}
}

const live = (table: DataTable) => table.fields.filter((field) => !field.retired)

/** A column's choices as it keeps them. A status's say where each stands in open work. */
const choicesFor = ({ name, kind, choices }: ColumnAsked): ReadonlyArray<Choice> => {
	const offers = kind === "choice" || kind === "status" || kind === "multi"
	if (!offers) {
		if (choices !== undefined && choices.length > 0) {
			throw refusal(
				"BadInput",
				`${name} is a ${kind} column: only a choice, status or multi column takes choices.`,
			)
		}
		return []
	}
	const given = (choices ?? []).map((choice) =>
		typeof choice === "string" ? { name: choice.trim() } : { ...choice, name: choice.name.trim() },
	)
	if (given.length === 0) {
		if (kind === "status") {
			return STATUS_CHOICES
		}
		throw refusal("BadInput", `${name} is a ${kind} column: give its choices.`)
	}
	const colored = (choice: (typeof given)[number]) =>
		"color" in choice && choice.color !== undefined ? { color: choice.color } : {}
	return kind !== "status"
		? given.map((choice) => ({ name: choice.name, ...colored(choice) }))
		: given.map((choice, at) => ({
				name: choice.name,
				...colored(choice),
				group:
					("group" in choice ? choice.group : undefined) ??
					(at === 0 ? "todo" : at === given.length - 1 ? "done" : "doing"),
			}))
}

/** A column asked for, as a table takes it. */
const columnOf = (id: string, asked: ColumnAsked) =>
	within(`Column ${asked.name}: `, () => ({
		id,
		name: asked.name.trim(),
		kind: asked.kind,
		choices: choicesFor(asked),
	}))

/** A column by its name as it is drawn, on one line and in any case, or by its id. No two live ones share a name. */
const findColumn = (table: DataTable, name: string): TableField => {
	const wanted = onOneLineText(name).toLowerCase()
	const columns = live(table)
	const found =
		columns.find((field) => onOneLineText(field.name).toLowerCase() === wanted) ??
		columns.find((field) => field.id === name)
	if (found === undefined) {
		// one taken away since an automation's step was saved is still said by its name
		const gone = table.fields.find((field) => field.id === name)?.name ?? name
		throw refusal(
			"BadInput",
			`${table.title} has no column "${gone}". Its columns: ${named(columns.map((field) => field.name))}.`,
		)
	}
	return found
}

/** What a row is called, for an answer: its first text cell. */
const calledRow = (table: DataTable, row: DataRow): string => {
	const name = titleFieldOf(table.fields)
	const value = name === undefined ? undefined : row.cells[name.id]
	return typeof value !== "string" || value.trim() === ""
		? "a row"
		: value.length > 80
			? `${value.slice(0, 79)}…`
			: value
}

/** The choices a column would have, one it has already keeping its colour and its group. */
const choicesAfter = (field: TableField, choices: NonNullable<ColumnAsked["choices"]>) =>
	choicesFor({ name: field.name, kind: field.kind, choices }).map((choice, at) => {
		const kept = field.choices.find((each) => each.name === choice.name)
		return typeof choices[at] === "string" && kept !== undefined ? kept : choice
	})

/** The choices a change of a column asks for: a list, or those it has without some. */
const choicesGiven = (
	field: TableField,
	{
		choices,
		without,
	}: Pick<(typeof Acts)["TableChangeColumn"]["input"]["Type"], "choices" | "without">,
) => {
	if (without === undefined) {
		return choices === undefined ? undefined : choicesAfter(field, choices)
	}
	if (choices !== undefined) {
		throw refusal("BadInput", "Give the whole list in choices, or those to take off in without.")
	}
	const unknown = without.filter((name) => !field.choices.some((choice) => choice.name === name))
	if (unknown.length > 0) {
		throw refusal("NotFound", `${field.name} has no choice ${named(unknown)}.`)
	}
	return field.choices.filter(({ name }) => !without.includes(name))
}

/** Runs one command's changes as one: their lines share its key, so one undo puts all back. */
const together = (
	board: Board,
	key: string,
	changes: ReadonlyArray<(key: string) => void>,
	nothing: string,
): void => {
	if (changes.length === 0) {
		throw refusal("BadInput", nothing)
	}
	// The first part that writes history gets the command's key for retries and undo.
	let written = false
	for (const [at, change] of changes.entries()) {
		written ||= at > 0 && board.ran(key) !== undefined
		change(written ? `${key}${ADDED_WITH}${at}` : key)
	}
}

const cells = (count: number) => `${count} ${count === 1 ? "cell" : "cells"}`

/** A view with its columns by name, as an agent would send it. */
const shownView = (
	columns: ReadonlyArray<TableField>,
	view: TableView,
	views: ReadonlyArray<TableView>,
): TableViewShown => {
	const nameOf = (id: string) => columns.find((field) => field.id === id)?.name
	const names = (ids: ReadonlyArray<string>) => ids.flatMap((id) => nameOf(id) ?? [])
	const filter = view.filters.flatMap(({ field, op, value }) => {
		const column = nameOf(field)
		return column === undefined ? [] : [{ column, op, value }]
	})
	const sort = view.sort.flatMap(({ field, direction }) => {
		const column = nameOf(field)
		return column === undefined ? [] : [{ column, direction }]
	})
	const group = view.group === null ? undefined : nameOf(view.group)
	const { shown, hidden } = columnsInView(columns, view)
	return {
		name: viewName(view, views),
		layout: view.layout,
		columns: shown.map((field) => field.name),
		...(hidden.length === 0 ? {} : { hidden: names(hidden) }),
		...(filter.length === 0 ? {} : { filter }),
		...(sort.length === 0 ? {} : { sort }),
		...(group === undefined ? {} : { group }),
	}
}

/** A table's view by its name, or its first with none given. */
const findView = (table: DataTable, name: string | undefined): TableView => {
	if (name === undefined) {
		return table.views[0]
	}
	const wanted = onOneLineText(name).toLowerCase()
	const found = table.views.filter(
		(view) =>
			view.id === name ||
			onOneLineText(viewTitle(view, table.views)).toLowerCase() === wanted ||
			onOneLineText(viewName(view, table.views)).toLowerCase() === wanted,
	)
	const [one] = found
	if (one === undefined || found.length > 1) {
		throw refusal(
			one === undefined ? "NotFound" : "BadInput",
			one === undefined
				? `${table.title} has no view "${name}". Its views: ${named(table.views.map((view) => viewName(view, table.views)))}.`
				: `${table.title} has ${found.length} views named ${name}. Choose a tab: ${named(found.map((view) => viewName(view, table.views)))}.`,
		)
	}
	return one
}

export const makeDoorTables = (board: Board, finders: DoorFinders) => {
	const { findDoc, findIssue, findProject, keyOf, personNamed } = finders

	const findTable = (id: string): DataTable => {
		const table = board.tables.get(id.trim())
		if (table === undefined) {
			throw refusal(
				"NotFound",
				"That isn't here. A table is named by its id: search finds tables by their names.",
			)
		}
		return table
	}
	const findRow = (id: string) => {
		const row = board.tables.row(id.trim())
		if (row === undefined) {
			throw refusal(
				"NotFound",
				"That isn't here. A row is named by its id: get with its table lists the rows.",
			)
		}
		return { row, table: findTable(row.table) }
	}
	/** A value an agent gave for a column, as its cell keeps it; refused with what the column takes. */
	const cellOf = (field: TableField, value: unknown, call: DoorCall): CellValue => {
		const wrong = () => refusal("BadInput", `${field.name} takes ${takes(field)}.`)
		if (value === null) {
			return null
		}
		switch (field.kind) {
			case "text": {
				if (typeof value !== "string" || value.length > CELL_TEXT) {
					throw wrong()
				}
				return value
			}
			case "number": {
				if (typeof value !== "number" || !Number.isFinite(value)) {
					throw wrong()
				}
				return value
			}
			case "date": {
				if (
					typeof value !== "string" ||
					!/^\d{4}-\d{2}-\d{2}$/u.test(value) ||
					!isCalendarDay(value)
				) {
					throw wrong()
				}
				return value
			}
			case "checkbox": {
				if (typeof value !== "boolean") {
					throw wrong()
				}
				return value ? CHECKED : null
			}
			case "choice":
			case "status": {
				if (typeof value !== "string" || !field.choices.some((choice) => choice.name === value)) {
					throw wrong()
				}
				return value
			}
			case "multi": {
				// The board checks membership against both offered names and the row's existing tags.
				if (!isWords(value) || value.some((name) => name === "" || name.includes("\n"))) {
					throw wrong()
				}
				return choicesCell(value)
			}
			case "url":
			case "email":
			case "phone": {
				const kept = typeof value === "string" ? linkedCell(field.kind, value) : undefined
				if (kept === undefined) {
					throw wrong()
				}
				return kept
			}
			case "person": {
				if (typeof value !== "string") {
					throw wrong()
				}
				return within(`${field.name} takes ${takes(field)}. `, () => personNamed(value, call))
			}
			case "link": {
				if (typeof value === "string") {
					return within(`${field.name} takes ${takes(field)}. `, () => ({
						type: "issue" as const,
						id: findIssue(value).id,
					}))
				}
				if (!isLink(value)) {
					throw wrong()
				}
				return { type: value.type, id: value.id }
			}
		}
	}
	/** Cells by column name, as the board keeps them: by the column's id. */
	const cellsOf = (
		table: DataTable,
		given: CellsGiven,
		call: DoorCall,
	): { readonly [field: string]: CellValue } => {
		const cells = Object.entries(given).map(([name, value]) => {
			const field = findColumn(table, name)
			return [field.id, cellOf(field, value, call)] as const
		})
		// a column named twice, by its name and by its id or in two cases, is one that can't be both
		if (new Set(cells.map(([id]) => id)).size !== cells.length) {
			throw refusal("BadInput", "One column is named twice. Give each once.")
		}
		return Object.fromEntries(cells)
	}

	/** A cell as an agent reads it: what it would send to write the same. */
	const shownCell = (field: TableField, row: DataRow): RowShown["cells"][string] => {
		const value = row.cells[field.id]
		if (field.kind === "checkbox") {
			return value === CHECKED
		}
		if (value === undefined || value === null) {
			return null
		}
		if (field.kind === "multi") {
			return choicesIn(value)
		}
		if (typeof value === "object") {
			const place = row.links.find((each) => each.type === value.type && each.id === value.id)
			const number = place?.number ?? null
			return {
				type: value.type,
				id: value.type === "issue" && number !== null ? keyOf(number) : value.id,
				title: place?.title ?? null,
			}
		}
		return value
	}
	const shownRow = (
		columns: ReadonlyArray<TableField>,
		row: DataRow,
		outside: ReadonlySet<string>,
		call: DoorCall,
	): RowShown => ({
		id: row.id,
		url: call.link(`/row/${row.id}`),
		cells: Object.fromEntries(
			columns.flatMap((field) => {
				const value = shownCell(field, row)
				return value === null ||
					(typeof value === "object" && "length" in value && value.length === 0)
					? []
					: [[field.name, value] as const]
			}),
		),
		...(outside.has(row.id) ? { outside: true as const } : {}),
	})

	const outsideOf = (table: DataTable) => {
		const fields = board.outside("table", table.id).filter((field) => field !== "archived")
		return fields.length === 0 ? {} : { outside: fields }
	}
	const summaryOf = (table: DataTable, call: DoorCall): TableSummary => ({
		id: table.id,
		title: table.title,
		project: table.project === null ? null : (board.projects.get(table.project)?.title ?? null),
		doc: table.home?.startsWith("doc:") === true ? table.home.slice("doc:".length) : null,
		archived: table.archived,
		url: call.link(`/table/${table.id}`),
		columns: live(table).map((field) => ({
			id: field.id,
			name: field.name,
			kind: field.kind,
			...(field.choices.length === 0
				? {}
				: { choices: field.choices.map((choice) => choice.name) }),
		})),
		...outsideOf(table),
	})

	/** One filter an agent asked, as a view would keep it; refused when its column can't be asked that. */
	const filterOf = (
		table: DataTable,
		{ column, op, value }: NonNullable<RowsWanted["filter"]>[number],
		at: number,
		call: DoorCall,
	): ViewFilter => {
		const field = findColumn(table, column)
		const ops = FILTER_OPS[field.kind]
		if (!ops.includes(op)) {
			throw refusal("BadInput", `${field.name} is asked one of: ${named(ops)}.`)
		}
		const compared = (): ViewFilter["value"] => {
			if (asksEmpty(op) || FILTER_TAKES[field.kind] !== "choices") {
				return value ?? null
			}
			// one choice or several: a row passes with any of them, unless the filter says all
			const asked = typeof value === "string" ? [value] : value
			if (!isWords(asked) || asked.length === 0) {
				return null
			}
			if (field.kind === "person") {
				return asked.map((who) => personNamed(who, call))
			}
			if (asked.every((name) => field.choices.some((choice) => choice.name === name))) {
				return asked
			}
			// A view can still ask about a choice the column no longer offers.
			const saved = table.views.some((view) =>
				view.filters.some(
					(filter) =>
						filter.field === field.id && filter.op === op && Equal.equals(filter.value, asked),
				),
			)
			return saved ? asked : null
		}
		const asked = { id: `asked${at}`, field: field.id, op, value: compared() }
		const fits =
			filterFits(field.kind, asked) &&
			(field.kind !== "date" || asksEmpty(op) || isCalendarDay(String(asked.value)))
		if (!fits) {
			throw refusal(
				"BadInput",
				asksEmpty(op)
					? `${field.name} ${op} takes no value.`
					: FILTER_TAKES[field.kind] === "choices"
						? `${field.name} ${op} takes ${field.kind === "person" ? takes(field) : `one or a list of its choices: ${named(field.choices.map((choice) => choice.name))}`}.`
						: `${field.name} ${op} takes ${FILTER_TAKES[field.kind] === "words" ? "words, 200 characters at most" : takes(field)}.`,
			)
		}
		return asked
	}

	/** Every live row of a table, in the order they were added. */
	const allRows = (table: DataTable, start: string | null = null): ReadonlyArray<DataRow> => {
		const all: Array<DataRow> = []
		let after: string | null = start
		do {
			const page: ReturnType<typeof board.tables.rows> = board.tables.rows(table.id, {
				take: 500,
				...(after === null ? {} : { after }),
			})
			all.push(...page.rows)
			after = page.next
		} while (after !== null)
		return all
	}

	/** A table with its rows: those that pass every filter, in the order asked, a page at a time. */
	const read = (id: string, wanted: RowsWanted, call: DoorCall): TableInFull => {
		const table = findTable(id)
		const columns = live(table)
		const filters = (wanted.filter ?? []).map((each, at) => filterOf(table, each, at, call))
		const sort = (wanted.sort ?? []).map(({ column, direction = "asc" }) => {
			const field = findColumn(table, column)
			// A cursor's numeric choice positions only mean the same thing in the same order.
			const choices = field.choices.length === 0 ? undefined : field.choices.map(({ name }) => name)
			return { field: field.id, direction, choices }
		})
		const take = wanted.limit ?? (wanted.format === "csv" ? ROWS_IN_A_SHEET : ROWS_READ)
		// Only the first CSV page carries a header. Every later page must fit those columns.
		const source =
			wanted.format === "csv"
				? { table: table.id, csv: columns.map(({ id, name }) => [id, name]) }
				: table.id
		const query = digestOf(JSON.stringify([source, filters, sort]))
		const placed = wanted.after === undefined ? undefined : readPlace(wanted.after)
		if (
			placed !== undefined &&
			(placed._tag === "None" ||
				placed.value.query !== query ||
				placed.value.values.length !== sort.length)
		) {
			throw refusal(
				"BadInput",
				"The cursor no longer matches this table, filter, sort or format. Leave it out to restart at the first page.",
			)
		}
		const from = placed?.value
		const { shown, total, more, values } = (() => {
			if (sort.length === 0) {
				const after = from === undefined ? null : `${from.at}:${from.id}`
				if (filters.length === 0) {
					const page = board.tables.rows(table.id, { take, ...(after === null ? {} : { after }) })
					return {
						shown: page.rows,
						total: page.total ?? table.rows,
						values: [],
						more: page.next !== null,
					}
				}
				const passes = passesFilters(table.fields, filters)
				const matching = allRows(table).filter((row) => passes(row.cells))
				const boundary =
					from === undefined
						? -1
						: matching.findIndex((row) => row.id === from.id && row.createdAt === from.at)
				// A row can be archived or stop matching between pages. SQLite still knows its position.
				const left =
					after !== null && boundary === -1
						? allRows(table, after).filter((row) => passes(row.cells))
						: matching.slice(boundary + 1)
				return {
					shown: left.slice(0, take),
					total: matching.length,
					values: [],
					more: left.length > take,
				}
			}
			const people = new Map(board.people.list().map((person) => [person.email, person.name]))
			const order = rowOrdering(table.fields, sort, {
				person: (email) => people.get(email) ?? email,
				prefix: board.settings.prefix(),
			})
			if (from !== undefined && !order.valid(from.values)) {
				throw refusal(
					"BadInput",
					"The cursor no longer matches this sort. Leave it out to restart at the first page.",
				)
			}
			const passes = passesFilters(table.fields, filters)
			const matching = allRows(table)
				.filter((row) => passes(row.cells))
				.toSorted(order.compare)
			const boundary =
				from === undefined ? undefined : { id: from.id, createdAt: from.at, values: from.values }
			const left =
				boundary === undefined ? matching : matching.filter((row) => order.after(boundary, row))
			const shown = left.slice(0, take)
			const last = shown.at(-1)
			// Links use the title shown with the cell. DoorFinders.personNamed lists the same directory.
			return {
				shown,
				total: matching.length,
				more: left.length > take,
				values: last === undefined ? [] : order.position(last).values,
			}
		})()
		const last = shown.at(-1)
		const outside = board.outsideAmong(
			"row",
			shown.map((row) => row.id),
		)
		const sheet = () => {
			const people = new Map(board.people.list().map((each) => [each.email, each.name]))
			const lines = tableSheet(table, { order: [], hidden: [], filters: [], sort: [] }, shown, {
				person: (email) => people.get(email) ?? email,
				prefix: board.settings.prefix(),
			})
			return {
				rows: [],
				csv: {
					text: csvPage(lines, wanted.after === undefined),
					...(shown.some((row) => outside.has(row.id)) ? { outside: true as const } : {}),
				},
			}
		}
		const summary = summaryOf(table, call)
		return {
			...summary,
			columns: summary.columns.map((column) => ({ ...column, filters: FILTER_OPS[column.kind] })),
			...(wanted.format === "csv"
				? sheet()
				: { rows: shown.map((row) => shownRow(columns, row, outside, call)) }),
			total,
			views: table.views.map((view) => shownView(columns, view, table.views)),
			cursor:
				more && last !== undefined
					? placeText({
							id: last.id,
							at: last.createdAt,
							version: 2,
							query,
							values,
						})
					: null,
		}
	}

	/** The tables whose names hold the words, newest first; every one with no words. */
	const found = (words: string, archived: boolean, call: DoorCall): ReadonlyArray<TableHit> =>
		board.tables
			.list(undefined, archived, true)
			.filter((table) => table.title.toLowerCase().includes(words.toLowerCase()))
			.slice(0, TABLES_FOUND)
			.map((table) => ({
				id: table.id,
				title: table.title,
				project: table.project === null ? null : (board.projects.get(table.project)?.title ?? null),
				rows: table.rows,
				url: call.link(`/table/${table.id}`),
				...outsideOf(table),
			}))

	type Given<C extends keyof typeof Acts> = (typeof Acts)[C]["input"]["Type"]

	/** The parts of a view an agent gave, as the view keeps them: columns by id. */
	const viewParts = (
		table: DataTable,
		given: Omit<Given<"TableSetView">, "table" | "view" | "name">,
		call: DoorCall,
	) => {
		const ids = (names: ReadonlyArray<string>) => names.map((name) => findColumn(table, name).id)
		const hidden = given.hidden === undefined ? undefined : ids(given.hidden)
		const title = titleFieldOf(table.fields)
		if (title !== undefined && hidden?.includes(title.id)) {
			throw refusal(
				"BadInput",
				`The title column "${title.name}" always appears first and cannot be hidden.`,
			)
		}
		const seed = given.filter === undefined ? "" : call.newId("filter")
		return {
			...(given.layout === undefined ? {} : { layout: given.layout }),
			...(given.columns === undefined ? {} : { order: ids(given.columns) }),
			...(hidden === undefined ? {} : { hidden }),
			...(given.filter === undefined
				? {}
				: {
						filters: given.filter.map((each, at) => ({
							...filterOf(table, each, at, call),
							id: `${seed}_${at}`,
						})),
					}),
			...(given.sort === undefined
				? {}
				: {
						sort: given.sort.map(({ column, direction }): SortBy => ({
							field: findColumn(table, column).id,
							direction: direction ?? "asc",
						})),
					}),
			...(given.group === undefined
				? {}
				: { group: given.group === null ? null : findColumn(table, given.group).id }),
		}
	}
	return {
		read,
		findRow,
		found,
		namedIn: (markdown: string) => tablesNamed(markdown, (id) => board.tables.get(id)?.title),
		summaryOf: (id: string, call: DoorCall) => summaryOf(findTable(id), call),

		create: (given: Given<"TableCreate">, call: DoorCall, key: string): Done => {
			if (given.project !== undefined && given.under !== undefined) {
				throw refusal("BadInput", "A table goes in a project or in a doc: name one.")
			}
			const doc = given.under === undefined ? undefined : findDoc(given.under)
			if (doc !== undefined && doc.kind !== "doc") {
				throw refusal("NotAllowedHere", `A table goes in a doc of text, and this is a ${doc.kind}.`)
			}
			const base = call.newId("column")
			// a table starts with a column for what its rows are called, as on the page
			const columns = given.columns ?? [{ name: "Name", kind: "text" as const }]
			const made = board.tables.create(
				{
					id: call.newId("table"),
					title: given.title,
					...(doc === undefined ? {} : { doc: doc.id }),
					...(given.project === undefined ? {} : { project: findProject(given.project).id }),
				},
				call.actor,
				key,
				columns.map((column, at) => columnOf(`${base}_${at}`, column)),
			)
			return {
				done: `Made the table ${made.title}${
					doc === undefined
						? ""
						: `. It shows in ${doc.title} once a line there links it: [${escapeMarkdown(made.title)}](${call.link(`/table/${made.id}`)})`
				}`,
				table: made.id,
			}
		},
		addColumn: (given: Given<"TableAddColumn">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const column = columnOf(call.newId("column"), given)
			within(`Column ${given.name}: `, () =>
				board.tables.addField(table.id, column, call.actor, key),
			)
			return { done: `Added the column ${given.name.trim()} to ${table.title}`, table: table.id }
		},
		addRows: (given: Given<"RowAdd">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const base = call.newId("row")
			const many = given.rows.length > 1
			const rows = given.rows.map((row, at) => ({
				id: many ? `${base}_${at}` : base,
				cells: within(many ? `Row ${at + 1}: ` : "", () => cellsOf(table, row, call)),
			}))
			board.tables.addRows(table.id, rows, call.actor, key)
			return {
				done: `Added ${many ? `${rows.length} rows` : "a row"} to ${table.title}`,
				table: table.id,
				rows: rows.map((row) => row.id),
			}
		},
		setCells: (given: Given<"RowSet">, call: DoorCall, key: string): Done => {
			const { row, table } = findRow(given.row)
			const to = cellsOf(table, given.set, call)
			// what its writer saw; a cell they didn't say is as it is now
			const was = Object.fromEntries(
				Object.entries(given.was ?? {}).map(([name, value]) => {
					const field = findColumn(table, name)
					if (!(field.id in to)) {
						throw refusal("BadInput", `was names ${field.name}, which set doesn't change.`)
					}
					// as get shows it, which a value no longer offered still is
					const asShown = JSON.stringify(shownCell(field, row)) === JSON.stringify(value)
					return [field.id, asShown ? (row.cells[field.id] ?? null) : cellOf(field, value, call)]
				}),
			)
			const before = Object.fromEntries(
				Object.keys(to).map((id) => [id, id in was ? (was[id] ?? null) : (row.cells[id] ?? null)]),
			)
			const set = board.tables.setCells(row.id, before, to, call.actor, key)
			const names = live(table).flatMap((field) => (field.id in to ? [field.name] : []))
			return {
				done: `Set ${named(names)} of ${calledRow(table, set)} in ${table.title}`,
				table: table.id,
				rows: [row.id],
			}
		},
		/**
		 * What taking a column off, or changing its choices, would take from sight: how many cells hold
		 * it, in words, and the command that takes that and nothing else, by the ids of its table and
		 * column. So the question says all a yes does, and what others change while it waits stays.
		 * Undefined when no cell holds any.
		 */
		losing: (
			command: "TableRemoveColumn" | "TableChangeColumn",
			given: Given<"TableRemoveColumn"> &
				Pick<Given<"TableChangeColumn">, "name" | "choices" | "without">,
		) => {
			const table = findTable(given.table)
			const field = findColumn(table, given.column)
			const at = { table: table.id, column: field.id }
			const asked = (what: string, count: number, input: Schema.Json) =>
				count === 0 ? undefined : { input, table: table.title, what, cells: cells(count) }
			if (command === "TableRemoveColumn") {
				return asked(`the column ${field.name}`, board.tables.cellsHolding(table.id, field.id), at)
			}
			const after = choicesGiven(field, given)
			const gone = field.choices.filter(
				({ name }) => after !== undefined && !after.some((choice) => choice.name === name),
			)
			const names = gone.map(({ name }) => name)
			const count = names.length === 0 ? 0 : board.tables.cellsHolding(table.id, field.id, names)
			const stay = field.choices.filter((choice) => !gone.includes(choice))
			if (
				count > 0 &&
				(given.name !== undefined || JSON.stringify(after) !== JSON.stringify(stay))
			) {
				throw refusal(
					"BadInput",
					`${cells(count)} ${count === 1 ? "holds" : "hold"} ${named(names)}, so taking ${names.length === 1 ? "it" : "them"} off waits for a person's yes. Ask for that alone, with without: ${JSON.stringify(names)}, and make the other changes in a call of their own.`,
				)
			}
			return asked(`${named(names)} from the choices of ${field.name}`, count, {
				...at,
				without: names,
			})
		},
		changeColumn: (given: Given<"TableChangeColumn">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const field = findColumn(table, given.column)
			const { name } = given
			const choices = choicesGiven(field, given)
			const change = (to: FieldChange) => (under: string) => {
				board.tables.editField(table.id, field.id, to, call.actor, under)
			}
			together(
				board,
				key,
				[
					...(name === undefined ? [] : [change({ name: name.trim() })]),
					...(choices === undefined ? [] : [change({ choices })]),
				],
				"Give the column a new name, its choices, or both.",
			)
			return {
				done: `Changed the column ${field.name}${name === undefined ? "" : ` to ${name.trim()}`} in ${table.title}`,
				table: table.id,
			}
		},
		removeColumn: (given: Given<"TableRemoveColumn">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const field = findColumn(table, given.column)
			board.tables.editField(table.id, field.id, { retired: true }, call.actor, key)
			return { done: `Took the column ${field.name} off ${table.title}`, table: table.id }
		},
		restoreColumn: (given: Given<"TableRestoreColumn">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const wanted = onOneLineText(given.column).toLowerCase()
			const gone = table.fields.filter((field) => field.retired)
			// two may have been taken off under one name: the last is the one meant
			const field =
				gone.findLast((each) => onOneLineText(each.name).toLowerCase() === wanted) ??
				gone.find((each) => each.id === given.column)
			if (field === undefined) {
				throw refusal(
					"NotFound",
					gone.length === 0
						? `No column was taken off ${table.title}.`
						: `No column "${given.column}" was taken off ${table.title}. Those that were: ${named(gone.map((each) => each.name))}.`,
				)
			}
			board.tables.editField(table.id, field.id, { retired: false }, call.actor, key)
			return { done: `Brought the column ${field.name} back to ${table.title}`, table: table.id }
		},
		addView: (given: Given<"TableAddView">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const { id: _, ...plain } = FIRST_VIEW
			const as = { ...plain, ...viewParts(table, given, call), name: given.name.trim() }
			board.tables.changeView(
				table.id,
				{ _tag: "Added", view: call.newId("view"), as },
				call.actor,
				key,
			)
			return { done: `Added the view ${as.name} to ${table.title}`, table: table.id }
		},
		setView: (given: Given<"TableSetView">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const found = findView(table, given.view)
			const view = found.id
			const { layout, order, hidden, filters, sort, group } = viewParts(table, given, call)
			const turned = (hidden ?? found.hidden).filter((field) => !found.hidden.includes(field))
			const shown =
				hidden === undefined ? [] : found.hidden.filter((each) => !hidden.includes(each))
			const changes: ReadonlyArray<ViewChange> = [
				...(given.name === undefined
					? []
					: [{ _tag: "Named" as const, view, name: given.name.trim() }]),
				...(order === undefined ? [] : [{ _tag: "Ordered" as const, view, fields: order }]),
				...turned.map((field) => ({ _tag: "Shown" as const, view, field, shown: false })),
				...shown.map((field) => ({ _tag: "Shown" as const, view, field, shown: true })),
				...(filters === undefined
					? []
					: [
							...found.filters.map(({ id }) => ({ _tag: "Unfiltered" as const, view, filter: id })),
							...filters.map((filter) => ({ _tag: "Filtered" as const, view, filter })),
						]),
				...(sort === undefined ? [] : [{ _tag: "Sorted" as const, view, sort }]),
				...(group === undefined ? [] : [{ _tag: "Grouped" as const, view, group }]),
				...(layout === undefined ? [] : [{ _tag: "LaidOut" as const, view, layout }]),
			]
			const done = `Changed the view ${viewName(found, table.views)} of ${table.title}`
			const asked = Object.entries(given).some(
				([part, value]) => part !== "table" && part !== "view" && value !== undefined,
			)
			// a list that is as it was asks for no change
			if (asked && changes.length === 0) {
				return { done: `The view ${viewName(found, table.views)} is already so`, table: table.id }
			}
			together(
				board,
				key,
				changes.map(
					(change) => (under) => board.tables.changeView(table.id, change, call.actor, under),
				),
				"Say what changes: name, layout, columns, hidden, filter, sort or group.",
			)
			return { done, table: table.id }
		},
		removeView: (given: Given<"TableRemoveView">, call: DoorCall, key: string): Done => {
			const table = findTable(given.table)
			const view = findView(table, given.view)
			if (table.views.length === 1) {
				throw refusal("NotAllowedHere", "A table keeps at least one view.")
			}
			board.tables.changeView(table.id, { _tag: "Removed", view: view.id }, call.actor, key)
			return {
				done: `Took the view ${viewName(view, table.views)} off ${table.title}`,
				table: table.id,
			}
		},
		archiveTable: (id: string, archive: boolean, call: DoorCall, key: string): Done => {
			const table = findTable(id)
			// one already so is not changed again: that would answer "changed since you saw it"
			if (table.archived === archive) {
				return {
					done: `The table ${table.title} is already ${archive ? "archived" : "not archived"}`,
					table: table.id,
				}
			}
			board.tables.edit(table.id, "archived", !archive, archive, call.actor, key)
			return {
				done: `${archive ? "Archived" : "Restored"} the table ${table.title}`,
				table: table.id,
			}
		},
		archive: (id: string, archive: boolean, call: DoorCall, key: string): Done => {
			const { row, table } = findRow(id)
			board.tables.editRow(row.id, "archived", row.archived, archive, call.actor, key)
			return {
				done: `${archive ? "Archived" : "Restored"} ${calledRow(table, row)} in ${table.title}`,
				table: table.id,
				rows: [row.id],
			}
		},
	}
}
export type DoorTables = ReturnType<typeof makeDoorTables>
