import { changedViews, NewView, TableView, TableViews, VIEWS_A_TABLE } from "@kira/board/TableViews"
import type { ViewChange, ViewLayout } from "@kira/board/TableViews"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SortableList } from "effect/ui/kit"
import { READ_BACK } from "../Archiving.ts"
import { AddTableView, ChangeTableView, failureText } from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { pillStyle } from "../ui/uicontext/components/PillRow.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { onToastAction, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { color, space } from "../ui/uicontext/components/tokens.stylex.ts"

// A table's views, a tab each: links, so each has an address of its own, the first being the
// table's. A tab is dragged to another place. The one shown has a menu that renames, copies, moves and
// deletes it; + makes another. They are
// the table's, for everyone, and a deleted one is brought back by its toast's Undo.

const styles = stylex.create({
	row: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	link: { textDecoration: "none" },
	// a dragged tab follows the pointer, and the one it would land beside is marked on that side
	tab: {
		translate: { default: null, ":is([data-dragging])": "var(--sortable-drag-x) 0" },
		zIndex: { default: null, ":is([data-dragging])": 1 },
		boxShadow: {
			default: null,
			':is([data-drop-position="before"])': `-2px 0 0 ${color.accent}`,
			':is([data-drop-position="after"])': `2px 0 0 ${color.accent}`,
		},
	},
	// many views scroll sideways in their own box, and what stands beside them stays
	scroll: { minInlineSize: 0, overflowX: "auto", scrollbarWidth: "none" },
})

/** What a view's tab says. */
export const viewName = (view: TableView): string =>
	view.name === "" ? (view.layout === "board" ? "Board" : "All rows") : view.name

/** The address of one of a table's views: the table's own for its first. */
export const viewRoute = (table: string, views: ReadonlyArray<TableView>, view: string) =>
	AppRoute.Table({
		params: { id: table },
		search: views[0]?.id === view ? {} : { view },
	})

/** A name no view here has: "Board", then "Board 2". */
export const freshName = (views: ReadonlyArray<TableView>, name: string): string => {
	const taken = new Set(views.map(viewName))
	let n = 2
	if (!taken.has(name)) {
		return name
	}
	while (taken.has(`${name} ${n}`)) {
		n += 1
	}
	return `${name} ${n}`
}

const PLAIN: NewView = {
	name: "",
	layout: "grid",
	order: [],
	hidden: [],
	widths: {},
	filters: [],
	sort: [],
	group: null,
}

const Naming = UiSchema.TaggedEnum({
	Shut: {},
	Open: { view: Schema.String, name: Schema.String },
})

const Message = UiSchema.TaggedEnum({
	PickedNew: { value: Schema.String },
	PickedMenu: { value: Schema.String },
	/** a tab dropped at another place: from and to, as places in the row */
	Dragged: { from: Schema.Number, to: Schema.Number },
	TypedName: { name: Schema.String },
	ClosedNaming: {},
	SubmittedName: {},
	/** a view is made: the page goes to it */
	Made: { id: Schema.String },
	Deleted: { view: TableView },
	/** Undo on the toast of a deleted view */
	BroughtBack: { view: TableView },
	Done: {},
	Refused: { reason: Schema.String },
})

const deletedEvent = (table: string) => `table-view-deleted:${table}`
const ViewText = Schema.fromJsonString(TableView)

/** The views' tabs, at the start of the table's toolbar. */
export const ViewTabs = Html.component({
	name: "TableViewTabs",
	props: Schema.Struct({
		table: Schema.String,
		views: TableViews,
		/** the view shown */
		current: Schema.String,
		/** the layouts a new view may have: a board only where there is a status to draw it by */
		boards: Schema.Boolean,
		/** an archived table's views are read, not changed */
		archived: Schema.Boolean,
	}),
	model: Schema.Struct({ naming: Naming, error: Schema.NullOr(Schema.String) }),
	message: Message,
}).make({
	init: () => ({ naming: Naming.Shut(), error: null }),
	subscriptions: ($) => [
		onToastAction(deletedEvent($.props.table), ([written]) =>
			Option.match(Schema.decodeUnknownOption(ViewText)(written), {
				onNone: () => undefined,
				onSome: (view) => Message.BroughtBack({ view }),
			}),
		),
	],
	update: ($, message) => {
		const { table, views } = $.props
		const current = views.find((view) => view.id === $.props.current)
		const change = (what: ViewChange, done: typeof Message.Type) =>
			ChangeTableView.make({ table, change: what }).pipe(
				Command.match({
					onSuccess: () => done,
					onFailure: (failure) => Message.Refused({ reason: failureText(failure) }),
				}),
			)
		const make = (as: NewView) =>
			$.evolve({ error: null }).run(
				AddTableView.make({ table, as }).pipe(
					Command.match({
						onSuccess: (id) => Message.Made({ id }),
						onFailure: (failure) => Message.Refused({ reason: failureText(failure) }),
					}),
					Command.afterRefetch(READ_BACK),
				),
			)
		const goTo = (id: string) =>
			Router.replace(AppRoute, viewRoute(table, views, id)).pipe(Command.as(Message.Done()))
		/** The view at one place in the row moved to another; the page goes on showing what it shows. */
		const place = (from: number, to: number) => {
			const view = views[from]
			if (view === undefined || to < 0 || to >= views.length || from === to) {
				return $.model
			}
			const others = views.filter((each) => each !== view)
			const what: ViewChange = { _tag: "Placed", view: view.id, after: others[to - 1]?.id ?? null }
			return $.evolve({ error: null }).run(
				change(what, Message.Done()),
				// the first view has the table's own address, so whichever is first now changes it
				Router.replace(AppRoute, viewRoute(table, changedViews(views, what), $.props.current)).pipe(
					Command.as(Message.Done()),
				),
			)
		}
		return Message.match(message, {
			Dragged: ({ from, to }) => place(from, to),
			PickedNew: ({ value }) => {
				const layout: ViewLayout = value === "board" ? "board" : "grid"
				return make({
					...PLAIN,
					layout,
					name: freshName(views, layout === "board" ? "Board" : "Grid"),
				})
			},
			PickedMenu: ({ value }) => {
				if (current === undefined) {
					return $.model
				}
				switch (value) {
					case "rename": {
						return $.evolve({
							naming: Naming.Open({ view: current.id, name: viewName(current) }),
							error: null,
						})
					}
					case "left": {
						return place(views.indexOf(current), views.indexOf(current) - 1)
					}
					case "right": {
						return place(views.indexOf(current), views.indexOf(current) + 1)
					}
					case "duplicate": {
						const { id: _, ...as } = current
						return make({ ...as, name: freshName(views, `${viewName(current).slice(0, 80)} copy`) })
					}
					case "delete": {
						return $.evolve({ error: null }).run(
							change({ _tag: "Removed", view: current.id }, Message.Deleted({ view: current })),
						)
					}
					default: {
						return $.model
					}
				}
			},
			TypedName: ({ name }) =>
				$.model.naming._tag === "Open"
					? $.evolve({ naming: { ...$.model.naming, name } })
					: $.model,
			ClosedNaming: () => $.evolve({ naming: Naming.Shut(), error: null }),
			SubmittedName: () => {
				const { naming } = $.model
				if (naming._tag === "Shut" || naming.name.trim() === "") {
					return $.model
				}
				return $.evolve({ error: null }).run(
					change(
						{ _tag: "Named", view: naming.view, name: naming.name.trim() },
						Message.ClosedNaming(),
					),
				)
			},
			Made: ({ id }) => $.run(goTo(id)),
			Deleted: ({ view }) =>
				$.send(
					ToastProvider,
					showToast({
						id: "table-view:deleted",
						title: `Deleted ${viewName(view)}`,
						variant: "success" as const,
						action: {
							label: "Undo",
							event: deletedEvent(table),
							detail: [Schema.encodeSync(ViewText)(view)],
						},
					}),
				).run(
					// the table's own address shows its first view, whichever that is now
					Router.replace(AppRoute, AppRoute.Table({ params: { id: table } })).pipe(
						Command.as(Message.Done()),
					),
				),
			BroughtBack: ({ view: { id, ...as } }) =>
				$.run(change({ _tag: "Added", view: id, as }, Message.Made({ id }))),
			Done: () => $.model,
			Refused: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, { naming, error }) => {
		const { table, views, boards, archived } = h.props
		const current = views.find((view) => view.id === h.props.current)
		return h.div.attrs(sx(styles.row)).children(
			SortableList(h, {
				key: "tabs",
				props: {
					items: views.map((view) => view.id),
					orientation: "horizontal",
					disabled: archived || views.length === 1,
				},
				onEmit: ({ from, to }) => Message.Dragged({ from, to }),
				view: (sortable) =>
					sortable
						.list(h.nav.attrs({ "aria-label": "Views", ...sx(pillStyle.row, styles.scroll) }))
						.children(
							...views.map((view) =>
								sortable
									.item({ element: h.a, id: view.id })
									.attrs({
										href: AppRoute.print(viewRoute(table, views, view.id)),
										"aria-current": view.id === current?.id ? "page" : undefined,
										...sx(
											pillStyle.pill,
											styles.link,
											styles.tab,
											view.id === current?.id && pillStyle.on,
										),
									})
									.children(viewName(view)),
							),
						),
			}),
			!archived &&
				current !== undefined &&
				Menu(h, {
					key: "view",
					props: {
						label: `${viewName(current)} view menu`,
						title: viewName(current),
						iconOnly: true,
						icon: "chevron",
						size: "xs",
						emphasis: "ghost",
						quiet: true,
						entries: [
							{ _tag: "Item", value: "rename", label: "Rename…" },
							{ _tag: "Item", value: "duplicate", label: "Duplicate" },
							...(views.length === 1
								? []
								: [
										{
											_tag: "Item" as const,
											value: "left",
											label: "Move left",
											disabled: views[0].id === current.id,
										},
										{
											_tag: "Item" as const,
											value: "right",
											label: "Move right",
											disabled: views.at(-1)?.id === current.id,
										},
									]),
							{ _tag: "Separator" },
							{
								_tag: "Item",
								value: "delete",
								label: "Delete view",
								tone: "danger",
								// a table is always shown some way
								disabled: views.length === 1,
							},
						],
					},
					onEmit: only({ RequestedPick: ({ value }) => Message.PickedMenu({ value }) }),
				}),
			!archived &&
				Menu(h, {
					key: "new",
					props: {
						label: "New view",
						iconOnly: true,
						icon: "plus",
						size: "xs",
						emphasis: "ghost",
						quiet: true,
						disabled: views.length >= VIEWS_A_TABLE,
						entries: [
							{ _tag: "Item", value: "grid", label: "Grid" },
							{
								_tag: "Item",
								value: "board",
								label: boards ? "Board" : "Board (needs a status column)",
								disabled: !boards,
							},
						],
					},
					onEmit: only({ RequestedPick: ({ value }) => Message.PickedNew({ value }) }),
				}),
			// while the name is open a refusal is said in its dialog, which covers this line
			error !== null && naming._tag === "Shut" && InlineNotice(h, { tone: "danger", text: error }),
			Dialog(h, {
				key: "naming",
				open: naming._tag === "Open",
				onOpenChange: () => Message.ClosedNaming(),
				title: "Rename view",
				size: "sm",
				onSubmit: Message.SubmittedName(),
				children: DialogBody(
					h,
					Input(h)
						.attrs({
							name: "view-name",
							"aria-label": "View name",
							autocomplete: "off",
							maxlength: "100",
							autofocus: "",
						})
						.value(naming._tag === "Open" ? naming.name : "")
						.on("input", ({ value }) => Message.TypedName({ name: value })),
					error !== null && InlineNotice(h, { tone: "danger", text: error }),
				),
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", Message.ClosedNaming())
						.children("Cancel"),
					Button(h, { size: "sm", tone: "primary", type: "submit" })
						.disabled(naming._tag === "Shut" || naming.name.trim() === "")
						.children("Rename"),
				],
			}),
		)
	},
})
