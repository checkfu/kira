import * as stylex from "@stylexjs/stylex"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import type { Dashboard } from "@kira/board/Dashboards"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { LIST_ROW } from "./Density.ts"
import { CreateDashboard, DashboardsOf, failureText, NOT_LOADED, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { AppRoute } from "./routes.ts"
import { NewInHeader, newInHeaderLabel } from "./ListToolbar.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The workspace's dashboards, newest first: each a page of charts asked of the lake. Anyone reads
// them; a person starts one with New dashboard and lands on it to add charts.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const FIELDS: ReadonlyArray<Property> = [
	{ key: "charts", label: "Charts", kind: "text", readOnly: "How many charts it holds" },
]

const itemOf = (dashboard: Dashboard): Item => ({
	id: dashboard.id,
	title: dashboard.title,
	note: dashboard.description,
	href: AppRoute.print(AppRoute.Dashboard({ params: { id: dashboard.id } })),
	values: {
		charts: `${dashboard.charts.length} ${dashboard.charts.length === 1 ? "chart" : "charts"}`,
	},
})

const DashboardsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Went: {},
})

/** The dashboards, newest first. */
export const DashboardsPage = Html.component({
	name: "DashboardsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: DashboardsMessage,
	queries: { dashboards: { query: DashboardsOf, args: () => ({}) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		DashboardsMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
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
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Dashboard({ params: { id } })).pipe(
								Command.as(DashboardsMessage.Went()),
							),
						),
			Went: () => $.model,
		}),
	head: () => [Head.title("Dashboards")],
	view: (h, model) => {
		const failed = readFailed(h.queries.dashboards)
		return Page(
			h,
			{
				trail: [{ label: "Dashboards" }],
				actions: NewInHeader(h)
					.on("click", DashboardsMessage.ClickedNew())
					.children(...newInHeaderLabel(h, "New dashboard")),
			},
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Dashboards",
						heads: "Dashboard",
						records: AsyncResult.getOrElse(h.queries.dashboards, () => []).map(itemOf),
						loading: AsyncResult.isInitial(h.queries.dashboards),
						fields: FIELDS,
						columns: [{ key: "charts" }],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "dashboard", other: "dashboards" },
						empty: failed
							? { title: "Couldn't load the dashboards", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No dashboards yet",
									hint: "A dashboard is a page of charts: issues by status, sessions a day, errors by service. Start one with New dashboard.",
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
	},
})
