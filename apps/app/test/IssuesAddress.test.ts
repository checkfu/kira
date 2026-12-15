import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// UIX-2: a list's filter is its address's. The page stays mounted from one address to the next, as
// it does in the app, so what it shows is what a reload or a copied link would.

const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

/** The app's two issue pages, each kept mounted while the address changes under it. */
const Lists = Html.component({
	name: "Lists",
	props: Schema.Struct({ route: AppRoute }),
	model: Schema.Struct({ route: AppRoute }),
	message: AppMessage,
}).make({
	init: ($) => ({ route: $.props.route }),
	update: (_, message) => AppMessage.match(message, { ChangedRoute: ({ route }) => ({ route }) }),
	subscriptions: ({ model }) => [
		Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
	],
	view: (h, { route }) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								route._tag === "MyIssues"
									? IssuesPage(h, {
											key: "my-issues",
											props: {
												project: null,
												list: "mine",
												mine: route.search.tab ?? "assigned",
												layout: "list",
												chosen: chosenOf(route.search),
											},
										})
									: IssuesPage(h, {
											key: "issues",
											props: {
												project: null,
												list: "all",
												layout: "list",
												// Settings opens over this list, and its address says no filter
												...(route._tag === "Issues"
													? { chosen: chosenOf(route.search) }
													: { over: "Settings" }),
											},
										}),
						}),
				}),
		}),
})

const filed = () =>
	world((board) => {
		board.issues.file({ id: "a", title: "Still to do", status: "todo" }, person(BEA, 2), "k1")
		board.issues.file({ id: "b", title: "Done and gone", status: "done" }, person(BEA, 2), "k2")
	})

const go = (route: typeof AppRoute.Type) =>
	Effect.flatMap(Router.Router, (router) => router.push(route)).pipe(
		Effect.andThen(TestHost.settle),
	)

const chips = HtmlLocator.role("group", { name: "Filters" })

describe("an issue list's filter and its address", () => {
	it("follows the address while the page stays: a link to a filter, then the plain list", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Lists, { route: AppRoute.Issues({ search: {} }) })
			yield* TestHost.settle
			yield* page.expect(Locator.text("Done and gone")).toExist()
			yield* go(AppRoute.Issues({ search: { status: "todo" } }))
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			yield* page.expect(chips).toExist()
			yield* go(AppRoute.Issues({ search: {} }))
			yield* page.expect(Locator.text("Done and gone")).toExist()
			yield* page.expect(chips).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(filed().layer), Effect.runPromise)
	})

	it("is kept behind Settings, whose address names none, and gone when Settings closes to the plain list", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Lists, { route: AppRoute.Issues({ search: {} }) })
			yield* go(AppRoute.Issues({ search: { status: "todo" } }))
			yield* go(AppRoute.Settings())
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			yield* go(AppRoute.Issues({ search: {} }))
			yield* page.expect(Locator.text("Done and gone")).toExist()
		}).pipe(Effect.scoped, Effect.provide(filed().layer), Effect.runPromise)
	})

	it("rides along when another pill is chosen, in the address and in the list", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Lists, { route: AppRoute.Issues({ search: {} }) })
			const at = Router.currentRoute(AppRoute)
			yield* go(AppRoute.MyIssues({ search: { status: "todo" } }))
			yield* page.click(HtmlLocator.role("radio", { name: "Created" }))
			yield* TestHost.settle
			assert.deepStrictEqual((yield* at).search, { tab: "created", status: "todo" })
			yield* page.expect(Locator.text("Still to do")).toExist()
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "All" }))
			yield* TestHost.settle
			const all = yield* at
			assert.deepStrictEqual([all._tag, all.search], ["Issues", { status: "todo" }])
			yield* page.expect(Locator.text("Done and gone")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(filed().layer), Effect.runPromise)
	})

	it("keeps the filter menu open as a choice goes into the address", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Lists, { route: AppRoute.Issues({ search: {} }) })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /^Status/u }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /^Todo/u }))
			yield* TestHost.settle
			const chosen = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(chosen.search, { status: "todo" })
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: /^Done/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(filed().layer), Effect.runPromise)
	})
})
