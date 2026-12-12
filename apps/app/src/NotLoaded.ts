import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { NOT_LOADED, RefreshAll } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"

const NotLoadedMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	Retried: {},
})

/**
 * What a panel shows in place of a read that failed: it says so, in its own
 * place, and reads everything again on Try again. The rest of the page stays.
 */
export const NotLoaded = Html.component({
	name: "NotLoaded",
	props: Schema.Struct({
		/** what could not be read: "the issues" */
		what: Schema.String,
		/** a whole page's own words; in a list or a panel, compact */
		page: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ retrying: Schema.Boolean }),
	message: NotLoadedMessage,
}).make({
	init: () => ({ retrying: false }),
	update: ($, message) =>
		NotLoadedMessage.match(message, {
			ClickedRetry: () =>
				$.model.retrying
					? $.model
					: $.set({ retrying: true }).run(
							RefreshAll.make({}).pipe(Command.as(NotLoadedMessage.Retried())),
						),
			Retried: () => ({ retrying: false }),
		}),
	view: (h, model) =>
		EmptyState(h, {
			title: `Couldn't load ${h.props.what}`,
			hint: NOT_LOADED,
			density: h.props.page === true ? "comfortable" : "compact",
			...(h.props.page === true ? { placement: "page" as const } : {}),
			actions: Button(h, { size: "sm" })
				.attrs({ "aria-disabled": model.retrying ? "true" : "false" })
				.on("click", NotLoadedMessage.ClickedRetry())
				.children(model.retrying ? "Trying again…" : "Try again"),
		}),
})
