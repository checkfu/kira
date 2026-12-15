import type { Router } from "effect/ui"
import { BrowserRouter } from "effect/ui/html"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import * as AgentConfirm from "./AgentConfirm.ts"
import * as AgentPage from "./AgentPage.ts"

// What every app's browser entry provides under its mounted root: the router on its routes, fetch,
// the page's agent tools (WebMCP), and the confirmation policy those tools read. The order matters:
// AgentPage reads its policy when it starts, so AgentConfirm is provided below it. An app that leaves
// AgentConfirm out has every consequential agent step refused, even with the dialog mounted.
//
//   const Main = AgentApp.platform(BrowserHost.mount(App, Router.props(AppRoute), root), { routes: AppRoute, allow, tasks })
//   Layer.launch(Main).pipe(Effect.runFork)
//
// The WebMCP polyfill for development stays in the entry (`if (import.meta.env.DEV) await import(…)`):
// it's a top-level await on the app's own bundler.

export const platform = <ROut, E, RIn>(
	mounted: Layer.Layer<ROut, E, RIn>,
	options: {
		readonly routes: Router.Routes
		readonly allow: AgentPage.AllowList
		readonly tasks?: ReadonlyArray<AgentPage.TaskTool>
		/** AgentConfirm's options: how long a step waits for a person (2 minutes by default) */
		readonly confirm?: Parameters<typeof AgentConfirm.layer>[0]
	},
) =>
	mounted.pipe(
		Layer.provide([
			BrowserRouter.layer({ routes: options.routes }),
			FetchHttpClient.layer,
			AgentPage.layer(
				options.tasks === undefined
					? { allow: options.allow }
					: { allow: options.allow, tasks: options.tasks },
			),
		]),
		Layer.provide(AgentConfirm.layer(options.confirm)),
	)
