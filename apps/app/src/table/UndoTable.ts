import { TableView } from "@kira/board/TableViews"
import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { READ_BACK } from "../Archiving.ts"
import { ArchiveRows, ChangeTableView, settledAs } from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { plural } from "../Plural.ts"
import { failedToast } from "../Toasts.ts"
import { onToastAction, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"

const UNDO_VIEW = "table:undo-view"
const ViewText = Schema.fromJsonString(TableView)
export const undoViewAction = (table: string, view: TableView) => ({
	label: "Undo",
	event: UNDO_VIEW,
	detail: [table, Schema.encodeSync(ViewText)(view)],
})
const UNDO = "table:undo-rows"
const changeFields = {
	table: Schema.String,
	ids: Schema.Array(Schema.String),
	archived: Schema.Boolean,
}
export const rowArchiveFields = { ...changeFields, reason: Schema.NullOr(Schema.String) }
const Message = UiSchema.TaggedEnum({
	Pressed: changeFields,
	RestoreView: { table: Schema.String, view: TableView },
	RestoredView: { table: Schema.String, id: Schema.String, reason: Schema.NullOr(Schema.String) },
	RowsArchived: rowArchiveFields,
})

export const archiveRows = (change: Schema.Struct.Type<typeof changeFields>) =>
	ArchiveRows.make(change).pipe(
		settledAs((reason) => Message.RowsArchived({ ...change, reason })),
		Command.afterRefetch(READ_BACK),
	)

export const rowsArchivedToast = ({
	table,
	ids,
	archived,
	reason,
}: Schema.Struct.Type<typeof rowArchiveFields>) => {
	const id = `rows:archived:${table}`
	return reason === null
		? showToast({
				id,
				title: `${archived ? "Archived" : "Restored"} ${plural(ids.length, "row")}`,
				variant: "success",
				action: {
					label: "Undo",
					event: UNDO,
					detail: [table, archived ? "restore" : "archive", ...ids],
				},
			})
		: failedToast(
				id,
				archived ? "Couldn't archive every row" : "Couldn't restore every row",
				reason,
			)
}

export const UndoTable = Html.component({
	name: "UndoTable",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(UNDO_VIEW, ([table, written]) =>
			table === undefined
				? undefined
				: Option.match(Schema.decodeUnknownOption(ViewText)(written), {
						onNone: () => undefined,
						onSome: (view) => Message.RestoreView({ table, view }),
					}),
		),
		onToastAction(UNDO, ([table, action, ...ids]) =>
			table !== undefined && (action === "restore" || action === "archive") && ids.length > 0
				? Message.Pressed({ table, ids, archived: action === "archive" })
				: undefined,
		),
	],
	update: ($, message) =>
		Message.match(message, {
			Pressed: ({ table, ids, archived }) => $.run(archiveRows({ table, ids, archived })),
			RestoreView: ({ table, view: { id, ...as } }) =>
				$.run(
					ChangeTableView.make({ table, change: { _tag: "Added", view: id, as } }).pipe(
						settledAs((reason) => Message.RestoredView({ table, id, reason })),
						Command.afterRefetch(READ_BACK),
					),
				),
			RestoredView: ({ table, id, reason }) => {
				if (reason !== null) {
					return $.send(
						ToastProvider,
						failedToast(`view-restore:${table}`, "Couldn't restore the view", reason),
					)
				}
				return $.props.current === table
					? $.run(
							Router.replace(
								AppRoute,
								AppRoute.Table({ params: { id: table }, search: { view: id } }),
							).pipe(Command.asNoop),
						)
					: $.model
			},
			RowsArchived: (result) => $.send(ToastProvider, rowsArchivedToast(result)),
		}),
	view: (h) => h.span.attrs({ hidden: true }),
})
