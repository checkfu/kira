import { cellSaid, choicesIn } from "@kira/board/DataTables"
import type { CellValue, DataRow, TableField } from "@kira/board/DataTables"
import { linkSaid, passesFilters, rowOrder } from "@kira/board/RowsAsked"
import type { TableView } from "@kira/board/TableViews"
import { Subscription, UiSchema } from "effect/ui"
import { linkWord } from "./TableLinks.ts"
import type { LinkWords } from "./TableLinks.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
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
import { AppRoute } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { choicePills, holdsChoices } from "./table/Choices.ts"
import { columnsShown, shownView } from "./table/Columns.ts"
import { viewName, viewRoute } from "./table/ViewAddress.ts"
import { readingOf, readingWords, readsOn, rowsRead } from "./table/Reading.ts"

// A table in a doc, drawn over its block: the first rows of one of its views as they are now, with
// the view's filters, its order and the columns it shows. A board is drawn as its rows. The doc
// keeps only the line that links the table, never a row; the heading and the last line open the
// table's own page, where its rows are written.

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
	head: { display: "flex", alignItems: "center", gap: 4 },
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

const DocTableMessage = UiSchema.TaggedEnum({
	/** the next page of rows, for a view that answers for the whole table */
	AskedMore: {},
	PickedView: { view: Schema.String },
})

export const DocTableEvents = UiSchema.TaggedEnum({
	/** another of the table's views is to be shown: its address, for the doc to keep on the line */
	RequestedView: { href: Schema.String },
})

/** Whether a view's first rows can only be known from all of them. */
const answersForAll = (view: TableView) => view.filters.length > 0 || view.sort.length > 0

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
		/** the view the line names; null for the table's first */
		view: Schema.NullOr(Schema.String),
		/** nobody writes the doc now: the view is said, not chosen */
		readOnly: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: DocTableMessage,
	events: DocTableEvents,
	queries: {
		table: { query: TableOf, args: ({ props }) => ({ id: props.table }) },
		rows: { query: RowsOf, args: ({ props }) => ({ table: props.table }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		DocTableMessage.match(message, {
			AskedMore: () => $.set($.model).loadMore("rows"),
			PickedView: ({ view }) => {
				const views = Option.getOrUndefined(AsyncResult.value($.queries.table))?.views ?? []
				return $.emit(
					DocTableEvents.RequestedView({
						href: AppRoute.print(viewRoute($.props.table, views, view)),
					}),
				)
			},
		}),
	subscriptions: ($) => {
		const table = Option.getOrUndefined(AsyncResult.value($.queries.table))
		const rows = Option.getOrUndefined(AsyncResult.value($.queries.rows))
		return [
			table !== undefined &&
				rows !== undefined &&
				answersForAll(shownView(table, $.props.view ?? undefined)) &&
				readsOn(rowsRead(rows)) &&
				Subscription.make("read-on", String(rows.pages.length), () =>
					Stream.succeed(DocTableMessage.AskedMore()),
				),
		]
	},
	view: (h) => {
		const table = Option.getOrUndefined(AsyncResult.value(h.queries.table))
		const loaded = Option.getOrUndefined(AsyncResult.value(h.queries.rows))
		const rows: ReadonlyArray<DataRow> = loaded?.items ?? []
		const view = table === undefined ? undefined : shownView(table, h.props.view ?? undefined)
		const all = table?.fields ?? []
		const title = all.find((field) => !field.retired && field.kind === "text")
		const fields = [
			...(title === undefined ? [] : [title]),
			...(view === undefined ? [] : columnsShown(view, all)).filter((field) => field !== title),
		].slice(0, 1 + FIELDS_SHOWN)
		const names = new Map(peopleOf(h.queries.people).map((person) => [person.email, person.name]))
		const prefix = prefixShown(h.queries.me)
		const passes = passesFilters(all, view?.filters ?? [])
		const left = rows.filter((row) => passes(row.cells))
		const called = { person: (email: string) => names.get(email) ?? email, prefix }
		const inOrder =
			view === undefined || view.sort.length === 0
				? left
				: left.toSorted(rowOrder(all, view.sort, called))
		const shown = inOrder.slice(0, TABLE_ROWS_SHOWN)
		// a view that answers for the whole table says how far it has read until it has read it all
		const reading =
			view !== undefined && loaded !== undefined && answersForAll(view)
				? readingOf([rowsRead(loaded)])
				: null
		const unread =
			reading === null || reading._tag === "Whole"
				? null
				: readingWords(
						reading,
						view === undefined || view.filters.length === 0 ? null : left.length,
					)
		const more =
			(view === undefined || view.filters.length === 0
				? (table?.rows ?? rows.length)
				: left.length) - shown.length
		const label = table?.title ?? h.props.label
		// a view other people named is said beside the table's name
		const named =
			h.props.view !== null && view !== undefined && view.name !== ""
				? `${label}: ${view.name}`
				: label
		const chooses = !h.props.readOnly && (table?.views.length ?? 0) > 1
		return h.section
			.attrs({ "data-database-for": h.props.block, "aria-label": named, ...sx(styles.root) })
			.children(
				h.div.attrs(sx(styles.head)).children(
					h.a
						.attrs({ href: h.props.href, ...sx(styles.heading) })
						.children(FrameIcon(h, "grid", 14), chooses ? label : named),
					chooses &&
						view !== undefined &&
						Menu(h, {
							key: "view",
							props: {
								label: viewName(view),
								names: `View of ${label}`,
								title: "View",
								emphasis: "ghost",
								quiet: true,
								size: "sm",
								closeOnPick: true,
								entries: [
									{
										_tag: "Radio",
										group: "view",
										label: "View",
										value: view.id,
										options: (table?.views ?? []).map((each) => ({
											value: each.id,
											label: viewName(each),
										})),
									},
								],
							},
							onEmit: only({
								RequestedPickRadio: ({ value }) => DocTableMessage.PickedView({ view: value }),
							}),
						}),
				),
				refusedAs(h.queries.table, "NotFound")
					? h.p.attrs(sx(styles.note)).children("This table is gone.")
					: readFailed(h.queries.table) || readFailed(h.queries.rows)
						? h.p
								.attrs({ role: "alert", ...sx(styles.note) })
								.children("This table could not be read.")
						: table === undefined || loaded === undefined
							? null
							: shown.length === 0
								? h.p
										.attrs(sx(styles.note))
										.children(
											view !== undefined && view.filters.length > 0 && rows.length > 0
												? "No rows match this view."
												: "No rows yet.",
										)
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
																			linkSaid(link, row.links, prefix),
																		),
															),
													),
												),
											),
										),
									),
				unread !== null && h.p.attrs({ role: "status", ...sx(styles.note) }).children(unread),
				more > 0 && h.a.attrs({ href: h.props.href, ...sx(styles.more) }).children(`${more} more`),
			)
	},
})
