import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { MoveTo } from "./MoveTo.ts"

// What a doc's row in the sidebar offers at its end: "+", a new doc inside it, and "…" with Rename,
// Copy link, Move to… and Archive, each what the doc's own page does. This asks what needs asking
// (the new name, where it goes) and says up what was chosen: the list does it, since the row
// itself goes when its doc moves or is archived.

/** What is being asked about the doc: nothing, its new name, or where it goes. */
const Asking = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Name", { words: Schema.String }),
	Schema.TaggedStruct("Place", {}),
])
type Asking = typeof Asking.Type
const NOTHING: Asking = { _tag: "Nothing" }

const DocRowActionsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Picked: { value: Schema.String },
	TypedName: { words: Schema.String },
	SubmittedName: {},
	PickedPlace: { home: Schema.NullOr(Schema.String) },
	StoppedAsking: {},
})

/** What the list is asked to do with the doc. */
export const DocRowActionsEvents = UiSchema.TaggedEnum({
	AskedNewInside: {},
	AskedCopyLink: {},
	AskedArchive: {},
	Renamed: { to: Schema.String },
	/** where it goes: under a doc ("doc:<id>"), or to the top */
	Placed: { home: Schema.NullOr(Schema.String) },
	/** nothing was chosen: the button that asked is drawn anew, so the row takes the focus back */
	LetGo: {},
})

/** The menu's rows, as the doc's own page names them where it has them. */
const INSIDE = { _tag: "Item" as const, value: "inside", label: "New doc inside" }
const REST = [
	{ _tag: "Item" as const, value: "rename", label: "Rename…" },
	{ _tag: "Item" as const, value: "copy", label: "Copy link" },
	{ _tag: "Item" as const, value: "move", label: "Move to…" },
	{ _tag: "Separator" as const },
	{ _tag: "Item" as const, value: "archive", label: "Archive doc" },
]

const styles = stylex.create({
	root: { display: "flex", alignItems: "center" },
	// with a finger "…" has the new doc: two of these and the title don't fit a phone's drawer
	plus: { display: { default: "inline-flex", "@media (hover: none)": "none" } },
	name: {
		width: "100%",
		boxSizing: "border-box",
		height: density.field,
		paddingInline: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.controlLine,
		borderRadius: 6,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
})

export const DocRowActions = Html.component({
	name: "DocRowActions",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		/** what it sits under, as the board names it; null at the top */
		home: Schema.NullOr(Schema.String),
		/** whether a doc can go inside it: not at the deepest level */
		holds: Schema.Boolean,
	}),
	model: Schema.Struct({ asking: Asking }),
	message: DocRowActionsMessage,
	events: DocRowActionsEvents,
	// nothing is asked after Back, forward or a reload
	restore: false,
}).make({
	init: () => ({ asking: NOTHING }),
	update: ($, message) =>
		DocRowActionsMessage.match(message, {
			ClickedNew: () => $.emit(DocRowActionsEvents.AskedNewInside()),
			Picked: ({ value }) => {
				switch (value) {
					case "inside": {
						return $.emit(DocRowActionsEvents.AskedNewInside())
					}
					case "rename": {
						return $.evolve({ asking: { _tag: "Name", words: $.props.title } })
					}
					case "copy": {
						return $.emit(DocRowActionsEvents.AskedCopyLink())
					}
					case "move": {
						return $.evolve({ asking: { _tag: "Place" } })
					}
					case "archive": {
						return $.emit(DocRowActionsEvents.AskedArchive())
					}
					default: {
						return $.model
					}
				}
			},
			TypedName: ({ words }) => $.evolve({ asking: { _tag: "Name", words } }),
			SubmittedName: () => {
				const to = $.model.asking._tag === "Name" ? $.model.asking.words.trim() : ""
				const done = $.evolve({ asking: NOTHING })
				return to === ""
					? $.model
					: to === $.props.title
						? done
						: done.emit(DocRowActionsEvents.Renamed({ to }))
			},
			PickedPlace: ({ home }) =>
				$.evolve({ asking: NOTHING }).emit(DocRowActionsEvents.Placed({ home })),
			StoppedAsking: () => $.evolve({ asking: NOTHING }).emit(DocRowActionsEvents.LetGo()),
		}),
	view: (h, model) => {
		const { id, title, home, holds } = h.props
		const label = `Actions for ${title}`
		const asking = model.asking
		const plus =
			holds &&
			Button(h, { size: "sm", emphasis: "ghost", iconOnly: true, style: styles.plus })
				.attrs({
					"aria-label": `New doc inside ${title}`,
					title: "New doc inside",
					"data-opens-page": "",
				})
				.on("click", DocRowActionsMessage.ClickedNew())
				.children(FrameIcon(h, "plus", 14))
		return h.div.attrs(sx(styles.root)).children(
			plus,
			asking._tag === "Place"
				? MoveTo(h, {
						key: "place",
						props: { id, home, label, size: "sm" },
						onEmit: {
							Placed: ({ home: to }) => DocRowActionsMessage.PickedPlace({ home: to }),
							LetGo: () => DocRowActionsMessage.StoppedAsking(),
						},
					})
				: Menu(h, {
						key: "more",
						props: {
							label,
							iconOnly: true,
							emphasis: "ghost",
							size: "xs",
							align: "start",
							entries: [...(holds ? [INSIDE] : []), ...REST],
						},
						onEmit: only({ RequestedPick: ({ value }) => DocRowActionsMessage.Picked({ value }) }),
					}),
			asking._tag === "Name" &&
				Dialog(h, {
					key: "rename",
					open: true,
					onOpenChange: (open) => (open ? undefined : DocRowActionsMessage.StoppedAsking()),
					title: "Rename doc",
					size: "sm",
					onSubmit: DocRowActionsMessage.SubmittedName(),
					children: DialogBody(
						h,
						h.input
							.attrs({
								name: "title",
								"aria-label": "Doc name",
								maxlength: "256",
								autofocus: "",
								autocomplete: "off",
								...sx(styles.name),
							})
							.value(asking.words)
							.on("input", ({ value }) => DocRowActionsMessage.TypedName({ words: value })),
					),
					footer: [
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", DocRowActionsMessage.StoppedAsking())
							.children("Cancel"),
						Button(h, { size: "sm", tone: "primary", type: "submit" })
							.disabled(asking.words.trim() === "")
							.children("Rename"),
					],
				}),
		)
	},
})
