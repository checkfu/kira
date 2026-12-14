import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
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

/** every project the board holds: its name and its description */
const made = (board: ReturnType<typeof world>["board"]) =>
	board.projects
		.list({}, { take: 10 })
		.entries.map((one) => [one.title, board.projects.get(one.id)?.description])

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

describe("the projects list, by keyboard", () => {
	// The rule a new issue keeps: Enter in the name goes on, and only Cmd/Ctrl+Enter or the button makes it
	it("Enter in a new project's name goes on to its description, and Cmd+Enter makes it", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			// an empty list offers it twice (its header and its empty words): the header's
			yield* page.click(
				Locator.make("the first New project button", (root) =>
					Locator.all(root, HtmlLocator.role("button", { name: "New project" })).slice(0, 1),
				),
			)
			const name = HtmlLocator.label("Project name")
			const description = HtmlLocator.label("Description")
			yield* page.type(name, "Launch")
			yield* page.keydown(name, "Enter")
			yield* TestHost.settle
			// nothing is made yet, and the caret is in the description
			assert.deepStrictEqual(made(board), [])
			yield* page.expect(description).toBeFocused()
			yield* page.type(description, "Ship it in spring")
			yield* page.keydown(description, "Enter", { meta: true })
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [["Launch", "Ship it in spring"]])
	})

	// SEEN in the new issue form, and the same here: Cmd+Enter in the name did nothing
	it("Cmd+Enter makes a new project from its name too", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.click(
				Locator.make("the first New project button", (root) =>
					Locator.all(root, HtmlLocator.role("button", { name: "New project" })).slice(0, 1),
				),
			)
			const name = HtmlLocator.label("Project name")
			yield* page.type(name, "Launch")
			yield* page.keydown(name, "Enter", { meta: true })
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [["Launch", ""]])
	})

	it("opens the focused project on Enter", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			const list = HtmlLocator.role("treegrid", { name: "Projects" })
			// the first j lands on the status group's heading, the next on its one row
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "Enter")
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				[at._tag, at._tag === "Project" ? at.params.id : null],
				["Project", "p1"],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
