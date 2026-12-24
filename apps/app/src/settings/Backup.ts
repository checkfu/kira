import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { DATABASE_MOST, DATABASE_WARNS } from "@kira/board/WorkspaceSize"
import type { WorkspaceSize } from "@kira/board/WorkspaceSize"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { bytesWords } from "../SizeWords.ts"
import { ago } from "../Dates.ts"
import { WorkspaceSizeOf } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { ButtonLink } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part, row } from "./parts.ts"

/** What a person reads of how full the database is: what happens at its limit once it is half full. */
export const sizeWords = (bytes: number): string =>
	`${bytesWords(bytes)} of ${bytesWords(DATABASE_MOST)}${
		bytes >= DATABASE_WARNS
			? ". When it is full, nothing more can be saved: tell whoever runs this workspace."
			: ""
	}`

/** What a person reads of the backup kept every day: when the last was, and how large. */
const backupWords = ({ backup }: WorkspaceSize, now: number | null): string =>
	backup === null ? "None yet" : `${ago(backup.at, now)}, ${bytesWords(backup.bytes)}`

export const Backup = Html.component({
	name: "SettingsBackup",
	reads: { now: nowSource },
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({}),
	queries: { size: { query: WorkspaceSizeOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $,
	view: (h) => {
		const size = Option.getOrUndefined(AsyncResult.value(h.queries.size))
		const bytes = size?.bytes ?? null
		return h.div
			.attrs(sx(part.section))
			.children(
				...header(
					h,
					"Backup",
					"Your personal backup excludes direct conversations you’re not part of and other people’s chats with bots. What was said in coding sessions and in your chats with bots is in it. Uploaded files stay in R2. Keep the file somewhere safe. The whole workspace is also backed up every day, for whoever deploys it to recover from.",
				),
				h.div
					.attrs(sx(part.card))
					.children(
						row(
							h,
							"Download a backup",
							null,
							ButtonLink(h, "/api/backup", { size: "sm", emphasis: "outline" })
								.attrs({ download: "" })
								.children("Download"),
						),
						row(
							h,
							"Download all docs",
							h.span
								.attrs(sx(part.hint, part.hintWrap))
								.children("As Markdown, in folders as they are here, with the files they name."),
							ButtonLink(h, "/api/export/docs", { size: "sm", emphasis: "outline" })
								.attrs({ download: "", "aria-label": "Download all docs" })
								.children("Download"),
						),
						row(
							h,
							"Export workspace",
							h.span
								.attrs(sx(part.hint, part.hintWrap))
								.children(
									"What you can read here, for other tools: docs and channels as Markdown, tables and issues as CSV, and the files they name.",
								),
							ButtonLink(h, "/api/export", { size: "sm", emphasis: "outline" })
								.attrs({ download: "", "aria-label": "Export workspace" })
								.children("Export"),
						),
						size !== undefined &&
							row(
								h,
								"Last daily backup",
								h.span.attrs(sx(part.hint, part.hintWrap)).children(backupWords(size, nowOf(h))),
								null,
							),
						(size?.files?.missing ?? 0) > 0 &&
							row(
								h,
								"Missing files",
								h.span
									.attrs(sx(part.hint, part.hintWrap))
									.children(
										`${size?.files?.missing} of the uploaded files can’t be found: tell whoever runs this workspace.`,
									),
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
			)
	},
})
