import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Menu as KitMenu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Imported, ImportMarkdown } from "./kira/Docs.ts"
import { AppRoute } from "./routes.ts"
import { sidebar, sidebarIcon } from "./Sidebar.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { itemsOf, menuPopupStyle, menuRows } from "./ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

// New doc, in the list docs and tables share: a split button. Its first part makes a doc, as
// "New issue" makes an issue; its caret opens the other two, a table and importing markdown. It
// says which was chosen; the list or page it is on makes it and goes to it. Importing markdown
// files is its own: it picks the files, makes a doc of each and opens the doc when it made one.

const NewEntryMessage = UiSchema.TaggedEnum({
	/** the button's first part: a doc, at once */
	ClickedDoc: {},
	Opened: {},
	Closed: {},
	Picked: { value: Schema.String },
	/** files chosen in the import picker, or dropped on the list */
	PickedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	Imported: { made: Imported },
})

const Files = Html.ref("NewEntry.files", "input")

const NewEntryEvents = UiSchema.TaggedEnum({ ChoseDoc: {}, ChoseTable: {} })

const ENTRIES: ReadonlyArray<MenuEntry> = [
	{
		_tag: "Item",
		value: "table",
		label: "Table",
		glyph: { _tag: "Text", text: "", icon: "table" },
	},
	{
		_tag: "Item",
		value: "import",
		label: "Import markdown…",
		glyph: { _tag: "Text", text: "", icon: "doc" },
	},
]

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	header: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	// the first part and the caret side by side, as one control
	group: { display: "flex", alignItems: "center" },
	row: { flexGrow: 1, minWidth: 0, paddingInlineStart: 8 },
	// the caret of a sidebar row: as tall as the row, as wide as its icon
	rowCaret: {
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: 28,
		height: density.navRow,
		borderRadius: 6,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	headerCaret: { paddingInline: 4, color: { default: color.muted, ":hover": color.fg } },
	// there for a screen reader and a test, not seen: the menu's item opens it
	files: {
		position: "absolute",
		width: 1,
		height: 1,
		overflow: "hidden",
		clip: "rect(0 0 0 0)",
		whiteSpace: "nowrap",
	},
})

export const NewEntry = Html.component({
	name: "NewEntry",
	reads: { looking: lookingSource },
	props: Schema.Struct({
		/** a row of the sidebar, or a button at a page's header */
		look: Schema.Literals(["row", "header"]),
		/** a project's page: what is imported is the project's */
		project: Schema.optional(Schema.String),
	}),
	// `picks` counts the picker's uses: each gets a new input, so the same file can be chosen again
	model: Schema.Struct({ open: Schema.Boolean, picks: Schema.Int }),
	message: NewEntryMessage,
	events: NewEntryEvents,
	// the menu is not open after Back, forward or a reload
	restore: false,
}).make({
	init: () => ({ open: false, picks: 0 }),
	update: ($, message) =>
		NewEntryMessage.match(message, {
			ClickedDoc: () => $.emit(NewEntryEvents.ChoseDoc()),
			Opened: () => $.evolve({ open: true }),
			Closed: () => $.evolve({ open: false }),
			Picked: ({ value }) =>
				value === "import"
					? $.evolve({ open: false }).run(HtmlCommand.showPicker(Files, () => Component.noop))
					: $.evolve({ open: false }).emit(NewEntryEvents.ChoseTable()),
			PickedFiles: ({ files }) =>
				files.length === 0
					? $.model
					: $.evolve({ picks: (picks) => picks + 1 }).run(
							ImportMarkdown.make({
								files,
								...($.props.project === undefined ? {} : { project: $.props.project }),
							}).pipe(Command.map((made) => NewEntryMessage.Imported({ made }))),
						),
			// one made opens; the others are in the list, and the files left out are named
			Imported: ({ made }) => {
				const left = made.failed.map(({ file, reason }) => `${file}: ${reason}`).join(" ")
				const [only] = made.ids
				const said =
					made.ids.length === 0
						? "Nothing was imported"
						: made.ids.length === 1
							? "Imported 1 doc"
							: `Imported ${made.ids.length} docs`
				const told = $.send(
					ToastProvider,
					showToast({
						id: "import-markdown",
						title: said,
						...(left === "" ? {} : { description: left }),
						variant: made.failed.length === 0 ? "success" : "danger",
					}),
				)
				return made.ids.length === 1 && only !== undefined && made.failed.length === 0
					? told.run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id: only } })).pipe(Command.asNoop),
						)
					: told
			},
		}),
	view: (h, model) =>
		h.div.children(
			!lookingOf(h) &&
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
							h.input
								.key(`files-${model.picks}`)
								.ref(Files)
								.attrs({
									type: "file",
									multiple: "",
									accept: ".md,.markdown,.mdown,.txt,text/markdown,text/plain",
									"aria-label": "Import markdown files",
									tabindex: "-1",
									...sx(styles.files),
								})
								.on("change", ({ files }) => NewEntryMessage.PickedFiles({ files })),
							h.props.look === "row"
								? h.div.attrs(sx(styles.group)).children(
										h.button
											.attrs({
												type: "button",
												"data-opens-page": "",
												...sx(sidebar.link, styles.row),
											})
											.on("click", NewEntryMessage.ClickedDoc())
											.children(sidebarIcon(h, "plus"), "New doc"),
										menu
											.trigger({ element: h.button })
											.attrs({ "aria-label": "New table or import", ...sx(styles.rowCaret) })
											.children(FrameIcon(h, "triangleDown", 14, "currentColor")),
									)
								: h.div.attrs(sx(styles.group)).children(
										Button(h, { size: "sm", emphasis: "ghost", style: styles.header })
											.on("click", NewEntryMessage.ClickedDoc())
											.children(FrameIcon(h, "plus"), "New doc"),
										menu
											.trigger({
												element: Button(h, {
													size: "sm",
													emphasis: "ghost",
													style: styles.headerCaret,
												}),
											})
											.attrs({ "aria-label": "New table or import" })
											.children(FrameIcon(h, "triangleDown", 14, "currentColor")),
									),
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
		),
})
