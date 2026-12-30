import { Api, RowPage } from "@kira/board/Api"
import { tableCsv } from "@kira/board/Csv"
import type { DataRow } from "@kira/board/DataTables"
import {
	GridPaste,
	PASTE_LIMIT,
	Cells,
	FieldChange,
	NewField,
	coloredField,
} from "@kira/board/DataTables"
import { Refused } from "@kira/board/Refused"
import { changedViews, NewView, TableView, ViewEdit, viewChangeOf } from "@kira/board/TableViews"
import { Id, Title } from "@kira/board/Values"
import { Effect, Layer, Option, RcMap, Schema, Semaphore } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { saveFile } from "../Download.ts"
import { heldRows } from "./HeldRows.ts"
import {
	KiraClient,
	withClient,
	Failure,
	together,
	held,
	refreshed,
	untilAnswered,
} from "./Client.ts"
import { failureText } from "./Selectors.ts"
import { InOrder } from "./InOrder.ts"
import { outliving } from "./Outliving.ts"

// Tables, as the screens read and change them: the tables, one table with its fields, its rows a
// page at a time, and each change through its RPC under a key of its own.

/** How many rows a page holds. */
export const ROWS_A_PAGE = 200

/** The tables at the top of the workspace, or of one project, newest first. */
export class TablesOf extends UiRpc.QueryService<TablesOf>()("kira/Tables", {
	group: Api,
	client: KiraClient,
	tag: "TableList",
	staleTime: "1 minute",
}) {}

/** The caller's open rows: assigned to them, their status to do or doing. */
export class RowsOpenOf extends UiRpc.QueryService<RowsOpenOf>()("kira/RowsOpen", {
	group: Api,
	client: KiraClient,
	tag: "RowsOpen",
	staleTime: "30 seconds",
}) {}

/** Rows as their cards in a doc show them, by id. */
export class RowCardsOf extends UiRpc.QueryService<RowCardsOf>()("kira/RowCards", {
	group: Api,
	client: KiraClient,
	tag: "RowCards",
	staleTime: "30 seconds",
}) {}

/** One table, with its fields. */
export class TableOf extends UiRpc.QueryService<TableOf>()("kira/Table", {
	group: Api,
	client: KiraClient,
	tag: "TableGet",
	staleTime: "30 seconds",
}) {}

/** One row, with its table and its history: a row's own page. */
export class RowOf extends UiRpc.QueryService<RowOf>()("kira/Row", {
	group: Api,
	client: KiraClient,
	tag: "RowGet",
	staleTime: "30 seconds",
}) {}

/**
 * A table's rows, a page at a time, in the order they were added: more as the reader scrolls. Read
 * again, it asks only what moved since (HeldRows.ts), however many pages it holds.
 */
export class RowsOf extends Query.InfiniteService<RowsOf>()("kira/Rows", {
	args: { table: Id },
	page: RowPage,
	items: (page) => page.rows,
	key: (row) => row.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.String,
	next: (page) => Option.fromNullishOr(page.next),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient((client) =>
			heldRows({
				page: (table, after) =>
					UiRpc.wrap(
						client.RowList({ table, take: ROWS_A_PAGE, ...(after === null ? {} : { after }) }),
					),
				moved: (table, since) => UiRpc.wrap(client.RowsMovedSince({ table, since })),
			}),
		),
	)
}

/** A table's archived rows, a page at a time, in the order they were added: asked for when shown. */
export class ArchivedRowsOf extends Query.InfiniteService<ArchivedRowsOf>()("kira/ArchivedRows", {
	args: { table: Id },
	page: RowPage,
	items: (page) => page.rows,
	key: (row) => row.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.String,
	next: (page) => Option.fromNullishOr(page.next),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ table }, cursor) =>
					UiRpc.wrap(
						client.RowList({
							table,
							take: ROWS_A_PAGE,
							archived: true,
							...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
						}),
					),
		),
	)
}

/**
 * Makes a table under a new id, with a Name field to start with, and answers the id. One in a doc
 * is written in where it stands, so it starts with something to write in: a second column and
 * three empty rows. One at the top opens as a page and starts with none: left as it was, it goes.
 */
export class CreateTable extends AppCommand.Service<CreateTable>()("kira/CreateTable", {
	args: {
		title: Title,
		/** the doc it sits in; at the top when left out */
		doc: Schema.optional(Id),
		project: Schema.optional(Schema.NullOr(Id)),
	},
	success: Id,
	error: Failure,
	invalidates: () => [TablesOf],
}) {
	static readonly layer = this.toLayer(
		withClient((client, keyed, newId) => {
			const addField = (table: string, name: string) =>
				Effect.flatMap(newId("field"), (id) =>
					UiRpc.wrap(
						keyed((key) => client.FieldAdd({ table, field: { id, name, kind: "text" }, key })),
					),
				)
			const addRow = (table: string) =>
				Effect.flatMap(newId("row"), (id) =>
					UiRpc.wrap(keyed((key) => client.RowAdd({ row: { id, table, cells: {} }, key }))),
				)
			return ({ title, doc, project }) =>
				Effect.gen(function* () {
					const id = yield* newId("table")
					yield* UiRpc.wrap(
						keyed((key) =>
							client.TableCreate({
								table: {
									id,
									title,
									...(doc === undefined ? {} : { doc }),
									...(project === undefined ? {} : { project }),
								},
								key,
							}),
						),
					)
					yield* addField(id, "Name")
					if (doc !== undefined) {
						// the table stands without these: one that is refused is added by hand
						const row = Effect.ignore(addRow(id))
						yield* Effect.all([Effect.ignore(addField(id, "Notes")), row, row, row], {
							concurrency: "unbounded",
							discard: true,
						})
					}
					return id
				})
		}),
	)
}

/** The name a table is made with, before its person names it. */
export { UNTITLED_TABLE } from "@kira/board/DataTables"

/** Removes a table its maker opened and left as made; the board keeps one anything was done with. */
export class DiscardTable extends AppCommand.Service<DiscardTable>()("kira/DiscardTable", {
	args: { id: Id },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [TablesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.TableDiscard({ id, key }))),
		),
	)
}

/** Renames a table. */
export class RenameTable extends AppCommand.Service<RenameTable>()("kira/RenameTable", {
	args: { id: Id, was: Title, title: Title },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ id }) => [TableOf.entry({ id }), TablesOf],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, was, title }) =>
						Effect.asVoid(
							keyed((key) =>
								landing([id], client.TableEdit({ id, field: "title", was, to: title, key })),
							),
						),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Adds a field, under a new id. */
export class AddField extends AppCommand.Service<AddField>()("kira/AddField", {
	args: { table: Id, field: NewField.mapFields(({ id: _, ...fields }) => fields) },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ table }) => [TableOf.entry({ id: table })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ table, field }) =>
					Effect.flatMap(newId("field"), (id) =>
						Effect.asVoid(
							UiRpc.wrap(keyed((key) => client.FieldAdd({ table, field: { ...field, id }, key }))),
						),
					),
		),
	)
}

/** A color is shown as soon as it is picked. The next read supplies the current choices. */
export class EditField extends AppCommand.Service<EditField>()("kira/EditField", {
	args: { table: Id, field: Schema.String, change: FieldChange },
	mode: "queue",
	group: ["table", "field"],
	success: Schema.Void,
	error: Failure,
	optimistic: ({ table, field, change }) =>
		"choice" in change
			? [
					TableOf.patch({ id: table }, (held) => ({
						...held,
						fields: held.fields.map((each) =>
							each.id === field ? (coloredField(each, change) ?? each) : each,
						),
					})),
				]
			: [],
	invalidates: ({ table }) => [TableOf.entry({ id: table })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ table, field, change }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.FieldEdit({ table, field, change, key }))),
					),
		),
	)
}

/** Changes one part of how a table is shown, for everyone: shown here at once. */
export class ChangeTableView extends AppCommand.Service<ChangeTableView>()("kira/ChangeTableView", {
	args: { table: Id, change: ViewEdit },
	success: Schema.Void,
	error: Failure,
	optimistic: ({ table, change }) => [
		TableOf.patch({ id: table }, (held) => ({
			...held,
			views: changedViews(held.views, viewChangeOf(change)),
		})),
	],
	invalidates: ({ table }) => [TableOf.entry({ id: table })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ table, change }) =>
					Effect.asVoid(UiRpc.wrap(keyed((key) => client.TableViewChange({ table, change, key })))),
		),
	)
}

/** Adds a view to a table, under a new id, for everyone, and answers its id. */
export class AddTableView extends AppCommand.Service<AddTableView>()("kira/AddTableView", {
	args: { table: Id, as: NewView },
	success: Schema.String,
	error: Failure,
	invalidates: ({ table }) => [TableOf.entry({ id: table })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ table, as }) =>
					Effect.tap(newId("view"), (view) =>
						UiRpc.wrap(
							keyed((key) =>
								client.TableViewChange({ table, change: { _tag: "Added", view, as }, key }),
							),
						),
					),
		),
	)
}

/** Adds a row, under a new id, with the cells given, and answers its id. */
export class AddRow extends AppCommand.Service<AddRow>()("kira/AddRow", {
	args: { table: Id, cells: Cells },
	success: Id,
	error: Failure,
	invalidates: ({ table }) => [RowsOf.entry({ table }), TableOf.entry({ id: table })],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed, newId) =>
					({ table, cells }) =>
						Effect.tap(newId("row"), (id) =>
							keyed((key) => landing([table], client.RowAdd({ row: { id, table, cells }, key }))),
						),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

export const GridAttempt = Schema.Struct({ rows: Schema.Array(Cells), once: Schema.optional(Id) })
export const GridReply = Schema.Struct({
	key: Id,
	ids: Schema.Array(Id),
	reason: Schema.NullOr(Schema.String),
	again: Schema.NullOr(GridAttempt),
})

/** One paste has one key. Its row ids stay the same until the board answers. */
export class AddRows extends AppCommand.Service<AddRows>()("kira/AddRows", {
	args: { table: Id, ...GridAttempt.fields },
	success: GridReply,
	invalidates: ({ table }) => [RowsOf.entry({ table }), TableOf.entry({ id: table }), RowsOpenOf],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, _keyed, newId) =>
					({ table, rows, once }) =>
						Effect.gen(function* () {
							const key = once ?? (yield* newId("paste"))
							const paste = {
								table,
								key,
								rows: rows.map((cells, at) => ({ id: `row_${key}_${at}`, cells })),
							}
							if (!Schema.is(GridPaste)(paste)) {
								return { key, ids: [], reason: PASTE_LIMIT, again: null }
							}
							return yield* landing([table], client.RowsPaste({ paste })).pipe(
								Effect.match({
									onSuccess: (ids) => ({ key, ids, reason: null, again: null }),
									onFailure: (failure) =>
										failure._tag === "Refused" && failure.tag !== "Unavailable"
											? { key, ids: [], reason: failure.message, again: null }
											: { key, ids: [], reason: null, again: { rows, once: key } },
								}),
							)
						}),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

export const GridStep = Schema.Struct({
	from: Id,
	items: Schema.Array(Id),
})
export const GridStepReply = Schema.Struct({
	...GridStep.fields,
	key: Id,
	reason: Schema.NullOr(Schema.String),
	note: Schema.String,
})

export class UndoGridRows extends AppCommand.Service<UndoGridRows>()("kira/UndoGridRows", {
	args: { table: Id, ...GridStep.fields },
	success: GridStepReply,
	invalidates: ({ table, items }) => [
		RowsOf.entry({ table }),
		TableOf.entry({ id: table }),
		...items.map((id) => RowOf.entry({ id })),
		ArchivedRowsOf.entry({ table }),
		RowsOpenOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ table, from, items }) =>
					keyed((key) =>
						untilAnswered(UiRpc.wrap(client.RowsPasteUndo({ table, from, key }))).pipe(
							Effect.match({
								onSuccess: (putBack) => {
									const left = items.length - putBack.length
									const note =
										left === 0
											? ""
											: `${left} ${left === 1 ? "row changed and was" : "rows changed and were"} left alone.`
									return { from, key, items: putBack, reason: null, note }
								},
								onFailure: (failure) => ({
									from,
									key,
									items: [],
									reason: failureText(failure),
									note: "",
								}),
							}),
						),
					),
		),
	)
}

/** How many writes of cells are on their way to the board at once, whatever rows they are for. */
const WRITES_AT_ONCE = 8

/** Writes some cells of a row, each as the writer saw it. */
export class SetCells extends AppCommand.Service<SetCells>()("kira/SetCells", {
	args: { table: Id, id: Id, was: Cells, now: Cells },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ table, id }) => [RowsOf.entry({ table }), RowOf.entry({ id }), RowsOpenOf],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const onTheWay = yield* Semaphore.make(WRITES_AT_ONCE)
			const rows = yield* RcMap.make({ lookup: (_id: string) => Semaphore.make(1) })
			return yield* withClient(
				(client, keyed) =>
					({ id, was, now }: { readonly id: string; readonly was: Cells; readonly now: Cells }) =>
						// what was typed is on this page alone until then: it goes on though the page is left
						outliving(
							Effect.scoped(
								Effect.gen(function* () {
									// Keep the row queue alive while waiting too. A busy row can occupy only one board slot.
									const queue = yield* RcMap.get(rows, id)
									return yield* queue.withPermits(1)(
										onTheWay.withPermits(1)(
											Effect.asVoid(
												keyed((key) =>
													untilAnswered(UiRpc.wrap(client.RowCells({ id, was, now, key }))),
												),
											),
										),
									)
								}),
							),
							Effect.void,
						),
			)
		}),
	)
}

/** Reads a table's rows again: after a write refused because someone else's landed first. */
export class RereadRows extends AppCommand.Service<RereadRows>()("kira/RereadRows", {
	args: { table: Id },
}) {
	static readonly layer = this.toLayer(Effect.succeed(({ table }) => RowsOf.invalidate({ table })))
}

/** A row's page reads its row again: someone else's write to a cell landed first. */
export class RereadRow extends AppCommand.Service<RereadRow>()("kira/RereadRow", {
	args: { id: Id },
}) {
	static readonly layer = this.toLayer(Effect.succeed(({ id }) => RowOf.invalidate({ id })))
}

/** Archives a row, or restores it. */
export class ArchiveRow extends AppCommand.Service<ArchiveRow>()("kira/ArchiveRow", {
	args: { table: Id, id: Id, archived: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// the row's own page reads it too: an archive from there shows there
	invalidates: ({ table, id }) => [
		RowsOf.entry({ table }),
		TableOf.entry({ id: table }),
		RowOf.entry({ id }),
		ArchivedRowsOf.entry({ table }),
		RowsOpenOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					Effect.asVoid(
						UiRpc.wrap(
							keyed((key) =>
								client.RowEdit({ id, field: "archived", was: !archived, to: archived, key }),
							),
						),
					),
		),
	)
}

/**
 * Archives rows of one table, or restores them, one write each in turn. A refusal stops there:
 * the rows before it are archived, and the table is read again either way.
 */
export class ArchiveRows extends AppCommand.Service<ArchiveRows>()("kira/ArchiveRows", {
	args: { table: Id, ids: Schema.Array(Id), archived: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ table, ids }) => [
		RowsOf.entry({ table }),
		TableOf.entry({ id: table }),
		...ids.map((id) => RowOf.entry({ id })),
		ArchivedRowsOf.entry({ table }),
		RowsOpenOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ ids, archived }) =>
					Effect.forEach(
						ids,
						(id) =>
							UiRpc.wrap(
								keyed((key) =>
									client.RowEdit({ id, field: "archived", was: !archived, to: archived, key }),
								),
							),
						{ discard: true },
					),
		),
	)
}

/** Archives a table, or restores it: its rows go and come back with it. */
export class ArchiveTable extends AppCommand.Service<ArchiveTable>()("kira/ArchiveTable", {
	args: { id: Id, archived: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ id }) => [TableOf.entry({ id }), TablesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					Effect.asVoid(
						UiRpc.wrap(
							keyed((key) =>
								client.TableEdit({ id, field: "archived", was: !archived, to: archived, key }),
							),
						),
					),
		),
	)
}

const sameView = Schema.toEquivalence(TableView)

/** Saves a table as a sheet: every row of it that the view shows, read here, however many the page has. */
export class DownloadTable extends AppCommand.Service<DownloadTable>()("kira/DownloadTable", {
	args: { id: Id, schema: Schema.Int, view: TableView },
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ id, schema, view }) =>
					UiRpc.wrap(
						Effect.gen(function* () {
							const { table, people, me } = yield* Effect.all({
								table: client.TableGet({ id }),
								people: client.People(),
								me: client.Me(),
							})
							const shown = table.views.find((each) => each.id === view.id)
							if (table.schema !== schema || shown === undefined || !sameView(shown, view)) {
								return yield* new Refused({
									tag: "Changed",
									message:
										"The table or view changed. Check the columns and filters before downloading again.",
								})
							}
							const rows: Array<DataRow> = []
							let after: string | null = null
							do {
								const page: typeof RowPage.Type = yield* client.RowList({
									table: id,
									take: ROWS_A_PAGE,
									...(after === null ? {} : { after }),
								})
								rows.push(...page.rows)
								after = page.next
							} while (after !== null)
							const called = {
								person: (email: string) =>
									people.find((each) => each.email === email)?.name ?? email,
								prefix: me.prefix,
							}
							yield* saveFile(
								`${table.title}.csv`,
								"text/csv",
								tableCsv(table, shown, rows, called),
							)
						}),
					),
		),
	)
}

/** Everything tables need, read and changed. */
export const TablesData = together(
	refreshed(TablesOf, "TableList"),
	refreshed(RowsOpenOf, "RowsOpen"),
	refreshed(RowCardsOf, "RowCards"),
	refreshed(TableOf, "TableGet"),
	refreshed(RowsOf, "RowList", "RowsMovedSince"),
	refreshed(ArchivedRowsOf, "RowList"),
	refreshed(RowOf, "RowGet"),
	held(CreateTable),
	held(DownloadTable),
	held(RenameTable),
	held(DiscardTable),
	held(AddField),
	held(EditField),
	held(ChangeTableView),
	held(AddTableView),
	held(AddRow),
	held(AddRows),
	held(UndoGridRows),
	held(SetCells),
	held(RereadRows),
	held(RereadRow),
	held(ArchiveRow),
	held(ArchiveRows),
	held(ArchiveTable),
)
