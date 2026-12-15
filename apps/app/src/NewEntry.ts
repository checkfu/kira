import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { sidebar, sidebarIcon } from "./Sidebar.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { itemsOf, menuPopupStyle, menuRows } from "./ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// New, in the list docs and tables share: one button whose menu offers a doc or a table. It says
// which was chosen; the list or page it is on makes it and goes to it.

const NewEntryMessage = UiSchema.TaggedEnum({
	Opened: {},
	Closed: {},
	Picked: { value: Schema.String },
})

export const NewEntryEvents = UiSchema.TaggedEnum({ ChoseDoc: {}, ChoseTable: {} })

const ENTRIES: ReadonlyArray<MenuEntry> = [
	{ _tag: "Item", value: "doc", label: "Doc", glyph: { _tag: "Text", text: "", icon: "doc" } },
	{
		_tag: "Item",
		value: "table",
		label: "Table",
		glyph: { _tag: "Text", text: "", icon: "table" },
	},
]

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	header: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: text.base,
		fontWeight: 500,
		gap: 6,
	},
	row: { width: "100%", paddingInlineStart: 8 },
})

export const NewEntry = Html.component({
	name: "NewEntry",
	props: Schema.Struct({
		/** a row of the sidebar, or a button at a page's header */
		look: Schema.Literals(["row", "header"]),
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: NewEntryMessage,
	events: NewEntryEvents,
	// the menu is not open after Back, forward or a reload
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		NewEntryMessage.match(message, {
			Opened: () => $.evolve({ open: true }),
			Closed: () => $.evolve({ open: false }),
			Picked: ({ value }) =>
				$.evolve({ open: false }).emit(
					value === "table" ? NewEntryEvents.ChoseTable() : NewEntryEvents.ChoseDoc(),
				),
		}),
	view: (h, model) =>
		KitMenu(h, {
			props: {
				open: model.open,
				items: itemsOf(ENTRIES),
				side: "bottom",
				align: h.props.look === "row" ? "start" : "end",
				sideOffset: 4,
			},
			onEmit: {
				RequestedOpen: () => NewEntryMessage.Opened(),
				RequestedClose: () => NewEntryMessage.Closed(),
				Picked: ({ value }) => NewEntryMessage.Picked({ value }),
				Highlighted: () => undefined,
				RequestedQuery: () => undefined,
				Settled: () => undefined,
			},
			view: (menu) =>
				h.div.children(
					h.props.look === "row"
						? menu
								.trigger({ element: h.button })
								.attrs(sx(sidebar.link, styles.row))
								.children(sidebarIcon(h, "plus"), "New")
						: menu
								.trigger({
									element: Button(h, { size: "sm", emphasis: "ghost", style: styles.header }),
								})
								.children(FrameIcon(h, "plus"), "New"),
					menu
						.positioner(h.div)
						.attrs(sx(menuPopupStyle.positioner))
						.children(
							menu
								.popup(h.div)
								// either choice opens a page of its own: a phone's drawer gets out of its way
								.attrs({ "data-opens-page": "", ...sx(menuPopupStyle.popup) })
								.children(
									...(menu.mounted || model.open
										? menuRows(h, menu, ENTRIES, {
												submenu: null,
												pick: (value) => NewEntryMessage.Picked({ value }),
												openSubmenu: () => NewEntryMessage.Opened(),
												closeSubmenu: () => NewEntryMessage.Closed(),
											})
										: []),
								),
						),
				),
		}),
})
