import { mineTab } from "@kira/board/Views"
import { Html } from "effect/ui/html"
import { ViewLayout } from "@kira/board/IssueLayouts"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { keptDrawn } from "./Drawn.ts"
import { ViewsOf } from "./Kira.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { viewsOf } from "./SavedViews.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

/**
 * A saved view's page, /view/:id: the list it is a view of, starting as it was saved. The
 * reader's own views and the shared ones are known here; someone else's unshared view, or one
 * that is gone, is not found.
 */
export const SavedViewPage = Html.component({
	name: "SavedViewPage",
	reads: { locale: localeSource },
	props: Schema.Struct({
		id: Schema.String,
		/** the layout chosen on this page (`?layout=`), over the saved one */
		layout: Schema.NullOr(ViewLayout),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { views: { query: ViewsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		const view = viewsOf(h.queries.views).find((each) => each.id === h.props.id)
		if (view === undefined) {
			return AsyncResult.isFailure(h.queries.views)
				? NotLoaded(h, { key: "not-loaded", props: { what: "this view", page: true } })
				: AsyncResult.isSuccess(h.queries.views)
					? NoSuchPage(h, { key: "no-such-view", props: { what: "view" } })
					: h.span.attrs({ hidden: "" })
		}
		const mine = mineTab(view.home)
		const project = view.home === "all" || mine !== undefined ? null : view.home
		return IssuesPage(h, {
			key: `issues:${view.id}`,
			props: {
				project,
				list: mine === undefined ? "all" : "mine",
				...(mine === undefined ? {} : { mine }),
				named: view.name,
				layout: h.props.layout ?? view.layout,
				view: {
					id: view.id,
					tab: view.tab,
					chosen: view.chosen,
					grouping: view.grouping ?? null,
					ordering: view.ordering ?? null,
					...(view.display === undefined ? {} : { display: view.display }),
				},
			},
		})
	}),
})
