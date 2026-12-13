import { Effect, Schema } from "effect"
import { Command, Router } from "effect/ui"

// Following an address the way a click on a link to it would: one the app's routes know is a move
// inside the app, anything else a full page load. A view that draws its records as links opens
// one through this, so a host cannot forget to answer it.

/** Follow `href` as a link to it would be followed. */
export class FollowLink extends Command.Service<FollowLink>()("uicontext/FollowLink", {
	args: { href: Schema.String },
	success: Router.Outcome,
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Router.Router), (router) => ({ href }: { readonly href: string }) => router.navigate(href)),
	)
}
