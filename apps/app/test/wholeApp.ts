import { Effect } from "effect"
import { Component, Router } from "effect/ui"
import { HtmlPlay } from "effect/ui/html/testing"
import { app } from "../src/app.ts"
import { AppRoute } from "../src/routes.ts"
import { everything } from "./scene.ts"

/**
 * The whole app, at the router's address, as the browser has it: the shell and the page. The
 * test's layer meets every need its pages have, as `everything` says in its one place.
 */
export const wholeApp = Effect.gen(function* () {
	const props = yield* Router.props(AppRoute)
	return yield* HtmlPlay.make(app.App.pipe(Component.provide(everything)), props)
})
