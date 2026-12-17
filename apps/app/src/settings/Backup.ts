import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { bytesWords } from "../CodeFiles.ts"
import { DownloadBackup, WorkspaceSizeOf } from "../kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part, row } from "./parts.ts"

const BackupMessage = UiSchema.TaggedEnum({
	ClickedBackup: {},
	BackedUp: { error: Schema.NullOr(Schema.String) },
})

/** What a person reads of how full the database is: what happens at its limit once it is half full. */
export const sizeWords = (bytes: number): string =>
	`${bytesWords(bytes)} of ${bytesWords(DATABASE_MOST)}${
		bytes >= DATABASE_WARNS
			? ". When it is full, nothing more can be saved: tell whoever runs this workspace."
			: ""
	}`

/** Everything the workspace holds, as one file to keep. */
export const Backup = Html.component({
	name: "SettingsBackup",
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: BackupMessage,
	queries: { size: { query: WorkspaceSizeOf, args: () => ({}) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		BackupMessage.match(message, {
			ClickedBackup: () =>
				$.evolve({ error: null }).run(
					DownloadBackup.make({}).pipe(
						Command.map(({ error }) => BackupMessage.BackedUp({ error })),
					),
				),
			BackedUp: ({ error }) => $.evolve({ error }),
		}),
	view: (h, model) => {
		const bytes = Option.getOrUndefined(AsyncResult.value(h.queries.size))?.bytes ?? null
		return h.div
			.attrs(sx(part.section))
			.children(
				...header(
					h,
					"Backup",
					"Everything the workspace holds, as one file: issues, projects, people, history and code sessions. Keep it somewhere safe; a new, empty workspace can be restored from it before anyone joins.",
				),
				h.div
					.attrs(sx(part.card))
					.children(
						row(
							h,
							"Download a backup",
							null,
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", BackupMessage.ClickedBackup())
								.children("Download"),
						),
						bytes !== null &&
							row(
								h,
								"Database",
								h.span.attrs(sx(part.hint, part.hintWrap)).children(sizeWords(bytes)),
								null,
							),
					),
				failed(h, model.error),
			)
	},
})
