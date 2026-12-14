import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditDoc, failureText } from "../Kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// What is done to a design or a whiteboard as a file, from its own page: it is named, and it
// is archived or brought back. The menu gives way to a field while the name is typed: Enter or
// leaving the field keeps the name, Escape leaves it as it was.

/**
 * The menu, or the name being typed in its place. The typing holds the name the field opened
 * on: that is the name the person saw and is replacing, whatever the file is called by the time
 * they press Enter. Saved against it, a name someone else gave meanwhile is not written over:
 * the board refuses the change and says so.
 */
const Naming = UiSchema.TaggedEnum({
	Menu: {},
	Typing: { was: Schema.String },
})

/** The field the name is typed in: it is given the caret, its words picked, each time it opens. */
const NameField = Html.ref("FileMenu.name", "input")

const FileMenuMessage = UiSchema.TaggedEnum({
	/** the name's field took the caret, or was not there to take it */
	Opened: {},
	Picked: { value: Schema.String },
	Named: { name: Schema.String },
	Canceled: {},
	/** Enter in the name's field: the name is done, changed or not */
	Entered: {},
	/** the caret left the name's field */
	Left: {},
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

/** What the menu tells the page: one of its ways to save was picked. */
const FileMenuEvents = UiSchema.TaggedEnum({ PickedExport: { value: Schema.String } })

/** What the name typed asks: nothing when it is empty or the same, else the new name. */
export const renamed = (was: string, typed: string): string | null => {
	const to = typed.trim()
	return to === "" || to === was ? null : to
}

const styles = stylex.create({
	name: { width: 200, maxWidth: "40vw", boxSizing: "border-box" },
	// the word and the menu sit as one of the header's actions
	withWord: { display: "inline-flex", alignItems: "center", gap: 8 },
	word: { color: color.muted, fontSize: 12, whiteSpace: "nowrap" },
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
	model: Schema.Struct({ naming: Naming }),
	message: FileMenuMessage,
}).make({
	init: () => ({ naming: Naming.Menu() }),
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
						? // by a command, not the autofocus attribute: a page honours that once, so the second
							// Rename would leave the caret on the page. The name is picked: typing replaces it
							$.evolve({ naming: Naming.Typing({ was: $.props.title }) }).run(
								HtmlCommand.focus(NameField, () => FileMenuMessage.Opened()),
								HtmlCommand.select(NameField, () => FileMenuMessage.Opened()),
							)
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
			Named: ({ name }) => {
				const naming = $.model.naming
				if (naming._tag !== "Typing") {
					return $.model
				}
				const to = renamed(naming.was, name)
				return to === null
					? $.evolve({ naming: Naming.Menu() })
					: $.evolve({ naming: Naming.Menu() }).run(
							EditDoc.make({ id: $.props.id, field: "title", was: naming.was, to }).pipe(settled),
						)
			},
			Canceled: () => $.evolve({ naming: Naming.Menu() }),
			// Enter takes the caret out of the field: a changed name is said by the field as it
			// goes, as on any leaving, and the menu comes back whether it changed or not
			Entered: () =>
				$.set($.model).run(HtmlCommand.blur(NameField, () => FileMenuMessage.Opened())),
			// left with the name as it was, the field says nothing: the menu comes back all the
			// same, or a phone, which has no Escape, would have no way out of it
			Left: () => $.evolve({ naming: Naming.Menu() }),
			Opened: () => $.model,
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.set($.model).send(
							ToastProvider,
							showToast({ id: "file:refused", title: reason, variant: "danger" }),
						),
		})
	},
	view: (h, model) =>
		Naming.match(model.naming, {
			Typing: ({ was }) =>
				Input(h, { style: styles.name })
					.key("name")
					.ref(NameField)
					.attrs({ "aria-label": "Name", value: was, maxlength: "256" })
					.on("change", ({ value }) => FileMenuMessage.Named({ name: value }))
					.on("blur", FileMenuMessage.Left())
					.on("keydown", ({ key }) =>
						key === "Escape"
							? FileMenuMessage.Canceled()
							: key === "Enter"
								? FileMenuMessage.Entered()
								: undefined,
					),
			Menu: () =>
				// an archived file can be looked at and not changed: said, with the one thing left to
				// do to it, as every archived thing here says it
				h.props.archived
					? h.span
							.attrs({ role: "status", ...sx(styles.withWord) })
							.children(
								h.span.key("archived").attrs(sx(styles.word)).children(archivedWords(h.props.list)),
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
		}),
})
