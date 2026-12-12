import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ViewsOf } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { viewsOf } from "./SavedViews.ts"
import { IssuesPage } from "./IssuesPage.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	notFound: { padding: space.lg, fontSize: font.base },
})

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
		layout: Schema.NullOr(Schema.Literals(["list", "board"])),
	}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { views: { query: ViewsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const view = viewsOf(h.queries.views).find((each) => each.id === h.props.id)
		if (view === undefined) {
			return AsyncResult.isFailure(h.queries.views)
				? NotLoaded(h, { key: "not-loaded", props: { what: "this view", page: true } })
				: AsyncResult.isSuccess(h.queries.views)
					? h.h1.attrs(sx(styles.notFound)).children("Page not found")
					: h.span.attrs({ hidden: "" })
		}
		const project = view.home === "all" || view.home === "mine" ? null : view.home
		return IssuesPage(h, {
			key: `issues:${view.id}`,
			props: {
				project,
				list: view.home === "mine" ? "mine" : "all",
				layout: h.props.layout ?? view.layout,
				view: {
					id: view.id,
					tab: view.tab,
					chosen: view.chosen,
					grouping: view.grouping ?? null,
					ordering: view.ordering ?? null,
				},
			},
		})
	},
})
