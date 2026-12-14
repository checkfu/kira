import { ViewGrouping, ViewOrdering } from "@kira/board/Views"
import type { View as SavedView } from "@kira/board/Views"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { Chosen } from "./FilterBar.ts"
import { DisplayChoice, displayEntries } from "./ListDisplay.ts"
import { toolbarTrigger } from "./ListToolbar.ts"
import {
	DeleteView,
	EditView,
	failureText,
	GetMe,
	RenameView,
	SaveView,
	ShareView,
	ViewsOf,
} from "./Kira.ts"
import { AppRoute, projectIssuesHref } from "./routes.ts"
import { sidebar, sidebarLink } from "./Sidebar.ts"

// Saved views: a list as its reader left it (the tab, the filters, the layout), kept under a
// name. They are the reader's own until they share one: then every member sees it and may change
// it. The list's toolbar has one "Views" menu: the saved views of this list, "Save view" for how
// the list stands now, and on a saved view's page saving its changes, Rename, Share and Delete.
// A saved view has its own address, /view/:id.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: space.md },
	name: {
		font: "inherit",
		fontSize: font.base,
		color: color.fg,
		backgroundColor: "transparent",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	error: { margin: 0, color: color.danger, fontSize: font.sm },
})

/** The list a view is of: "all", "mine", or a project's id. */
export const homeHref = (home: string) =>
	home === "all"
		? AppRoute.print(AppRoute.Issues())
		: home === "mine"
			? AppRoute.print(AppRoute.MyIssues())
			: projectIssuesHref(home)

export const viewsOf = (views: AsyncResult.AsyncResult<ReadonlyArray<SavedView>, unknown>) =>
	Option.getOrElse(AsyncResult.value(views), (): ReadonlyArray<SavedView> => [])

const Naming = Schema.NullOr(
	Schema.Struct({ mode: Schema.Literals(["save", "rename"]), name: Schema.String }),
)

const SavedViewsMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	/** a Display choice, where this menu is Display too */
	PickedDisplay: { choice: DisplayChoice, value: Schema.String },
	ChangedNaming: { open: Schema.Boolean },
	TypedName: { name: Schema.String },
	Submitted: {},
	Saved: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Renamed: { reason: Schema.NullOr(Schema.String) },
	Deleted: { reason: Schema.NullOr(Schema.String) },
	Changed: { reason: Schema.NullOr(Schema.String) },
	Went: {},
})

const SAVE = "save"
const RENAME = "rename"
const DELETE = "delete"
const LEAVE = "leave"
const UPDATE = "update"
const SHARE = "share"
const UNSHARE = "unshare"

/** Who may do what to a view: its owner everything, anyone else only change a shared one. */
export const rightsOver = (view: SavedView, me: string | undefined) => {
	const owns = view.owner === undefined || view.owner === me
	return { owns, changes: owns || view.shared === true }
}

/** How the list now differs from a saved view: each field from what is saved to what is shown. */
export const differences = (
	view: SavedView,
	now: {
		readonly tab: SavedView["tab"]
		readonly chosen: SavedView["chosen"]
		readonly layout: SavedView["layout"]
		readonly grouping: ViewGrouping | null
		readonly ordering: ViewOrdering | null
	},
) => [
	...((view.grouping ?? null) === now.grouping
		? []
		: [{ field: "grouping" as const, was: view.grouping ?? null, now: now.grouping }]),
	...((view.ordering ?? null) === now.ordering
		? []
		: [{ field: "ordering" as const, was: view.ordering ?? null, now: now.ordering }]),
	...(view.tab === now.tab ? [] : [{ field: "tab" as const, was: view.tab, now: now.tab }]),
	...(JSON.stringify(view.chosen) === JSON.stringify(now.chosen)
		? []
		: [
				{
					field: "chosen" as const,
					was: JSON.stringify(view.chosen),
					now: JSON.stringify(now.chosen),
				},
			]),
	...(view.layout === now.layout
		? []
		: [{ field: "layout" as const, was: view.layout, now: now.layout }]),
]

/** The list toolbar's Views menu, and the small dialog that names a view. */
/** What the list is asked to change, where this menu is Display too: its layout, grouping or order. */
export const SavedViewsEvents = UiSchema.TaggedEnum({
	ChoseDisplay: { choice: DisplayChoice, value: Schema.String },
})

/**
 * The list's saved views, as one menu: "Views", or the view's name on a saved view's page. On a
 * narrow frame (`display`) it is the toolbar's Display too, its icon alone: the views at the top,
 * then the layout, the grouping and the order, so the toolbar keeps to the tabs' one row.
 */
export const SavedViews = Html.component({
	name: "SavedViews",
	reads: { locale: localeSource },
	props: Schema.Struct({
		/** the list this toolbar is on: "all", "mine", or a project's id */
		home: Schema.String,
		/** the saved view this page shows, if it is one */
		current: Schema.NullOr(Schema.String),
		/** how the list stands now: what "Save view" keeps */
		tab: Schema.Literals(["all", "active", "backlog"]),
		chosen: Chosen,
		layout: Schema.Literals(["list", "board"]),
		grouping: Schema.NullOr(ViewGrouping),
		ordering: Schema.NullOr(ViewOrdering),
		/** a narrow frame: this is Display too; `groups` is false on a board, whose columns are its groups */
		display: Schema.optional(Schema.Struct({ groups: Schema.Boolean })),
	}),
	model: Schema.Struct({
		naming: Naming,
		/** the last thing asked of a view (save, rename, change, delete): on its way, or why not */
		asked: Asked,
	}),
	message: SavedViewsMessage,
	events: SavedViewsEvents,
	queries: {
		views: { query: ViewsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ naming: null, asked: IDLE }),
	update: ($, message) => {
		const go = (href: typeof AppRoute.Type) =>
			Router.push(AppRoute, href).pipe(Command.as(SavedViewsMessage.Went()))
		const home = () =>
			$.props.home === "all"
				? AppRoute.Issues()
				: $.props.home === "mine"
					? AppRoute.MyIssues()
					: AppRoute.ProjectIssues({ params: { id: $.props.home } })
		const current = () => viewsOf($.queries.views).find((view) => view.id === $.props.current)
		const failed = (reason: string) =>
			$.evolve({ asked: IDLE }).send(
				ToastProvider,
				showToast({ id: "saved-view", title: reason, variant: "danger" }),
			)
		return SavedViewsMessage.match(message, {
			Picked: ({ value }) => {
				switch (value) {
					case SAVE:
						return $.evolve({ naming: { mode: "save", name: "" }, asked: withoutFailure })
					case RENAME:
						return $.evolve({
							naming: { mode: "rename", name: current()?.name ?? "" },
							asked: withoutFailure,
						})
					case DELETE: {
						const id = $.props.current
						return id === null || isBusy($.model.asked)
							? $.model
							: $.evolve({ asked: BUSY }).run(
									DeleteView.make({ id }).pipe(
										Command.match({
											onSuccess: () => SavedViewsMessage.Deleted({ reason: null }),
											onFailure: (failure) =>
												SavedViewsMessage.Deleted({ reason: failureText(failure) }),
										}),
									),
								)
					}
					case LEAVE:
						return $.run(go(home()))
					case UPDATE: {
						const view = current()
						const changes =
							view === undefined
								? []
								: differences(view, {
										tab: $.props.tab,
										chosen: $.props.chosen,
										layout: $.props.layout,
										grouping: $.props.grouping,
										ordering: $.props.ordering,
									})
						return view === undefined || changes.length === 0 || isBusy($.model.asked)
							? $.model
							: $.evolve({ asked: BUSY }).run(
									EditView.make({ id: view.id, changes }).pipe(
										Command.match({
											onSuccess: () => SavedViewsMessage.Changed({ reason: null }),
											onFailure: (failure) =>
												SavedViewsMessage.Changed({ reason: failureText(failure) }),
										}),
									),
								)
					}
					case SHARE:
					case UNSHARE: {
						const id = $.props.current
						return id === null || isBusy($.model.asked)
							? $.model
							: $.evolve({ asked: BUSY }).run(
									ShareView.make({ id, shared: value === SHARE }).pipe(
										Command.match({
											onSuccess: () => SavedViewsMessage.Changed({ reason: null }),
											onFailure: (failure) =>
												SavedViewsMessage.Changed({ reason: failureText(failure) }),
										}),
									),
								)
					}
					default:
						return $.run(go(AppRoute.View({ params: { id: value } })))
				}
			},
			PickedDisplay: ({ choice, value }) =>
				$.emit(SavedViewsEvents.ChoseDisplay({ choice, value })),
			ChangedNaming: ({ open }) =>
				open ? $.model : $.evolve({ naming: null, asked: withoutFailure }),
			TypedName: ({ name }) =>
				$.evolve({ naming: (naming) => (naming === null ? null : { ...naming, name }) }),
			Submitted: () => {
				const naming = $.model.naming
				const name = naming?.name.trim() ?? ""
				if (naming === null || name === "" || isBusy($.model.asked)) {
					return $.model
				}
				if (naming.mode === "rename") {
					const id = $.props.current
					return id === null
						? $.model
						: $.evolve({ asked: BUSY }).run(
								RenameView.make({ id, was: current()?.name ?? "", name }).pipe(
									Command.match({
										onSuccess: () => SavedViewsMessage.Renamed({ reason: null }),
										onFailure: (failure) =>
											SavedViewsMessage.Renamed({ reason: failureText(failure) }),
									}),
								),
							)
				}
				const { home: of, tab, chosen, layout, grouping, ordering } = $.props
				return $.evolve({ asked: BUSY }).run(
					SaveView.make({ view: { name, home: of, tab, chosen, layout, grouping, ordering } }).pipe(
						Command.match({
							onSuccess: (id) => SavedViewsMessage.Saved({ id, reason: null }),
							onFailure: (failure) =>
								SavedViewsMessage.Saved({ id: null, reason: failureText(failure) }),
						}),
					),
				)
			},
			// saved: the page moves to the view's own address
			Saved: ({ id, reason }) =>
				id === null
					? $.evolve({ asked: ended(reason) })
					: $.evolve({ asked: IDLE, naming: null }).run(go(AppRoute.View({ params: { id } }))),
			Renamed: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, naming: null })
					: $.evolve({ asked: ended(reason) }),
			// deleted: back to the list it was a view of
			Deleted: ({ reason }) =>
				reason === null ? $.evolve({ asked: IDLE }).run(go(home())) : failed(reason),
			Changed: ({ reason }) => (reason === null ? $.evolve({ asked: IDLE }) : failed(reason)),
			Went: () => $.model,
		})
	},
	view: (h, model) => {
		const props = h.props
		const here = viewsOf(h.queries.views).filter((view) => view.home === props.home)
		const current = here.find((view) => view.id === props.current)
		const me = AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value.email : undefined
		const rights = current === undefined ? undefined : rightsOver(current, me)
		const changed =
			current !== undefined &&
			differences(current, {
				tab: props.tab,
				chosen: props.chosen,
				layout: props.layout,
				grouping: props.grouping,
				ordering: props.ordering,
			}).length > 0
		const naming = model.naming
		return h.span.children(
			Menu(h, {
				key: "menu",
				props: {
					...(props.display === undefined
						? { label: current?.name ?? "Views", icon: "chevron", iconOnly: false }
						: { label: "Display", icon: "sliders", iconOnly: true }),
					// wide, bright while a saved view is chosen; narrow, the Display icon stays as it was
					...toolbarTrigger(props.display !== undefined || current !== undefined),
					entries: [
						// as Display, the views are its first part, under "View" even before one is saved
						...(props.display === undefined ? [] : [{ _tag: "Label" as const, label: "View" }]),
						...(here.length === 0
							? []
							: [
									...(props.display === undefined
										? [{ _tag: "Label" as const, label: "Saved views" }]
										: []),
									...here.map((view) => ({
										_tag: "Item" as const,
										value: view.id,
										label: view.name,
										disabled: view.id === props.current,
									})),
									{ _tag: "Separator" as const },
								]),
						{
							_tag: "Item" as const,
							value: SAVE,
							label: current === undefined ? "Save view…" : "Save as a new view…",
						},
						...(current === undefined || rights === undefined
							? []
							: [
									...(rights.changes && changed
										? [{ _tag: "Item" as const, value: UPDATE, label: "Save changes to this view" }]
										: []),
									...(rights.changes
										? [{ _tag: "Item" as const, value: RENAME, label: "Rename…" }]
										: []),
									...(rights.owns
										? [
												current.shared === true
													? { _tag: "Item" as const, value: UNSHARE, label: "Stop sharing" }
													: {
															_tag: "Item" as const,
															value: SHARE,
															label: "Share with the workspace",
														},
											]
										: []),
									{ _tag: "Item" as const, value: LEAVE, label: "Leave this view" },
									...(rights.owns
										? [
												{
													_tag: "Item" as const,
													value: DELETE,
													label: "Delete view",
													tone: "danger" as const,
												},
											]
										: []),
								]),
						// Display's own, under the views
						...(props.display === undefined
							? []
							: [
									{ _tag: "Separator" as const },
									...displayEntries(
										{ layout: props.layout, grouping: props.grouping, ordering: props.ordering },
										props.display.groups,
									),
								]),
					],
				},
				onEmit: only({
					RequestedPick: ({ value }) => SavedViewsMessage.Picked({ value }),
					RequestedPickRadio: ({ group, value }) => {
						const choice = DisplayChoice.literals.find((each) => each === group)
						return choice === undefined
							? undefined
							: SavedViewsMessage.PickedDisplay({ choice, value })
					},
				}),
			}),
			Dialog(h, {
				key: "naming",
				open: naming !== null,
				onOpenChange: (open) => SavedViewsMessage.ChangedNaming({ open }),
				title: naming?.mode === "rename" ? "Rename view" : "Save view",
				description:
					naming?.mode === "rename"
						? undefined
						: "Keeps this list's tab, filters, layout, grouping and ordering under a name. Only you see it, until you share it.",
				size: "sm",
				onSubmit: SavedViewsMessage.Submitted(),
				children: DialogBody(
					h,
					h.div.attrs(sx(styles.body)).children(
						h.input
							.attrs({
								name: "name",
								"aria-label": "View name",
								placeholder: "View name",
								maxlength: "256",
								autofocus: "",
								...sx(styles.name),
							})
							.value(naming?.name ?? "")
							.on("input", ({ value }) => SavedViewsMessage.TypedName({ name: value })),
						failureOf(model.asked) !== null &&
							h.p.attrs({ role: "alert", ...sx(styles.error) }).children(failureOf(model.asked)),
					),
				),
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", SavedViewsMessage.ChangedNaming({ open: false }))
						.children("Cancel"),
					Button(h, { size: "sm", tone: "primary", type: "submit" })
						.disabled(isBusy(model.asked) || (naming?.name.trim() ?? "") === "")
						.children(naming?.mode === "rename" ? "Rename" : "Save"),
				],
			}),
		)
	},
})

/**
 * The reader's saved views in the Home sidebar, under "Views": each goes to its page. The part
 * shows only when there is one.
 */
export const SavedViewLinks = Html.component({
	name: "SavedViewLinks",
	props: Schema.Struct({ current: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { views: { query: ViewsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const views = viewsOf(h.queries.views)
		return h.div.children(
			views.length > 0 &&
				h.section.attrs({ "aria-label": "Views", ...sx(sidebar.group) }).children(
					h.h3.attrs(sx(sidebar.groupName)).children("Views"),
					...views.map((view) =>
						sidebarLink(h, {
							href: AppRoute.print(AppRoute.View({ params: { id: view.id } })),
							current: h.props.current === view.id,
							// a shared view shows it is everyone's
							icon: view.shared === true ? "people" : "filter",
							label: view.name,
						}).key(view.id),
					),
				),
		)
	},
})
