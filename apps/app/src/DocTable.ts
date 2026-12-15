import { cellSaid, choicesIn } from "@kira/board/DataTables"
import type { CellValue, DataRow, TableField } from "@kira/board/DataTables"
import { linkSaid } from "@kira/board/RowsAsked"
import { linkWord } from "./TableLinks.ts"
import type { LinkWords } from "./TableLinks.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	GetMe,
	People,
	peopleOf,
	prefixShown,
	readFailed,
	refusedAs,
	RowsOf,
	TableOf,
} from "./Kira.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { choicePills, holdsChoices } from "./table/Choices.ts"

// A table in a doc, drawn over its block: the table's first rows as they are now, under its live
// fields. The doc keeps only the line that links the table, never a row; the heading and the last
// line open the table's own page, where its rows are written.

/** How many rows a doc shows: the rest are on the table's page. */
export const TABLE_ROWS_SHOWN = 10
/** How many fields a doc shows beside the title: a doc is narrower than a table's page. */
const FIELDS_SHOWN = 4

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		paddingBlock: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		pointerEvents: "auto",
		backgroundColor: color.panel,
		overflowX: "auto",
	},
	heading: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		height: density.navRow,
		paddingInline: 12,
		color: color.fg,
		fontSize: font.base,
		fontWeight: 500,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	table: { borderCollapse: "collapse", width: "100%", fontSize: font.base },
	th: {
		height: density.control,
		paddingInline: 12,
		textAlign: "start",
		fontWeight: 500,
		color: color.muted,
		whiteSpace: "nowrap",
		borderBottomWidth: 1,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	td: {
		height: 30,
		paddingInline: 12,
		color: color.fg,
		maxWidth: 240,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	number: { textAlign: "end", fontVariantNumeric: "tabular-nums" },
	note: { margin: 0, paddingInline: 12, paddingBlock: 6, color: color.muted, fontSize: font.base },
	more: {
		paddingInline: 12,
		paddingBlock: 6,
		color: color.muted,
		fontSize: font.base,
		textDecoration: { default: "none", ":hover": "underline" },
	},
})

/** A cell as words: a member by name, a link by what it names, nothing as nothing. */
const words = (
	value: CellValue | undefined,
	field: TableField,
	names: ReadonlyMap<string, string>,
	links: LinkWords = linkWord,
) =>
	value === undefined || value === null
		? ""
		: typeof value === "object"
			? links(value)
			: field.kind === "person" && typeof value === "string"
				? (names.get(value) ?? value)
				: cellSaid(value, field.kind)

export const DocTable = Html.component({
	name: "DocTable",
	props: Schema.Struct({
		/** the block it is drawn over */
		block: Schema.String,
		/** the line's words: its heading until the table is read */
		label: Schema.String,
		/** the table's own address */
		href: Schema.String,
		table: Schema.String,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		table: { query: TableOf, args: ({ props }) => ({ id: props.table }) },
		rows: { query: RowsOf, args: ({ props }) => ({ table: props.table }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const table = Option.getOrUndefined(AsyncResult.value(h.queries.table))
		const loaded = Option.getOrUndefined(AsyncResult.value(h.queries.rows))
		const rows: ReadonlyArray<DataRow> = loaded?.items ?? []
		const live = table?.fields.filter((field) => !field.retired) ?? []
		const title = live.find((field) => field.kind === "text")
		const fields = [
			...(title === undefined ? [] : [title]),
			...live.filter((field) => field !== title),
		].slice(0, 1 + FIELDS_SHOWN)
		const names = new Map(peopleOf(h.queries.people).map((person) => [person.email, person.name]))
		const shown = rows.slice(0, TABLE_ROWS_SHOWN)
		const more = (table?.rows ?? rows.length) - shown.length
		const label = table?.title ?? h.props.label
		return h.section
			.attrs({ "data-database-for": h.props.block, "aria-label": label, ...sx(styles.root) })
			.children(
				h.a
					.attrs({ href: h.props.href, ...sx(styles.heading) })
					.children(FrameIcon(h, "grid", 14), label),
				refusedAs(h.queries.table, "NotFound")
					? h.p.attrs(sx(styles.note)).children("This table is gone.")
					: readFailed(h.queries.table) || readFailed(h.queries.rows)
						? h.p
								.attrs({ role: "alert", ...sx(styles.note) })
								.children("This table could not be read.")
						: table === undefined || loaded === undefined
							? null
							: shown.length === 0
								? h.p.attrs(sx(styles.note)).children("No rows yet.")
								: h.table.attrs(sx(styles.table)).children(
										h.thead.children(
											h.tr.children(
												fields.map((field) =>
													h.th
														.key(field.id)
														.attrs({
															scope: "col",
															...sx(styles.th, field.kind === "number" && styles.number),
														})
														.children(field.name),
												),
											),
										),
										h.tbody.children(
											shown.map((row) =>
												h.tr.key(row.id).children(
													fields.map((field) =>
														h.td
															.key(field.id)
															.attrs(sx(styles.td, field.kind === "number" && styles.number))
															.children(
																holdsChoices(field.kind)
																	? choicePills(h, field.choices, choicesIn(row.cells[field.id]))
																	: words(row.cells[field.id], field, names, (link) =>
																			linkSaid(link, row.links, prefixShown(h.queries.me)),
																		),
															),
													),
												),
											),
										),
									),
				more > 0 && h.a.attrs({ href: h.props.href, ...sx(styles.more) }).children(`${more} more`),
			)
	},
})
