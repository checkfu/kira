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
import { AppRoute, projectHref } from "../src/routes.ts"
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

/** A list row by its title. */
const linkTo = (href: string) =>
	Locator.make(`a link to ${href}`, (root) =>
		Locator.elements(root).filter((node) => node.attrs?.["href"] === href),
	)

const rowOf = (title: string) =>
	Locator.make(`the row of ${title}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes(title),
		),
	)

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
			for (const name of ["Name", "Issues", "Progress"]) {
				yield* page.expect(Locator.text(name, { exact: true })).toExist()
			}
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Issues: 2" })).toExist()
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Progress: 50%" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** The quiet row of column names over the rows: the one that names the title's column "Name". */
const headRow = Locator.make("the row of column names", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.attrs?.["aria-hidden"] === "true" &&
			(node.children ?? []).some((child) => Locator.textOf(child) === "Name"),
	),
)

/** A node's children's widths, in order: each column slot sets its width in its style. */
const slotWidths = (node: Locator.Node): ReadonlyArray<string> =>
	(node.children ?? []).flatMap((child) => {
		// a row's title and the cells after it sit in one box beside its marks (display: contents
		// on a wide row), so its slots are that box's children
		if (child.attrs?.["data-row-body"] !== undefined) {
			return slotWidths(child)
		}
		const style = child.attrs?.["style"]
		return style === undefined ? [] : [style]
	})

describe("the projects list's columns", () => {
	// SEEN in a browser: "Health" and "Target date" headed empty space, and "Issues" and the next
	// sat left of their values. The names are drawn in a smaller type, and a width in characters
	// is measured in the element's own type, so every named column was narrower than its cells
	it("puts each column's name over its column: the names and the rows take the same pixel widths", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch", target: 20_271_214 }, person(BEA, 2), "k1")
			board.issues.file({ id: "a", title: "One", project: "p1" }, person(BEA, 3), "k2")
			board.updates.post(
				{ id: "u1", project: "p1", health: "at_risk", description: "Slipping" },
				person(BEA, 4),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			const named = slotWidths(page.root.get(headRow))
			const row = page.root.all(rowOf("Launch"))
			// health, target date, issues, progress: each named, each sized
			assert.strictEqual(named.length, 4)
			assert.deepStrictEqual(
				named.filter((width) => /\dch\b|\.8ch/.test(width)),
				[],
				"no column is sized in characters of its own type",
			)
			assert.strictEqual(row.length, 1)
			assert.deepStrictEqual(row.flatMap(slotWidths), named)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: every column had its name but the last, the faces at the row's end
	it("heads the column of faces Lead", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			yield* page
				.expect(Locator.text("Lead", { exact: true }).pipe(Locator.inside(headRow)))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// a project's status is the group it sits under; the column holds how far along its issues are
	it("heads the percent column Progress, not Status", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			yield* page
				.expect(Locator.text("Progress", { exact: true }).pipe(Locator.inside(headRow)))
				.toExist()
			yield* page
				.expect(Locator.text("Status", { exact: true }).pipe(Locator.inside(headRow)))
				.toBeAbsent()
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Progress: 0%" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves out Health and Target date while no listed project has one", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Docs" }, person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			// the row of names is there, with the columns that are
			yield* page
				.expect(Locator.text("Issues", { exact: true }).pipe(Locator.inside(headRow)))
				.toExist()
			for (const name of ["Health", "Target date"]) {
				yield* page
					.expect(Locator.text(name, { exact: true }).pipe(Locator.inside(headRow)))
					.toBeAbsent()
			}
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Issues: 0" })).toHaveCount(2)
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Health: No updates" })).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("gridcell", { name: "Target date: No target" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows Health and Target date for every row once one listed project has one", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch", target: 20_271_214 }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Docs" }, person(BEA, 3), "k2")
			board.updates.post(
				{ id: "u1", project: "p1", health: "at_risk", description: "Slipping" },
				person(BEA, 4),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			for (const name of ["Health", "Target date"]) {
				yield* page
					.expect(Locator.text(name, { exact: true }).pipe(Locator.inside(headRow)))
					.toExist()
			}
			yield* page.expect(HtmlLocator.role("gridcell", { name: "Health: At risk" })).toExist()
			yield* page
				.expect(HtmlLocator.role("gridcell", { name: "Health: No updates" }))
				.toHaveCount(1)
			yield* page
				.expect(HtmlLocator.role("gridcell", { name: "Target date: No target" }))
				.toHaveCount(1)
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

	// SEEN in a bug bash: a name typed into New project, then Escape, and the next open was empty:
	// what was typed was gone with no word. Kept for the next open as a new issue's is, until made or
	// discarded. Escape is the kit dialog's own (a mount this host does not run) and asks the same
	// close as a press on the dialog's trigger, which the host can press
	it("keeps a new project's name and words when its dialog closes, until discarded", async () => {
		const { layer, board } = world()
		const header = Locator.make("the header's New project", (root) =>
			Locator.all(root, HtmlLocator.role("button", { name: "New project" })).slice(0, 1),
		)
		const name = HtmlLocator.label("Project name")
		const description = HtmlLocator.label("Description")
		const discard = HtmlLocator.role("button", { name: "Discard" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			const opened = page.click(header)
			const closed = page.click(header)
			yield* opened
			yield* page.expect(discard).toBeAbsent()
			yield* page.type(name, "prj-kept")
			yield* page.type(description, "Half a thought")
			yield* closed
			yield* TestHost.settle
			yield* opened
			yield* page.expect(name).toHaveValue("prj-kept")
			yield* page.expect(description).toHaveValue("Half a thought")
			yield* page.click(discard)
			yield* TestHost.settle
			yield* opened
			yield* page.expect(name).toHaveValue("")
			yield* page.expect(discard).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [])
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

// SEEN: an archived project was under none of the tabs, and the only way back to it was its
// address. Now the Archived tab lists the archived ones, and no other tab does; a row opens the
// project's page, where Restore is.
describe("the projects list's Archived tab", () => {
	it("lists an archived project there and under no other tab, its row opening its page", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Old plan" }, person(BEA, 2), "k2")
			board.projects.edit("p2", "archived", false, true, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllProjects, {})
			yield* page.expect(Locator.text("Launch")).toExist()
			yield* page.expect(Locator.text("Old plan")).toBeAbsent()
			for (const tab of ["Active", "Backlog", "Closed", "All projects"]) {
				yield* page.click(HtmlLocator.role("radio", { name: tab }))
				yield* TestHost.settle
				yield* page.expect(Locator.text("Old plan")).toBeAbsent()
			}
			yield* page.click(HtmlLocator.role("radio", { name: "Archived" }))
			yield* TestHost.settle
			yield* page.expect(rowOf("Old plan")).toExist()
			yield* page.expect(Locator.text("Launch")).toBeAbsent()
			yield* page.expect(linkTo(projectHref("p2"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
})
