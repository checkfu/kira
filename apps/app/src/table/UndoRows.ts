import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { READ_BACK } from "../Archiving.ts"
import { ArchiveRows, settledAs } from "../Kira.ts"
import { plural } from "../Plural.ts"
import { failedToast } from "../Toasts.ts"
import { onToastAction, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"

const UNDO = "table:undo-rows"
const changeFields = {
	table: Schema.String,
	ids: Schema.Array(Schema.String),
	archived: Schema.Boolean,
}
export const rowArchiveFields = { ...changeFields, reason: Schema.NullOr(Schema.String) }
const Message = UiSchema.TaggedEnum({
	Pressed: changeFields,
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

export const UndoRows = Html.component({
	name: "UndoRows",
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(UNDO, ([table, action, ...ids]) =>
			table !== undefined && (action === "restore" || action === "archive") && ids.length > 0
				? Message.Pressed({ table, ids, archived: action === "archive" })
				: undefined,
		),
	],
	update: ($, message) =>
		Message.match(message, {
			Pressed: ({ table, ids, archived }) => $.run(archiveRows({ table, ids, archived })),
			RowsArchived: (result) => $.send(ToastProvider, rowsArchivedToast(result)),
		}),
	view: (h) => h.span.attrs({ hidden: true }),
})
