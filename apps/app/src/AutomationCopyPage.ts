import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { AutomationNewPage } from "./AutomationNewPage.ts"
import { AutomationOf } from "./Kira.ts"

/**
 * A new automation begun as a copy of another: the other is read first, so the page opens named
 * "Copy of" it and holding its newest draft. Nothing is made until the copy is saved, and it starts
 * off like any new one. One that can't be read, or has no draft, starts from nothing.
 */
export const AutomationCopyPage = Html.component({
	name: "AutomationCopyPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		detail: { query: AutomationOf, args: ({ props }) => ({ id: props.id }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: keptDrawn((h) => {
		if (AsyncResult.isFailure(h.queries.detail)) {
			return AutomationNewPage(h, { key: "page", props: {} })
		}
		const found = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		// nothing until it is read: the page takes what it begins as once, as it appears
		if (found === undefined) {
			return h.div
		}
		const latest = found.versions.find((version) => version.number === found.automation.latest)
		return AutomationNewPage(h, {
			key: "page",
			props:
				latest === undefined
					? {}
					: {
							copy: {
								of: h.props.id,
								title: `Copy of ${found.automation.title}`,
								definition: latest.definition,
							},
						},
		})
	}),
})
