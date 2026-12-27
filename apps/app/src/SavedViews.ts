import { lookingOf, lookingSource } from "./Looking.ts"
import {
	chosenText,
	mineTab,
	displayText,
	PLAIN_DISPLAY,
	ViewDisplay,
	ViewGrouping,
	ViewOrdering,
} from "@kira/board/Views"
import { ViewLayout } from "@kira/board/IssueLayouts"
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
import { ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "./Asked.ts"
import { Chosen } from "./FilterBar.ts"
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
import { AUTOMATE, openAutomate } from "./AutomateLink.ts"
import { queueOfView } from "./AutomateView.ts"
import { AppRoute } from "./routes.ts"
import { sidebar, sidebarLink } from "./Sidebar.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { failedToast } from "./Toasts.ts"
import { stillOpen } from "./StillOpen.ts"

// Saved views: a list as its reader left it (the tab, the filters, the layout), kept under a
// name. They are the reader's own until they share one: then every member sees it and may change
// it. Views are listed in the sidebar, and a filtered list has a Save button in its filter bar for
// how it stands now. On a saved view's own page the toolbar has a "Views" menu: save its changes,
// Rename, Share and Delete.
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
})

export const viewsOf = (views: AsyncResult.AsyncResult<ReadonlyArray<SavedView>, unknown>) =>
	Option.getOrElse(stillOpen(views), (): ReadonlyArray<SavedView> => [])

const Naming = Schema.NullOr(
	// delete: asked to confirm, as a view's filters are not kept once it is deleted
	Schema.Union([
		Schema.Struct({ mode: Schema.Literals(["save", "delete"]), name: Schema.String }),
		Schema.Struct({ mode: Schema.Literal("rename"), name: Schema.String, was: Schema.String }),
	]),
)

const SavedViewsMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	/** a Display choice, where this menu is Display too */
	ChangedNaming: { open: Schema.Boolean },
	TypedName: { name: Schema.String },
	Submitted: {},
	Saved: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Renamed: { reason: Schema.NullOr(Schema.String) },
	Deleted: { reason: Schema.NullOr(Schema.String) },
	Changed: { reason: Schema.NullOr(Schema.String) },
})

const SAVE = "save"
const RENAME = "rename"
const DELETE = "delete"
const CONFIRM_DELETE = "confirm-delete"
const LEAVE = "leave"
const UPDATE = "update"
const SHARE = "share"
const UNSHARE = "unshare"

/** Who may do what to a view: its owner everything, anyone else only change a shared one. */
const rightsOver = (view: SavedView, me: string | undefined) => {
	const owns = view.owner === undefined || view.owner === me
	return { owns, changes: owns || view.shared === true }
}

/** How the list now differs from a saved view: each field from what is saved to what is shown. */
const differences = (
	view: SavedView,
	now: {
		readonly tab: SavedView["tab"]
		readonly chosen: SavedView["chosen"]
		readonly layout: SavedView["layout"]
		readonly grouping: ViewGrouping | null
		readonly ordering: ViewOrdering | null
		readonly display: ViewDisplay
	},
) => [
	...(displayText(view.display ?? PLAIN_DISPLAY) === displayText(now.display)
		? []
		: [
				{
					field: "display" as const,
					was: displayText(view.display ?? PLAIN_DISPLAY),
					now: displayText(now.display),
				},
			]),
	...((view.grouping ?? null) === now.grouping
		? []
		: [{ field: "grouping" as const, was: view.grouping ?? null, now: now.grouping }]),
	...((view.ordering ?? null) === now.ordering
		? []
		: [{ field: "ordering" as const, was: view.ordering ?? null, now: now.ordering }]),
	...(view.tab === now.tab ? [] : [{ field: "tab" as const, was: view.tab, now: now.tab }]),
	...(chosenText(view.chosen) === chosenText(now.chosen)
		? []
		: [
				{
					field: "chosen" as const,
					was: chosenText(view.chosen),
					now: chosenText(now.chosen),
				},
			]),
	...(view.layout === now.layout
		? []
		: [{ field: "layout" as const, was: view.layout, now: now.layout }]),
]

const go = (route: typeof AppRoute.Type) => Router.push(AppRoute, route).pipe(Command.asNoop)

/** The list toolbar's Views menu, and the small dialog that names a view. */
/**
 * The list's saved views, as one menu: "Views", or the view's name on a saved view's page. On a
 * narrow frame (`iconOnly`) it is its icon alone, so the toolbar keeps to the tabs' one row.
 */
export const SavedViews = Html.component({
	name: "SavedViews",
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({
		/** the list this toolbar is on: "all", "mine", or a project's id */
		home: Schema.String,
		/** the saved view this page shows, if it is one */
		current: Schema.NullOr(Schema.String),
		/** how the list stands now: what "Save view" keeps */
		tab: Schema.Literals(["all", "active", "backlog"]),
		chosen: Chosen,
		layout: ViewLayout,
		grouping: Schema.NullOr(ViewGrouping),
		ordering: Schema.NullOr(ViewOrdering),
		/** the properties pressed off, a second grouping, sub-issues, empty groups */
		display: ViewDisplay,
		/** a narrow frame: its icon alone */
		iconOnly: Schema.optional(Schema.Boolean),
		/** "save": just a Save button (the filter bar's), keeping the same view as the menu's Save view */
		trigger: Schema.optional(Schema.Literals(["menu", "save"])),
	}),
	model: Schema.Struct({
		naming: Naming,
		/** the last thing asked of a view (save, rename, change, delete): on its way, or why not */
		asked: Asked,
	}),
	message: SavedViewsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		views: { query: ViewsOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ naming: null, asked: IDLE }),
	update: ($, message) => {
		const home = () => {
			const tab = mineTab($.props.home)
			if (tab !== undefined) {
				return AppRoute.MyIssues({ search: tab === "assigned" ? {} : { tab } })
			}
			return $.props.home === "all"
				? AppRoute.Issues()
				: AppRoute.ProjectIssues({ params: { id: $.props.home } })
		}
		const current = () => viewsOf($.queries.views).find((view) => view.id === $.props.current)
		const myEmail = () =>
			Option.getOrUndefined(Option.map(stillOpen($.queries.me), ({ email }) => email))
		const failed = (reason: string) =>
			$.evolve({ asked: IDLE }).send(ToastProvider, failedToast("saved-view", reason))
		return SavedViewsMessage.match(message, {
			Picked: ({ value }) => {
				switch (value) {
					case SAVE:
						return $.evolve({ naming: { mode: "save", name: "" }, asked: withoutFailure })
					case RENAME: {
						const view = current()
						return view === undefined
							? $.model
							: $.evolve({
									naming: { mode: "rename", name: view.name, was: view.name },
									asked: withoutFailure,
								})
					}
					case DELETE:
						return $.props.current === null
							? $.model
							: $.evolve({
									naming: { mode: "delete", name: current()?.name ?? "" },
									asked: withoutFailure,
								})
					case CONFIRM_DELETE: {
						const id = $.props.current
						return id === null || isBusy($.model.asked)
							? $.model
							: $.evolve({ asked: BUSY, naming: null }).run(
									DeleteView.make({ id }).pipe(
										Command.match({
											onSuccess: () => SavedViewsMessage.Deleted({ reason: null }),
											onFailure: (failure) =>
												SavedViewsMessage.Deleted({ reason: failureText(failure) }),
										}),
									),
								)
					}
					case AUTOMATE.value: {
						const queue = queueOfView($.props, myEmail())
						return queue._tag === "Queue" ? $.run(openAutomate(queue.trigger)) : $.model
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
										display: $.props.display,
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
			ChangedNaming: ({ open }) =>
				open || isBusy($.model.asked) ? $.model : $.evolve({ naming: null, asked: withoutFailure }),
			TypedName: ({ name }) =>
				$.evolve({ naming: (naming) => (naming === null ? null : { ...naming, name }) }),
			Submitted: () => {
				const naming = $.model.naming
				const name = naming?.name.trim() ?? ""
				if (naming === null || naming.mode === "delete" || name === "" || isBusy($.model.asked)) {
					return $.model
				}
				if (naming.mode === "rename") {
					const id = $.props.current
					return id === null
						? $.model
						: $.evolve({ asked: BUSY }).run(
								RenameView.make({ id, was: naming.was, name }).pipe(
									Command.match({
										onSuccess: () => SavedViewsMessage.Renamed({ reason: null }),
										onFailure: (failure) =>
											SavedViewsMessage.Renamed({ reason: failureText(failure) }),
									}),
								),
							)
				}
				const { home: of, tab, chosen, layout, grouping, ordering, display } = $.props
				return $.evolve({ asked: BUSY }).run(
					SaveView.make({
						view: { name, home: of, tab, chosen, layout, grouping, ordering, display },
					}).pipe(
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
				display: props.display,
			}).length > 0
		const naming = model.naming
		// one who may only look opens the ones there are, and keeps none
		const looking = lookingOf(h)
		if (looking && (props.trigger === "save" || here.length === 0)) {
			return h.span.attrs({ hidden: "" })
		}
		// a list a queue can't follow says why where it would be picked
		const queue = queueOfView(props, me)
		return h.span.children(
			props.trigger === "save"
				? // a view that stands as saved has nothing to save: the button is for a change, or a new view
					(current === undefined || changed) &&
						Button(h, { size: "sm", emphasis: "outline" })
							.on("click", SavedViewsMessage.Picked({ value: SAVE }))
							.children("Save")
				: Menu(h, {
						key: "menu",
						props: {
							...(props.iconOnly === true
								? { label: current?.name ?? "Views", icon: "layers", iconOnly: true }
								: { label: current?.name ?? "Views", icon: "chevron", iconOnly: false }),
							// bright while a saved view is chosen
							...toolbarTrigger(current !== undefined),
							entries: [
								...(here.length === 0
									? []
									: [
											{ _tag: "Label" as const, label: "Saved views" },
											...here.map((view) => ({
												_tag: "Item" as const,
												value: view.id,
												label: view.name,
												disabled: view.id === props.current,
											})),
											...(looking ? [] : [{ _tag: "Separator" as const }]),
										]),
								...(looking
									? []
									: [
											{
												_tag: "Item" as const,
												value: SAVE,
												label: current === undefined ? "Save view…" : "Save as a new view…",
											},
										]),
								...(looking && current !== undefined
									? [
											{ _tag: "Separator" as const },
											{ _tag: "Item" as const, value: LEAVE, label: "Leave this view" },
										]
									: []),
								...(looking || current === undefined || rights === undefined
									? []
									: [
											...(rights.changes && changed
												? [
														{
															_tag: "Item" as const,
															value: UPDATE,
															label: "Save changes to this view",
														},
													]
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
											queue._tag === "Queue"
												? { _tag: "Item" as const, ...AUTOMATE }
												: {
														_tag: "Item" as const,
														value: AUTOMATE.value,
														label: `${AUTOMATE.label} (${queue.why})`,
														disabled: true,
													},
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
							],
						},
						onEmit: only({
							RequestedPick: ({ value }) => SavedViewsMessage.Picked({ value }),
						}),
					}),
			Dialog(h, {
				key: "naming",
				open: naming !== null && naming.mode !== "delete",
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
							.disabled(isBusy(model.asked))
							.value(naming?.name ?? "")
							.on("input", ({ value }) => SavedViewsMessage.TypedName({ name: value })),
						failureOf(model.asked) !== null &&
							InlineNotice(h, { tone: "danger", text: failureOf(model.asked) ?? "" }),
					),
				),
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(isBusy(model.asked))
						.on("click", SavedViewsMessage.ChangedNaming({ open: false }))
						.children("Cancel"),
					Button(h, { size: "sm", tone: "primary", type: "submit" })
						.disabled(isBusy(model.asked) || (naming?.name.trim() ?? "") === "")
						.children(naming?.mode === "rename" ? "Rename" : "Save"),
				],
			}),
			Dialog(h, {
				key: "deleting",
				open: naming?.mode === "delete",
				onOpenChange: (open) => SavedViewsMessage.ChangedNaming({ open }),
				title: `Delete ${naming?.name ?? "this view"}?`,
				description:
					current?.shared === true
						? "It is gone for everyone it is shared with, and its filters can't be brought back."
						: "Its filters can't be brought back.",
				size: "sm",
				children: [],
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(isBusy(model.asked))
						.on("click", SavedViewsMessage.ChangedNaming({ open: false }))
						.children("Cancel"),
					Button(h, { size: "sm", tone: "danger" })
						.disabled(isBusy(model.asked))
						.on("click", SavedViewsMessage.Picked({ value: CONFIRM_DELETE }))
						.children("Delete view"),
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
	message: Schema.Never,
	queries: { views: { query: ViewsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const views = viewsOf(h.queries.views)
		return h.div.children(
			views.length > 0 &&
				// "Saved views", as the views menu calls them: the Views link sits just above (KIR-1385)
				h.section.attrs({ "aria-label": "Saved views", ...sx(sidebar.group) }).children(
					h.h3.attrs(sx(sidebar.groupName)).children("Saved views"),
					...views.map((view) =>
						sidebarLink(h, {
							href: AppRoute.View.href({ params: { id: view.id } }),
							current: h.props.current === view.id,
							// a shared view shows it is everyone's
							icon: view.shared === true ? "people" : "layers",
							label: view.name,
						}).key(view.id),
					),
				),
		)
	},
})
