import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ago } from "./Dates.ts"
import { actorName, actorsOf, BotNames, Bots, ChannelFilesOf, People } from "./Kira.ts"
import { nowOf, nowSource } from "./Now.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { FileList } from "./ui/uicontext/components/FileList.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Popover, PopoverTrigger } from "./ui/uicontext/components/Popover.ts"
import { headerPopover } from "./HeaderPopover.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { fileHref } from "./thread/PictureViewer.ts"

// A channel's files, in one list: what was sent there, newest first, each with who sent it and when.
// It reads the files on the channel's messages, so a direct conversation lists only to its people.

const styles = stylex.create({
	panel: { inlineSize: "min(92vw, 360px)", maxBlockSize: "60vh", overflowY: "auto", padding: 8 },
})

const ChannelFilesMessage = UiSchema.TaggedEnum({ Toggled: { open: Schema.Boolean } })

export const ChannelFiles = Html.component({
	name: "ChannelFiles",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ channel: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: ChannelFilesMessage,
	queries: {
		// who sent each: a person, or a bot acting for one, named as every screen names them
		people: { query: People, args: ({ model }) => (model.open ? {} : undefined) },
		bots: { query: Bots, args: ({ model }) => (model.open ? {} : undefined) },
		named: { query: BotNames, args: ({ model }) => (model.open ? {} : undefined) },
		files: {
			query: ChannelFilesOf,
			args: ({ model, props }) => (model.open ? { id: props.channel } : undefined),
		},
	},
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		ChannelFilesMessage.match(message, { Toggled: ({ open }) => $.evolve({ open }) }),
	view: (h, model) => {
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const files = Option.getOrUndefined(AsyncResult.value(h.queries.files))
		const now = nowOf(h)
		return h.div.children(
			PopoverTrigger(h, {
				target: "channel-files",
				style: buttonStyle({
					size: "sm",
					emphasis: "ghost",
					iconOnly: true,
					style: headerPopover.button,
				}),
			})
				.attrs({ "aria-label": "Files in this conversation", title: "Files in this conversation" })
				.children(FrameIcon(h, "attach", 15)),
			Popover(h, {
				id: "channel-files",
				open: model.open,
				onToggle: (open) => ChannelFilesMessage.Toggled({ open }),
				placement: "bottom-end",
				style: headerPopover.fit,
				label: "Files in this conversation",
				children: [
					h.div.attrs(sx(styles.panel)).children(
						files === undefined
							? h.p.children("Reading…")
							: FileList(h, {
									label: "Files sent here",
									empty: "A file sent in a message shows here.",
									files: files.map((file) => ({
										id: file.id,
										name: file.name,
										size: file.size,
										href: fileHref(file),
										source: actorName(actors, { by: file.uploader }),
										detail: ago(file.uploadedAt, now),
									})),
								}),
					),
				],
			}),
		)
	},
})
