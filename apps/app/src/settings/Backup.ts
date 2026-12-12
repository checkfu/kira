import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { DownloadBackup } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { failed, header, part, row } from "./parts.ts"

const BackupMessage = UiSchema.TaggedEnum({
	ClickedBackup: {},
	BackedUp: { error: Schema.NullOr(Schema.String) },
})

/** Everything the workspace holds, as one file to keep. */
export const Backup = Html.component({
	name: "SettingsBackup",
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: BackupMessage,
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
	view: (h, model) =>
		h.div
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
					),
				failed(h, model.error),
			),
})
