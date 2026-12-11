import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { NOT_LOADED, RefreshAll } from "./Kira.ts"
import { buttonStyle } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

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
		/** what could not be read: "the tasks" */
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
			actions: h.button
				.attrs({
					type: "button",
					"aria-disabled": model.retrying ? "true" : "false",
					...sx(...buttonStyle({ size: "sm" })),
				})
				.on("click", NotLoadedMessage.ClickedRetry())
				.children(model.retrying ? "Trying again…" : "Try again"),
		}),
})
