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
import { Chosen } from "./FilterBar.ts"
import { DeleteView, failureText, RenameView, SaveView, ViewsOf } from "./Kira.ts"
import { AppRoute, projectIssuesHref } from "./routes.ts"
import { sidebar, sidebarLink } from "./Sidebar.ts"

// Saved views: a list as its reader left it (the tab, the filters, the layout), kept under a
// name. They are the reader's own. The list's toolbar has one "Views" menu: the saved views of
// this list, "Save view" for how the list stands now, and on a saved view's page its Rename and
// Delete. A saved view has its own address, /view/:id.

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
	ChangedNaming: { open: Schema.Boolean },
	TypedName: { name: Schema.String },
	Submitted: {},
	Saved: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Renamed: { reason: Schema.NullOr(Schema.String) },
	Deleted: { reason: Schema.NullOr(Schema.String) },
	Went: {},
})

const SAVE = "save"
const RENAME = "rename"
const DELETE = "delete"
const LEAVE = "leave"

/** The list toolbar's Views menu, and the small dialog that names a view. */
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
	}),
	model: Schema.Struct({
		naming: Naming,
		busy: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: SavedViewsMessage,
	queries: { views: { query: ViewsOf, args: () => ({}) } },
}).make({
	init: () => ({ naming: null, busy: false, error: null }),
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
			$.evolve({ busy: false }).send(
				ToastProvider,
				showToast({ id: "saved-view", title: reason, variant: "danger" }),
			)
		return SavedViewsMessage.match(message, {
			Picked: ({ value }) => {
				switch (value) {
					case SAVE:
						return $.evolve({ naming: { mode: "save", name: "" }, error: null })
					case RENAME:
						return $.evolve({
							naming: { mode: "rename", name: current()?.name ?? "" },
							error: null,
						})
					case DELETE: {
						const id = $.props.current
						return id === null || $.model.busy
							? $.model
							: $.evolve({ busy: true }).run(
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
					default:
						return $.run(go(AppRoute.View({ params: { id: value } })))
				}
			},
			ChangedNaming: ({ open }) => (open ? $.model : $.evolve({ naming: null, error: null })),
			TypedName: ({ name }) =>
				$.evolve({ naming: (naming) => (naming === null ? null : { ...naming, name }) }),
			Submitted: () => {
				const naming = $.model.naming
				const name = naming?.name.trim() ?? ""
				if (naming === null || name === "" || $.model.busy) {
					return $.model
				}
				if (naming.mode === "rename") {
					const id = $.props.current
					return id === null
						? $.model
						: $.evolve({ busy: true, error: null }).run(
								RenameView.make({ id, name }).pipe(
									Command.match({
										onSuccess: () => SavedViewsMessage.Renamed({ reason: null }),
										onFailure: (failure) =>
											SavedViewsMessage.Renamed({ reason: failureText(failure) }),
									}),
								),
							)
				}
				const { home: of, tab, chosen, layout } = $.props
				return $.evolve({ busy: true, error: null }).run(
					SaveView.make({ view: { name, home: of, tab, chosen, layout } }).pipe(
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
					? $.evolve({ busy: false, error: reason })
					: $.evolve({ busy: false, naming: null }).run(go(AppRoute.View({ params: { id } }))),
			Renamed: ({ reason }) =>
				reason === null
					? $.evolve({ busy: false, naming: null })
					: $.evolve({ busy: false, error: reason }),
			// deleted: back to the list it was a view of
			Deleted: ({ reason }) =>
				reason === null ? $.evolve({ busy: false }).run(go(home())) : failed(reason),
			Went: () => $.model,
		})
	},
	view: (h, model) => {
		const props = h.props
		const here = viewsOf(h.queries.views).filter((view) => view.home === props.home)
		const current = here.find((view) => view.id === props.current)
		const naming = model.naming
		return h.span.children(
			Menu(h, {
				key: "menu",
				props: {
					label: current?.name ?? "Views",
					emphasis: "ghost",
					size: "sm",
					icon: "chevron",
					iconOnly: false,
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
									{ _tag: "Separator" as const },
								]),
						{
							_tag: "Item" as const,
							value: SAVE,
							label: current === undefined ? "Save view…" : "Save as a new view…",
						},
						...(current === undefined
							? []
							: [
									{ _tag: "Item" as const, value: RENAME, label: "Rename…" },
									{ _tag: "Item" as const, value: LEAVE, label: "Leave this view" },
									{
										_tag: "Item" as const,
										value: DELETE,
										label: "Delete view",
										tone: "danger" as const,
									},
								]),
					],
				},
				onEmit: only({ RequestedPick: ({ value }) => SavedViewsMessage.Picked({ value }) }),
			}),
			Dialog(h, {
				key: "naming",
				open: naming !== null,
				onOpenChange: (open) => SavedViewsMessage.ChangedNaming({ open }),
				title: naming?.mode === "rename" ? "Rename view" : "Save view",
				description:
					naming?.mode === "rename"
						? undefined
						: "Keeps this list's tab, filters and layout under a name. Only you see it.",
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
						model.error !== null &&
							h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					),
				),
				footer: [
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", SavedViewsMessage.ChangedNaming({ open: false }))
						.children("Cancel"),
					Button(h, { size: "sm", tone: "primary", type: "submit" })
						.disabled(model.busy || (naming?.name.trim() ?? "") === "")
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
							icon: "filter",
							label: view.name,
						}).key(view.id),
					),
				),
		)
	},
})
