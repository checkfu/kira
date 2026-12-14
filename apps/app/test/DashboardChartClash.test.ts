import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EXAMPLES } from "../src/dashboard/Charts.ts"
import { DashboardPage } from "../src/DashboardPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A chart's editor stays open while the page re-reads its dashboard on the workspace's pulse. A
// save must go from the charts the person was looking at, so the board can refuse it when a
// teammate has changed them since: taken from the newest charts, the same place in the list can
// be another chart, and the save writes over it without a word.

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
							view: () =>
								h.div.children(
									// what listens to the workspace's pulse, as in the app
									LiveIssues(h, { key: "live" }),
									DashboardPage(h, { key: "page", props: { id: "dash_1" } }),
								),
						}),
				}),
		}),
})

/** The chart's own title, in its editor: the dashboard's title is a field of the same name. */
const title = HtmlLocator.role("textbox", { name: "Title" }).pipe(
	Locator.inside(HtmlLocator.role("dialog")),
)
const question = EXAMPLES[0]?.question
const chart = (title: string) => ({ title, question })
const THREE = [chart("One"), chart("Two"), chart("Three")]

describe("a chart changed while a teammate changes the dashboard", () => {
	it("is not written over another chart: the save is refused and the editor keeps it", async () => {
		const { board, layer, pulse } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
			board.dashboards.edit("dash_1", "charts", "[]", JSON.stringify(THREE), person(BEA, 3), "d2")
		})
		const titles = () => board.dashboards.get("dash_1")?.charts.map((each) => each.title)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change Two" }))
			yield* page.type(title, "Two, renamed")
			// a teammate removes the first chart while this editor is open, and the page hears of it
			const now = JSON.stringify(board.dashboards.get("dash_1")?.charts)
			board.dashboards.edit(
				"dash_1",
				"charts",
				now,
				JSON.stringify(THREE.slice(1)),
				person(BEA, 30),
				"d-other",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			yield* TestHost.settle
			// the third chart is not replaced, and nothing was saved from what is no longer there
			assert.deepStrictEqual(titles(), ["Two", "Three"])
			// the editor is still open with the person's words, and says why
			yield* page.expect(title).toHaveValue("Two, renamed")
			yield* page.expect(HtmlLocator.role("dialog")).toHaveText(/Your chart is still here/u)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("saves a changed chart in its own place when nobody else changed the dashboard", async () => {
		const { board, layer } = world((board) => {
			board.dashboards.create({ id: "dash_1", title: "Work" }, person(BEA, 2), "d1")
			board.dashboards.edit("dash_1", "charts", "[]", JSON.stringify(THREE), person(BEA, 3), "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDashboard, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change Two" }))
			yield* page.type(title, "Two, renamed")
			yield* page.click(HtmlLocator.role("button", { name: "Save chart" }))
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.dashboards.get("dash_1")?.charts.map((each) => each.title),
				["One", "Two, renamed", "Three"],
			)
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
