import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AUTOMATE, changeOf, openAutomate } from "../AutomateLink.ts"
import { AskAutomationsOn, RUN_AUTOMATION } from "../AutomationsOnAsked.ts"
import * as stylex from "@stylexjs/stylex"
import { ArchivedBanner, archivedWords as wordsOf } from "../ArchivedBanner.ts"
import { EditDoc, failureText } from "../Kira.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { ShareSheet } from "./ShareSheet.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, space } from "../ui/uicontext/components/tokens.stylex.ts"

// What is done to a design or a whiteboard as a file, from its own page: it is named, and it
// is archived or brought back. Rename opens the field the name is typed in where the name stands,
// in the page's header (FileTitle.ts): the page holds it, so the menu asks the page.

const FileMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	/** the board took the change, or said why not */
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** Restore, beside the word that the file is archived */
	ClickedRestore: {},
	/** the share sheet closed, or was asked for */
	ChangedSharing: { open: Schema.Boolean },
})

/** A way to save the file the page offers: its value comes back to the page when picked. */
const FileExport = Schema.Struct({
	value: Schema.String,
	label: Schema.String,
	disabled: Schema.Boolean,
	/** a choice of the page's that is on or off, not a way to save: shown with its check */
	checked: Schema.optional(Schema.Boolean),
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
	// a canvas page has no padded column to hold the banner: it takes the header's inset, and a
	// line parts it from the canvas
	banner: {
		flexShrink: 0,
		paddingBlock: space.sm,
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
})

/** What one file of each list is called in the banner. */
const WHAT = { designs: "design", whiteboards: "whiteboard" } as const

/**
 * What an archived file's page says where its menu was: its tools are gone, and this is why.
 * The words every archived thing here says, with Restore beside them.
 */
export const archivedWords = (list: "designs" | "whiteboards"): string => wordsOf(WHAT[list])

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
	model: Schema.Struct({ sharing: Schema.Boolean }),
	message: FileMenuMessage,
}).make({
	init: () => ({ sharing: false }),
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
						: value === "share"
							? $.evolve({ sharing: true })
							: value === RUN_AUTOMATION.value
								? $.run(
										Command.asNoop(
											AskAutomationsOn.make({
												of: { on: WHAT[$.props.list], record: $.props.id },
											}),
										),
									)
								: value === AUTOMATE.value
									? $.run(openAutomate(changeOf(WHAT[$.props.list], $.props.id)))
									: value === "archive"
										? $.set($.model).run(
												EditDoc.make({
													id: $.props.id,
													field: "archived",
													was: false,
													to: true,
												}).pipe(
													// SEEN: the page left for its list, with no word of what had happened and
													// no way back. The person stays: the page says it is archived, with Restore
													settled,
												),
											)
										: $.model,
			ChangedSharing: ({ open }) => $.evolve({ sharing: open }),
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
	view: (h, model) =>
		// an archived file can be looked at and not changed: said, with the one thing left to
		// do to it, as every archived thing here says it
		// SEEN across the apps: a record's page said it in the shared banner under its header, and
		// these two in a note where the menu was. One banner says it everywhere: the header's
		// page draws this over its canvas once the file is archived, and no menu in its header
		h.props.archived
			? h.div.attrs(sx(styles.banner)).children(
					ArchivedBanner(h, {
						what: WHAT[h.props.list],
						restore: { pressed: FileMenuMessage.ClickedRestore() },
					}),
				)
			: h.div.children(
					Menu(h, {
						key: "file",
						props: {
							label: "File",
							emphasis: "ghost",
							size: "sm",
							align: "end",
							entries: [
								{ _tag: "Item" as const, value: "rename", label: "Rename" },
								// the row after Rename in a design's menu and a whiteboard's alike: the ways to
								// save differ in number, and Archive was a different row in each
								{ _tag: "Item" as const, value: "archive", label: "Archive" },
								// a link anyone may open to look: only a design has a page to show one
								...(h.props.list === "designs"
									? [{ _tag: "Item" as const, value: "share", label: "Share…" }]
									: []),
								{ _tag: "Item" as const, ...RUN_AUTOMATION },
								{ _tag: "Item" as const, ...AUTOMATE },
								...(exportsOf(h.props).length > 0 ? [{ _tag: "Separator" as const }] : []),
								...exportsOf(h.props).map(({ checked, ...each }) =>
									checked === undefined
										? { _tag: "Item" as const, ...each }
										: { _tag: "Checkbox" as const, ...each, checked },
								),
							],
						},
						onEmit: only({
							RequestedPick: ({ value }) => FileMenuMessage.Picked({ value }),
							RequestedToggle: ({ value }) => FileMenuMessage.Picked({ value }),
						}),
					}),
					h.props.list === "designs" &&
						ShareSheet(h, {
							key: `share:${h.props.id}`,
							props: { id: h.props.id, open: model.sharing },
							onEmit: only({ Closed: () => FileMenuMessage.ChangedSharing({ open: false }) }),
						}),
				),
})
