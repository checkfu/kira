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
		Effect.map(
			Effect.service(Router.Router),
			(router) =>
				({ href }: { readonly href: string }) =>
					router.navigate(href),
		),
	)
}

/**
 * Back one step when the app has a page before this one, as the browser's back button would; with
 * nothing before it (the page was opened from its address), follow `href` instead, so going back
 * never leaves the app.
 */
export class BackOr extends Command.Service<BackOr>()("uicontext/BackOr", {
	args: { href: Schema.String },
	success: Router.Outcome,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Router.Router),
			(router) =>
				({ href }: { readonly href: string }) =>
					router.location().index > 0 ? router.back : router.navigate(href),
		),
	)
}
