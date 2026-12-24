import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { BACKUP_WARNS, DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import type { WorkspaceSize } from "@kira/board/WorkspaceSize"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { bytesWords } from "../CodeFiles.ts"
import { ago } from "../Dates.ts"
import { DownloadBackup, WorkspaceSizeOf } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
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

/** What a person reads of the backup kept every day: when the last was, how large, and that one may not fit. */
const backupWords = ({ backup, bytes }: WorkspaceSize, now: number | null): string =>
	`${backup === null ? "None yet" : `${ago(backup.at, now)}, ${bytesWords(backup.bytes)}`}${
		bytes !== null && bytes >= BACKUP_WARNS
			? ". A backup is made in memory, so one of a workspace this large may fail. Its owner is told in the inbox after a day without one."
			: ""
	}`

export const Backup = Html.component({
	name: "SettingsBackup",
	reads: { now: nowSource },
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
		const size = Option.getOrUndefined(AsyncResult.value(h.queries.size))
		const bytes = size?.bytes ?? null
		return h.div
			.attrs(sx(part.section))
			.children(
				...header(
					h,
					"Backup",
					"Your personal backup excludes direct conversations you’re not part of and other people’s chats with bots. What was said in coding sessions and in your chats with bots is in it. Uploaded files stay in R2. Keep the JSON file somewhere safe. The whole workspace is also backed up every day, for whoever deploys it to recover from.",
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
						size !== undefined &&
							row(
								h,
								"Last daily backup",
								h.span.attrs(sx(part.hint, part.hintWrap)).children(backupWords(size, nowOf(h))),
								null,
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
