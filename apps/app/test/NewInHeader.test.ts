import { AppRoute } from "../src/routes.ts"
import { Router, UiSchema } from "effect/ui"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationsPage } from "../src/AutomationsPage.ts"
import { DashboardsPage } from "../src/DashboardsPage.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: "New x" in a page's header is a quiet button with a plus
// everywhere but Dashboards, where it was outlined with no plus. It is drawn as the others are, from
// one shared piece (ListToolbar.ts): Issues, Projects and Dashboards draw the same button as
// Automations.

/** The Automations page as the shell draws it. */
const TheAutomations = Html.component({
	name: "TheAutomations",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "Every" } } }),
						}),
				}),
		}),
})

/** The Dashboards page as the shell draws it. */
const ListRoute = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

const TheDashboards = Html.component({
	name: "TheDashboards",
	model: Schema.Struct({ route: AppRoute }),
	message: ListRoute,
}).make({
	// where the test's router starts ("/"): the page shows the views until a pill moves the address
	init: () => ({ route: AppRoute.Issues({ search: {} }) }),
	update: (_, message) => ListRoute.match(message, { ChangedRoute: ({ route }) => ({ route }) }),
	// the pill lit is the address's: a pick goes there, and the page reads it back
	subscriptions: ({ model }) => [
		Router.subscription(AppRoute, model.route, (route) => ListRoute.ChangedRoute({ route })),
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
								DashboardsPage(h, {
									key: "page",
									props: {
										show: route._tag === "Dashboards" ? (route.search.show ?? "views") : "views",
									},
								}),
						}),
				}),
		}),
})

/** The Issues page as the shell draws it. */
const TheIssues = Html.component({
	name: "TheIssues",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

/** The Projects page as the shell draws it. */
const TheProjects = Html.component({
	name: "TheProjects",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								ProjectsPage(h, { key: "page", props: { layout: "list", zoom: "month" } }),
						}),
				}),
		}),
})

/** The header's one button named `name`, kept as drawn for the test to read after. */
const buttonKept = (name: string) => {
	let found: ReadonlyArray<Locator.Node> = []
	const locator = Locator.make(name, (root) => {
		const all = Locator.all(
			root,
			Locator.inside(Locator.tag("header"), HtmlLocator.role("button", { name })),
		)
		found = all
		return all
	})
	return { locator, found: () => found[0] }
}

const classOf = (node: Locator.Node | undefined) => String(node?.attrs?.["class"] ?? "")
const hasPlus = (node: Locator.Node | undefined) =>
	node !== undefined && Locator.elements(node).some((each) => each.tag === "svg")

describe("New x in a list page's header", () => {
	it("is the same quiet button, with its plus, on Issues, Projects, Dashboards and Automations", async () => {
		const automation = buttonKept("New automation")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomations, {})
			yield* page.expect(automation.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(world().layer)), Effect.runPromise)
		const dashboard = buttonKept("New dashboard")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboards, {})
			// the page opens on its Views pill; New dashboard is the Dashboards pill's
			yield* page.click(HtmlLocator.role("radio", { name: "Dashboards" }))
			yield* page.expect(dashboard.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(world().layer)), Effect.runPromise)
		const issue = buttonKept("New issue")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssues, {})
			yield* page.expect(issue.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(world().layer)), Effect.runPromise)
		const project = buttonKept("New project")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjects, {})
			yield* page.expect(project.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(world().layer)), Effect.runPromise)
		const theirs = automation.found()
		assert.isTrue(hasPlus(theirs))
		assert.notStrictEqual(classOf(theirs), "")
		for (const ours of [dashboard.found(), issue.found(), project.found()]) {
			assert.isTrue(hasPlus(ours))
			assert.strictEqual(classOf(ours), classOf(theirs))
		}
	})
})
