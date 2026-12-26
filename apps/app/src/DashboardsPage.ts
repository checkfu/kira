import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import * as stylex from "@stylexjs/stylex"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { keptDrawn } from "./Drawn.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { Dashboard } from "@kira/board/Dashboards"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LIST_ROW } from "./Density.ts"
import {
	CreateDashboard,
	DashboardsOf,
	failureText,
	NOT_LOADED,
	People,
	peopleOf,
	readFailed,
	ViewsOf,
} from "./Kira.ts"
import type { Person } from "./Issue.ts"
import { assigneeField } from "./fields.ts"
import { viewsOf } from "./SavedViews.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import type { View as SavedView } from "@kira/board/Views"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute } from "./routes.ts"
import { NewInHeader, newInHeaderLabel } from "./ListToolbar.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// Views: the workspace's saved views of its issue lists, and its dashboards, two pills of one page.
// A saved view is a list as its reader left it, kept under a name; one saved from a list's Views
// menu is listed here, and opening one goes to its page. Dashboards are as they were: the
// workspace's dashboards, newest first: each a page of charts asked of the lake. Anyone reads
// them; a person starts one with New dashboard and lands on it to add charts.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	// the page's two pills, with the room the list's own toolbar gives its views
	pills: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		flexWrap: "wrap",
		paddingInline: 12,
		paddingBlock: 6,
	},
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "charts", label: "Charts", kind: "text", readOnly: "How many charts it holds" },
]

const itemOf = (dashboard: Dashboard): Item => ({
	id: dashboard.id,
	title: dashboard.title,
	note: dashboard.description,
	href: AppRoute.Dashboard.href({ params: { id: dashboard.id } }),
	values: {
		charts: plural(dashboard.charts.length, "chart"),
	},
})

/** The page's two pills, in order. */
const SHOWS = ["views", "dashboards"] as const

/** A saved view's columns: who saved it, by name and face as every list names a person, and whether it is shared. */
const viewFields = (people: ReadonlyArray<Person>): ReadonlyArray<Property> => [
	{
		...assigneeField(people),
		key: "owner",
		label: "Owner",
		empty: "Nobody",
		readOnly: "Who saved it",
	},
	{ key: "shared", label: "Shared", kind: "text", readOnly: "Whether every member sees it" },
]

const viewItem = (view: SavedView): Item => ({
	id: view.id,
	title: view.name,
	href: AppRoute.View.href({ params: { id: view.id }, search: {} }),
	values: { owner: view.owner ?? "", shared: view.shared === true ? "Shared" : "Only you" },
})

const DashboardsMessage = UiSchema.TaggedEnum({
	ChosePill: { show: Schema.Literals(SHOWS) },
	ToggledArchive: {},
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

/** The dashboards, newest first. */
export const DashboardsPage = Html.component({
	name: "DashboardsPage",
	reads: { looking: lookingSource, locale: localeSource },
	/** show: which pill is lit, the saved views or the dashboards, read from the address */
	props: Schema.Struct({ show: Schema.Literals(SHOWS) }),
	model: Schema.Struct({ archived: Schema.Boolean, asked: Asked }),
	message: DashboardsMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	queries: {
		preferences: ownKeysQuery,
		dashboards: {
			query: DashboardsOf,
			args: ({ model }) => (model.archived ? { archived: true } : {}),
		},
		views: { query: ViewsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ archived: false, asked: IDLE }),
	update: ($, message) =>
		DashboardsMessage.match(message, {
			ChosePill: ({ show }) =>
				$.run(
					Router.replace(
						AppRoute,
						AppRoute.Dashboards(show === "dashboards" ? { search: { show } } : {}),
					).pipe(Command.asNoop),
				),
			ToggledArchive: () => $.evolve({ archived: !$.model.archived }),
			ClickedNew: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							CreateDashboard.make({ dashboard: { title: "Untitled dashboard" } }).pipe(
								Command.match({
									onSuccess: (made) => DashboardsMessage.Created({ id: made.id, reason: null }),
									onFailure: (failure) =>
										DashboardsMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ asked: ended(reason) })
					: $.run(
							Router.push(AppRoute, AppRoute.Dashboard({ params: { id } })).pipe(Command.asNoop),
						),
		}),
	head: () => [Head.title("Views")],
	view: keptDrawn((h, model) => {
		const looking = lookingOf(h)
		const error = failureOf(model.asked)
		const failed = readFailed(h.queries.dashboards)
		const views = viewsOf(h.queries.views)
		const pills = PillRow(h, {
			key: "show",
			label: "Views",
			value: h.props.show,
			options: [
				{ value: "views", label: "Views" },
				{ value: "dashboards", label: "Dashboards" },
			],
			onChange: (value) =>
				DashboardsMessage.ChosePill({ show: value === "dashboards" ? "dashboards" : "views" }),
		})
		return Page(
			h,
			{
				trail: [{ label: "Views" }],
				// only the dashboards are started here: a view is saved from the list it is of
				...(h.props.show === "dashboards" && !looking
					? {
							actions: NewInHeader(h)
								.attrs({ disabled: isBusy(model.asked) ? "" : undefined })
								.on("click", DashboardsMessage.ClickedNew())
								.children(...newInHeaderLabel(h, "New dashboard")),
						}
					: {}),
			},
			error !== null && InlineNotice(h, { tone: "danger", text: error }),
			h.div.attrs(sx(styles.pills)).children(
				pills,
				h.props.show === "dashboards" &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", DashboardsMessage.ToggledArchive())
						.children(model.archived ? "Show active" : "Show archived"),
			),
			h.props.show === "views"
				? h.div.attrs(sx(styles.list)).children(
						RecordList(h, {
							key: "views",
							props: {
								ownKeys: ownKeysOf(h),
								pageKeys: true,
								rowHeight: LIST_ROW,
								label: "Views",
								heads: "View",
								records: views.map(viewItem),
								loading: AsyncResult.isInitial(h.queries.views),
								fields: viewFields(peopleOf(h.queries.people)),
								columns: [{ key: "owner" }, { key: "shared" }],
								barFields: false,
								noPeekButton: true,
								selectable: false,
								noun: { one: "view", other: "views" },
								empty: {
									title: "No saved views yet",
									hint: "A view is an issue list as you left it: its filters, its layout. Filter a list, then press Save.",
									art: "views",
								},
							},
						}),
					)
				: h.div.attrs(sx(styles.list)).children(
						RecordList(h, {
							key: "dashboards",
							props: {
								ownKeys: ownKeysOf(h),
								pageKeys: true,
								rowHeight: LIST_ROW,
								label: model.archived ? "Archived dashboards" : "Dashboards",
								heads: model.archived ? "Archived dashboard" : "Dashboard",
								records: Option.getOrElse(stillOpen(h.queries.dashboards), () => []).map(itemOf),
								loading: AsyncResult.isInitial(h.queries.dashboards),
								fields: FIELDS,
								columns: [{ key: "charts" }],
								barFields: false,
								noPeekButton: true,
								selectable: false,
								noun: { one: "dashboard", other: "dashboards" },
								empty: failed
									? { title: "Couldn't load the dashboards", hint: NOT_LOADED, art: "statuses" }
									: model.archived
										? {
												title: "No archived dashboards",
												hint: "Dashboards you archive will appear here.",
												art: "statuses",
											}
										: {
												title: "No dashboards yet",
												hint: `Dashboards show charts such as issues by status or failed runs by automation.${looking ? "" : " Start one with New dashboard."}`,
												art: "statuses",
											},
							},
							slots: {
								empty: failed
									? NotLoaded(h, { key: "not-loaded", props: { what: "the dashboards" } })
									: null,
							},
						}),
					),
		)
	}),
})
