import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditDoc, failureText } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// What is done to a design or a whiteboard as a file, from its own page: it is named, and it
// is archived or brought back. Rename opens the field the name is typed in where the name stands,
// in the page's header (FileTitle.ts): the page holds it, so the menu asks the page.

const FileMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	/** the board took the change, or said why not */
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** Restore, beside the word that the file is archived */
	ClickedRestore: {},
})

/** A way to save the file the page offers: its value comes back to the page when picked. */
const FileExport = Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	disabled: Schema.Boolean,
})

const exportsOf = (props: {
	readonly exports?: ReadonlyArray<typeof FileExport.Type> | undefined
}) => props.exports ?? []

/** What the menu tells the page: one of its ways to save was picked, or Rename was. */
const FileMenuEvents = UiSchema.TaggedEnum({
	PickedExport: { value: Schema.String },
	/** Rename was: the field opens on the name the menu was shown with */
	PickedRename: { was: Schema.String },
})

const styles = stylex.create({
	// the word and the menu sit as one of the header's actions
	withWord: { display: "inline-flex", alignItems: "center", gap: 8 },
	word: { color: color.muted, fontSize: 12, whiteSpace: "nowrap" },
	// SEEN at 390 wide: the sentence pushed Comments off the screen. A phone's header has room
	// for Restore alone, which says as much
	wordWide: { display: { default: "inline", "@media (max-width: 639px)": "none" } },
})

/**
 * What an archived file's page says where its menu was: its tools are gone, and this is why.
 * The words every archived thing here says, with Restore beside them.
 */
export const archivedWords = (list: "designs" | "whiteboards"): string =>
	list === "designs" ? "This design is archived." : "This whiteboard is archived."

export const FileMenu = Html.component({
	name: "FileMenu",
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		archived: Schema.Boolean,
		/** which list the file is one of: what its page calls it once it is archived */
		list: Schema.Literals(["designs", "whiteboards"]),
		/** the page's ways to save what it shows, under the name: a picture, its HTML */
		exports: Schema.optional(Schema.Array(FileExport)),
	}),
	events: FileMenuEvents,
	model: Schema.Struct({}),
	message: FileMenuMessage,
}).make({
	init: () => ({}),
	update: ($, message) => {
		const settled = Command.match({
			onSuccess: () => FileMenuMessage.Settled({ reason: null }),
			onFailure: (failure: Parameters<typeof failureText>[0]) =>
				FileMenuMessage.Settled({ reason: failureText(failure) }),
		})
		return FileMenuMessage.match(message, {
			Picked: ({ value }) =>
				exportsOf($.props).some((each) => each.value === value)
					? $.emit(FileMenuEvents.PickedExport({ value }))
					: value === "rename"
						? $.emit(FileMenuEvents.PickedRename({ was: $.props.title }))
						: value === "archive"
							? $.set($.model).run(
									EditDoc.make({ id: $.props.id, field: "archived", was: false, to: true }).pipe(
										// SEEN: the page left for its list, with no word of what had happened and
										// no way back. The person stays: the page says it is archived, with Restore
										settled,
									),
								)
							: $.model,
			ClickedRestore: () =>
				$.set($.model).run(
					EditDoc.make({ id: $.props.id, field: "archived", was: true, to: false }).pipe(settled),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.set($.model).send(
							ToastProvider,
							showToast({ id: "file:refused", title: reason, variant: "danger" }),
						),
		})
	},
	view: (h) =>
		// an archived file can be looked at and not changed: said, with the one thing left to
		// do to it, as every archived thing here says it
		h.props.archived
			? h.span
					.attrs({ role: "status", ...sx(styles.withWord) })
					.children(
						h.span
							.key("archived")
							.attrs(sx(styles.word, styles.wordWide))
							.children(archivedWords(h.props.list)),
						Button(h, { size: "sm", emphasis: "ghost" })
							.key("restore")
							.on("click", FileMenuMessage.ClickedRestore())
							.children("Restore"),
					)
			: Menu(h, {
					key: "file",
					props: {
						label: "File",
						emphasis: "ghost",
						size: "sm",
						align: "end",
						entries: [
							{ _tag: "Item" as const, value: "rename", label: "Rename" },
							{ _tag: "Separator" as const },
							...exportsOf(h.props).map((each) => ({ _tag: "Item" as const, ...each })),
							...(exportsOf(h.props).length > 0 ? [{ _tag: "Separator" as const }] : []),
							{ _tag: "Item" as const, value: "archive", label: "Archive" },
						],
					},
					onEmit: only({ RequestedPick: ({ value }) => FileMenuMessage.Picked({ value }) }),
				}),
})
