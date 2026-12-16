import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { RenameEvents, RenameFileDialog } from "./RenameFile.ts"

// What a design's or a whiteboard's row offers at its end, where it is listed: "…" with Rename,
// Duplicate and Archive. A list's own rows offer the same from a right click (DocsPage).

/** What a pick asks for: the value of each entry. */
export const RENAME = "rename"
export const DUPLICATE = "duplicate"
export const ARCHIVE = "archive"

/** The entries of the menu, by the words the rest of the app uses for them. */
export const FILE_ENTRIES = [
	{ _tag: "Item" as const, value: RENAME, label: "Rename" },
	{ _tag: "Item" as const, value: DUPLICATE, label: "Duplicate" },
	{ _tag: "Item" as const, value: ARCHIVE, label: "Archive" },
]

const FileRowMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	ClosedRename: {},
})

/** What the list is asked to do: the rename is made here, the rest is the list's. */
export const FileRowActionsEvents = UiSchema.TaggedEnum({
	AskedDuplicate: {},
	AskedArchive: {},
})

const styles = stylex.create({
	root: { display: "flex", alignItems: "center" },
})

export const FileRowActions = Html.component({
	name: "FileRowActions",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String, title: Schema.String, noun: Schema.String }),
	model: Schema.Struct({ renaming: Schema.Boolean }),
	message: FileRowMessage,
	events: FileRowActionsEvents,
	// nothing is asked after Back, forward or a reload
	restore: false,
}).make({
	init: () => ({ renaming: false }),
	update: ($, message) =>
		FileRowMessage.match(message, {
			Picked: ({ value }) => {
				switch (value) {
					case RENAME:
						return $.evolve({ renaming: true })
					case DUPLICATE:
						return $.emit(FileRowActionsEvents.AskedDuplicate())
					case ARCHIVE:
						return $.emit(FileRowActionsEvents.AskedArchive())
					default:
						return $.model
				}
			},
			ClosedRename: () => $.evolve({ renaming: false }),
		}),
	view: (h, model) =>
		h.div.attrs(sx(styles.root)).children(
			Menu(h, {
				key: "more",
				props: {
					label: `Actions for ${h.props.title}`,
					iconOnly: true,
					emphasis: "ghost",
					size: "xs",
					align: "start",
					entries: FILE_ENTRIES,
				},
				onEmit: only({ RequestedPick: ({ value }) => FileRowMessage.Picked({ value }) }),
			}),
			model.renaming &&
				RenameFileDialog(h, {
					key: "rename",
					props: { id: h.props.id, was: h.props.title, noun: h.props.noun },
					onEmit: (event) =>
						RenameEvents.match(event, { Closed: () => FileRowMessage.ClosedRename() }),
				}),
		),
})
