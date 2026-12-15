import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { Context, Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { reload } from "./kira/Client.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"

const PageStoppedMessage = UiSchema.TaggedEnum({ ClickedReload: {} })

/** How the page is loaded again from the server: a test gives its own. */
export const Reloading: Context.Reference<Effect.Effect<void>> = Context.Reference<
	Effect.Effect<void>
>("kira/Reloading", { defaultValue: () => reload })

/** Loads the page again from the server. */
export const ReloadPage = AppCommand.make("kira/ReloadPage", {}, () =>
	Effect.flatten(Effect.service(Reloading)),
)

/** What stands where a page was when a fault in it stopped it: that it did, and Reload. */
export const PageStopped = Html.component({
	name: "PageStopped",
	model: Schema.Struct({}),
	message: PageStoppedMessage,
}).make({
	init: () => ({}),
	update: ($, message) =>
		PageStoppedMessage.match(message, {
			ClickedReload: () => $.set($.model).run(ReloadPage.make({}).pipe(Command.asNoop)),
		}),
	view: (h) =>
		h.div.attrs({ role: "alert" }).children(
			EmptyState(h, {
				title: "This page stopped working",
				hint: "Something went wrong in it. What was saved before is kept. Reload the page to go on.",
				placement: "page",
				actions: Button(h, { size: "sm" })
					.on("click", PageStoppedMessage.ClickedReload())
					.children("Reload"),
			}),
		),
})

/**
 * A page that leaves a notice when it fails. A fault in a page takes away all it drew, and
 * without this its place is blank; the rail, the sidebar and every other page go on either way.
 */
export const staying = <M, C extends View.Child<M, unknown>>(h: Html.H<M>, page: C) => ({
	...page,
	fallback: page.fallback ?? (() => PageStopped(h, { key: "page-stopped" })),
})
