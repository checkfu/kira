import { AppRoute } from "../src/routes.ts"
import { Router, UiSchema } from "effect/ui"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AskQuestion, CreateDashboard } from "../src/Kira.ts"
import { blankQuestion } from "../src/dashboard/Charts.ts"
import { DashboardPage } from "../src/DashboardPage.ts"
import { DashboardsPage } from "../src/DashboardsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { person } from "@kira/board/Values"
import { BEA, StageMessage, world } from "./world.ts"

// Dashboards on a real board in memory: the list, and one dashboard's charts, added from an
// example with the answer shown before it is saved, and taken away again.

const ListRoute = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } })

const TheList = Html.component({
	name: "TheList",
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

const TheDashboard = Html.component({
	name: "TheDashboard",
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
							view: () => DashboardPage(h, { key: "page", props: { id: "dash_1" } }),
						}),
				}),
		}),
})

const NOTHING = {
	status: [],
	priority: [],
	assignee: [],
	delegate: [],
	project: [],
	archived: [],
	parent: [],
	outside: [],
	labels: [],
	creator: [],
	member: [],
	milestone: [],
	cycle: [],
	due: [],
	created: [],
	updated: [],
	title: [],
	not: [],
}

describe("saved views", () => {
	// KIR-1077: the Owner column read the saver's email where every other list names the person
	it("name who saved each, not their address", async () => {
		const { layer } = world((board) => {
			board.views.save(
				{
					id: "v1",
					name: "Done ones",
					home: "all",
					tab: "all",
					chosen: { ...NOTHING, status: ["done"] },
					layout: "list",
				},
				person(BEA, 6),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Done ones")).toExist()
			yield* page.expect(Locator.text("Bea", { exact: false })).toExist()
			yield* page.expect(Locator.text(BEA, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("dashboards", () => {
	it("distinguishes days within a month in a sparse daily chart", async () => {
		const { layer } = world((board) => {
			for (const [i, date] of [
				new Date(2026, 0, 1, 12),
				new Date(2026, 11, 10, 12),
				new Date(2026, 11, 11, 12),
			].entries()) {
				board.issues.file({ id: `i${i}`, title: "Issue" }, person(BEA, date.getTime()), `f${i}`)
			}
			board.dashboards.create(
				{
					id: "dash_1",
					title: "Daily",
					charts: [
						{
							title: "Activity",
							question: {
								view: "lake_issues",
								filters: [],
								bucket: "day",
								shape: "line",
								measure: { count: true },
								limit: 100,
								order: "label",
							},
						},
					],
				},
				person(BEA, 6),
				"dashboard",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.click(HtmlLocator.role("button", { name: "View as table" }))
			yield* page.expect(Locator.text("Thu, Dec 10, 2026")).toExist()
			yield* page.expect(Locator.text("Fri, Dec 11, 2026")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers one new dashboard at a time while creation is pending", async () => {
		const { layer } = world()
		const pending = CreateDashboard.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Dashboards" }))
			const create = HtmlLocator.role("button", { name: "New dashboard" })
			yield* page.click(create)
			yield* page.expect(create).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide([layer, pending]), Effect.runPromise)
	})

	it("lists each with how many charts it holds", async () => {
		const { layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			// the page opens on its Views pill: the dashboards are the other
			yield* page
				.expect(HtmlLocator.role("radio", { name: "Views" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.expect(HtmlLocator.role("button", { name: "New dashboard" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "Dashboards" }))
			yield* page.expect(Locator.text("Work")).toExist()
			yield* page.expect(Locator.text("0 charts")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New dashboard" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("finds archived dashboards separately from active dashboards", async () => {
		const { layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Mercury" }, person(BEA, 2), "d1")
			board.dashboards.edit("dash_1", "archived", false, true, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Dashboards" }))
			yield* page.expect(Locator.text("Mercury")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Show archived" }))
			yield* page.expect(Locator.text("Mercury")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Show active" }))
			yield* page.expect(Locator.text("Mercury")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-265: "Dashboards" in the sidebar is Views: the saved views of the issue lists, and the
	// dashboards, two pills of one page. Opening a view goes to it; with none, the page says how to save one.
	it("lists the saved views, each opening its own page, and says how to save one when there are none", async () => {
		const empty = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("No saved views yet")).toExist()
			yield* page.expect(Locator.text("press Save", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(empty.layer), Effect.runPromise)
		const { layer } = world((board) => {
			board.views.save(
				{
					id: "view_1",
					name: "Urgent bugs",
					home: "all",
					tab: "all",
					chosen: NOTHING,
					layout: "list",
				},
				person(BEA, 2),
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Urgent bugs")).toExist()
			yield* page.expect(Locator.attr("href", "/view/view_1")).toExist()
			yield* page.expect(Locator.text("No saved views yet")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: an archived one still offered Change and Remove, and each press was refused
	it("offers no change to an archived one", async () => {
		const { layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
			const charts = [{ title: "Total", question: { ...blankQuestion(), shape: "number" } }]
			board.dashboards.edit("dash_1", "charts", "[]", JSON.stringify(charts), person(BEA, 3), "c1")
			board.dashboards.edit("dash_1", "archived", false, true, person(BEA, 4), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.expect(HtmlLocator.role("article", { name: "Total" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Change Total" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Remove Total" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Title")).toHaveAttribute("readonly", "")
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Change Total" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1153): a dashboard could not be archived from its page, so each one made stayed
	it("is archived from its page and restored again", async () => {
		const { board, layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.expect(Locator.text("No charts yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Archive" }))
			yield* page.expect(Locator.text("This dashboard is archived")).toExist()
			assert.isTrue(board.dashboards.get("dash_1")?.archived)
			assert.deepStrictEqual(board.dashboards.list(), [])
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(Locator.text("This dashboard is archived")).toBeAbsent()
			assert.isFalse(board.dashboards.get("dash_1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1152): the breadcrumb, a reload or a link opened the Views tab
	it("leads back to the Dashboards tab, which is in the address", async () => {
		const { layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Dashboards" }))
				.toHaveAttribute("href", "/dashboards?show=dashboards")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a chart's source is gone, and lets another be picked for it", async () => {
		const { board, layer } = world((board) => {
			const gone = { ...blankQuestion(), view: "lake_error_counts" as const }
			board.dashboards.create(
				{ id: "dash_1", title: "Work", charts: [{ title: "Errors", question: gone }] },
				person(BEA, 2),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.expect(Locator.text("This source is no longer available.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Change Errors" }))
			const view = HtmlLocator.label("Counts")
			yield* page.expect(view).toHaveValue("lake_error_counts")
			yield* page.change(view, "lake_issues")
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			assert.strictEqual(board.dashboards.get("dash_1")?.charts[0]?.question.view, "lake_issues")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the selected example when the chart is named after another", async () => {
		const { layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			const example = HtmlLocator.label("Start from")
			const title = Locator.inside(
				HtmlLocator.role("dialog"),
				HtmlLocator.role("textbox", { name: "Title" }),
			)
			yield* page.change(example, "4")
			yield* page.type(title, "Issues by status")
			yield* page
				.expect(HtmlLocator.role("option", { name: "Coding sessions a day, by agent" }))
				.toHaveAttribute("selected", "")
			yield* page.expect(HtmlLocator.label("Counts")).toHaveValue("lake_sessions")
			yield* page.change(example, "0")
			yield* page.expect(HtmlLocator.label("Counts")).toHaveValue("lake_issues")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("returns to the preset counts in both the preview and reopened chart", async () => {
		const { board, layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			const view = HtmlLocator.label("Counts")
			const group = HtmlLocator.label("Split by")
			yield* page.change(view, "lake_sessions")
			yield* page.change(view, "lake_changes")
			yield* page.change(HtmlLocator.label("Start from"), "4")
			yield* page.expect(HtmlLocator.label("Preview")).toExist()
			yield* page.expect(view).toHaveValue("lake_sessions")
			yield* page.expect(group).toHaveValue("harness")
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			assert.strictEqual(board.dashboards.get("dash_1")?.charts[0]?.question.view, "lake_sessions")
			yield* page.click(
				HtmlLocator.role("button", { name: "Change Coding sessions a day, by agent" }),
			)
			yield* page.expect(view).toHaveValue("lake_sessions")
			yield* page.expect(group).toHaveValue("harness")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("charts what models cost, saying what had no price, and by the date finished", async () => {
		const at = Date.now()
		const { board, layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
			board.code.host({ id: "s1", title: "Fix", prompt: "Fix", model: "m" }, person(BEA, 3), "s1")
			board.costs.keep("s1", [
				{ turn: 1, micros: 1_250_000, unpriced: 0, at },
				{ turn: 2, micros: null, unpriced: 2, at },
			])
			board.issues.file({ id: "a", title: "One", status: "done" }, person(BEA, at), "k1")
			board.issues.file({ id: "b", title: "Two" }, person(BEA, at), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			const preview = (words: string) =>
				Locator.inside(HtmlLocator.label("Preview"), Locator.text(words, { exact: false }))
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			yield* page.change(HtmlLocator.label("Start from"), "3")
			yield* page.click(HtmlLocator.role("radio", { name: "Table" }))
			yield* page.expect(preview("At least $1.25")).toExist()
			yield* page.expect(preview("gave no price for 2 requests")).toExist()
			// split by what it was for, in the page's words
			yield* page.click(HtmlLocator.role("radio", { name: "No" }))
			yield* page.change(HtmlLocator.label("Split by"), "kind")
			yield* page.expect(preview("Coding sessions")).toExist()
			// issues over time, by the day they were finished in place of the day they were made
			yield* page.change(HtmlLocator.label("Counts"), "lake_issues")
			yield* page.click(HtmlLocator.role("radio", { name: "By week" }))
			yield* page.click(HtmlLocator.role("radio", { name: "Table" }))
			yield* page.expect(preview("2")).toExist()
			yield* page.change(HtmlLocator.label("By the date it was"), "finished_at")
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			const [chart] = board.dashboards.get("dash_1")?.charts ?? []
			assert.strictEqual(chart?.question.when, "finished_at")
			const kept = board.dashboards.get("dash_1")
			assert.deepStrictEqual(
				(kept === undefined ? [] : board.dashboards.answered(kept, at)).map(({ answers }) =>
					answers.map(({ value }) => value),
				),
				[[1]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the assignee column for unassigned issues in a table split by day", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "One" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Two", assignee: BEA }, person(BEA, 3), "k2")
			board.issues.file({ id: "c", title: "Three", assignee: BEA }, person(BEA, 4), "k3")
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 5), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			const cells = HtmlLocator.role("cell")
			const rows = () =>
				page.root
					.all(HtmlLocator.role("row"))
					.map((row) => Locator.all(row, cells).map(Locator.textOf))
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			yield* page.change(HtmlLocator.label("Split by"), "assignee")
			yield* page.click(HtmlLocator.role("radio", { name: "Table" }))
			assert.deepStrictEqual(rows(), [
				["Bea", "2"],
				["None", "1"],
			])
			yield* page.click(HtmlLocator.role("radio", { name: "By day" }))
			const byDay = () => rows().map((row) => row.slice(1))
			assert.deepStrictEqual(byDay(), [
				["None", "1"],
				["Bea", "2"],
			])
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			assert.deepStrictEqual(byDay(), [
				["None", "1"],
				["Bea", "2"],
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("explains an empty table in the preview and saved chart until the filter is cleared", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Old issue" }, person(BEA, 2), "k1")
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 3), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			const empty = Locator.text("Nothing to count yet.")
			const since = HtmlLocator.label("Reaching back")
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			yield* page.change(since, "7")
			yield* page.click(HtmlLocator.role("radio", { name: "Table" }))
			yield* page.expect(Locator.inside(HtmlLocator.label("Preview"), empty)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			yield* page.expect(Locator.inside(HtmlLocator.role("article"), empty)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Change Issues by status" }))
			yield* page.change(since, "")
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			yield* page.expect(empty).toBeAbsent()
			yield* page.expect(HtmlLocator.role("cell", { name: "Backlog" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a chart from an example, shows its answer first, and takes it away again", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "a", title: "One" }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Two" }, person(BEA, 3), "k2")
			board.issues.file({ id: "c", title: "Three", status: "done" }, person(BEA, 4), "k3")
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.expect(Locator.text("No charts yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
			// the first example: issues by status, asked before it is saved
			yield* page.expect(HtmlLocator.label("Preview")).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Number" }))
			yield* page.expect(Locator.inside(HtmlLocator.label("Preview"), Locator.text("3"))).toExist()
			yield* page.click(HtmlLocator.role("radio", { name: "Table" }))
			yield* page.expect(HtmlLocator.role("cell", { name: "Done" })).toExist()
			yield* page.expect(HtmlLocator.role("cell", { name: "Backlog" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			assert.deepStrictEqual(
				board.dashboards.get("dash_1")?.charts.map((chart) => [chart.title, chart.question.group]),
				[["Issues by status", "status"]],
			)
			yield* page.expect(HtmlLocator.role("article", { name: "Issues by status" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Remove Issues by status" }))
			assert.deepStrictEqual(board.dashboards.get("dash_1")?.charts, [])
			// each change a line of history
			assert.deepStrictEqual(
				board.history("dashboard", "dash_1").map((line) => line.field),
				["created", "charts", "charts"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a dashboard address", () => {
	// SEEN (KIR-1256): an address no dashboard has read "Couldn't load this dashboard" with a Try
	// again that can never help; every other kind says there is no such thing
	it("that no dashboard has says there is no such dashboard, with the way to the list", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.expect(Locator.text("There's no such dashboard")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Go to Dashboards" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

it("keeps the current preview when a slower initial answer arrives", async () => {
	const { layer } = world((board) => {
		board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
	})
	const held = Deferred.makeUnsafe<void>()
	const answers = AskQuestion.toLayer(
		Effect.succeed(({ question }) =>
			question.shape === "number"
				? Effect.succeed([{ label: null, series: null, value: 3, unpriced: 0 }])
				: Effect.as(Deferred.await(held), [
						{ label: "backlog", series: null, value: 1, unpriced: 0 },
					]),
		),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheDashboard, {})
		yield* page.click(HtmlLocator.role("button", { name: "Add chart" }))
		yield* page.expect(Locator.text("Asking…")).toExist()
		yield* page.click(HtmlLocator.role("radio", { name: "Number" }))
		const total = Locator.inside(HtmlLocator.label("Preview"), Locator.text("3"))
		yield* page.expect(total).toExist()
		yield* Deferred.succeed(held, undefined)
		yield* page.expect(total).toExist()
	}).pipe(Effect.scoped, Effect.provide([layer, answers]), Effect.runPromise)
})
