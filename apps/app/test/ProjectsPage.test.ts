import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The projects list on a real board in memory: a table, with its columns named and each
// project's issues counted.

/** The projects list as the shell draws it: under the words, the clock and the toasts. */
const AllProjects = Html.component({
	name: "AllProjects",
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
							view: () => ProjectsPage(h, { key: "page" }),
						}),
				}),
		}),
})

describe("the projects list", () => {
	it("names its columns and counts each project's issues", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.issues.file({ id: "a", title: "One", project: "p1" }, person(BEA, 3), "k2")
			board.issues.file(
				{ id: "b", title: "Two", project: "p1", status: "done" },
				person(BEA, 4),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			for (const name of ["Name", "Health", "Target date", "Issues", "Status"]) {
				yield* page.expect(Locator.text(name, { exact: true })).toExist()
			}
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Issues: 2" })).toExist()
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Status: 50%" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
