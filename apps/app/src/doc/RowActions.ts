import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Docs } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { NONE } from "../PropertyPickers.ts"
import { text } from "../text.stylex.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ChoicePicker, choicePickerStyle } from "../ui/uicontext/components/ChoicePicker.ts"
import { choiceItems } from "../ui/uicontext/components/Detail.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { parentField } from "./Details.ts"

// What a doc's row in the sidebar offers at its end: "+", a new doc inside it, and "…" with Rename,
// Copy link, Move to… and Archive, each what the doc's own page does. This asks what needs asking
// (the new name, where it goes) and says up what was chosen: the list does it, since the row
// itself goes when its doc moves or is archived.

/** What is being asked about the doc: nothing, its new name, or where it goes. */
const Asking = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Name", { words: Schema.String }),
	Schema.TaggedStruct("Place", { query: Schema.String }),
])
type Asking = typeof Asking.Type
const NOTHING: Asking = { _tag: "Nothing" }

const DocRowActionsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Picked: { value: Schema.String },
	TypedName: { words: Schema.String },
	SubmittedName: {},
	TypedPlace: { query: Schema.String },
	PickedPlace: { value: Schema.String },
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
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		overflow: "visible",
	},
	name: {
		width: "100%",
		boxSizing: "border-box",
		height: 32,
		paddingInline: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.controlLine,
		borderRadius: 6,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.base,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
})

export const DocRowActions = Html.component({
	name: "DocRowActions",
	reads: { locale: localeSource, now: nowSource },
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
	// every doc, for Move to…: read once for the list this row is in
	queries: { docs: { query: Docs, args: () => ({ filter: { kind: "doc" as const } }) } },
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
						return $.evolve({ asking: { _tag: "Place", query: "" } })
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
			TypedPlace: ({ query }) => $.evolve({ asking: { _tag: "Place", query } }),
			PickedPlace: ({ value }) => {
				const home = value === NONE ? null : value
				const done = $.evolve({ asking: NOTHING })
				return home === $.props.home ? done : done.emit(DocRowActionsEvents.Placed({ home }))
			},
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
		/** The docs it can go under, from where "…" was: picking one, or no parent, moves it. */
		const place = (query: string) => {
			const field = parentField(
				Option.getOrElse(AsyncResult.value(h.queries.docs), () => []),
				id,
				null,
				nowOf(h),
			)
			return KitMenu(h, {
				key: "place",
				props: {
					open: true,
					items: choiceItems(field, home, NONE),
					query,
					autoHighlight: "always",
					side: "bottom",
					align: "start",
					sideOffset: 4,
				},
				onEmit: only({
					RequestedClose: ({ reason }) =>
						reason === "item-press" ? undefined : DocRowActionsMessage.StoppedAsking(),
					RequestedQuery: ({ query: typed }) => DocRowActionsMessage.TypedPlace({ query: typed }),
					Picked: ({ value }) => DocRowActionsMessage.PickedPlace({ value }),
				}),
				view: (menu) =>
					h.div.children(
						menu
							.trigger({
								element: Button(h, { size: "sm", emphasis: "ghost", iconOnly: true }).attrs({
									"aria-label": label,
								}),
							})
							.children(FrameIcon(h, "more", 14)),
						menu
							.positioner(h.div)
							.attrs(sx(styles.positioner))
							.children(
								menu
									.popup(h.div)
									.attrs(sx(choicePickerStyle.popup))
									.children(
										...ChoicePicker(h, menu, {
											label: "Move to",
											placeholder: "Move to…",
											items: choiceItems(field, home, NONE).map((item) => ({
												...item,
												hint: field.options?.find((option) => option.value === item.value)?.hint,
											})),
											none: NONE,
											empty: "No matches",
										}),
									),
							),
					),
			})
		}
		return h.div.attrs(sx(styles.root)).children(
			plus,
			asking._tag === "Place"
				? place(asking.query)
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
