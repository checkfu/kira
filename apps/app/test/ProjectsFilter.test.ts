import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { nothingChosenProjects, pickedProject, projectFilterOf } from "../src/ProjectFilter.ts"
import { projectViewOf } from "../src/ProjectDisplay.ts"
import { rowEnterPresses } from "../src/ui/uicontext/components/ChoicePicker.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The Projects list has the issues' Filter and Display: the same button, menu, chips and panel, over
// the fields a project has. Every project is in the page, so the list narrows and groups them itself.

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
					view: () => ToastProvider(h, { props: {}, view: () => ProjectsPage(h, { key: "page" }) }),
				}),
		}),
})

const filed = () =>
	world((board) => {
		board.projects.create(
			{ id: "p1", title: "Launch plan", status: "started", priority: "urgent" },
			person(BEA, 2),
			"k1",
		)
		board.projects.create(
			{ id: "p2", title: "Docs refresh", status: "planned", priority: "low" },
			person(BEA, 3),
			"k2",
		)
		board.projects.create(
			{ id: "p3", title: "Beta signup", status: "started", priority: "low" },
			person(BEA, 4),
			"k3",
		)
	})

describe("what is chosen becomes the list's own filter", () => {
	it("keeps what is chosen, or what is not, and words of the name", () => {
		assert.deepStrictEqual(projectFilterOf(nothingChosenProjects), { conditions: [], match: "all" })
		assert.deepStrictEqual(
			projectFilterOf({
				...nothingChosenProjects,
				status: ["started"],
				lead: [":none"],
				name: ["launch"],
				not: ["status", "lead", "name"],
			}),
			{
				conditions: [
					{ key: "status", op: "isNot", value: ["started"] },
					{ key: "lead", op: "isNotEmpty", value: null },
					{ key: "title", op: "notContains", value: "launch" },
				],
				match: "all",
			},
		)
		const picked = pickedProject({ step: "status", query: "" }, nothingChosenProjects, "started")
		assert.deepStrictEqual(picked.chosen.status, ["started"])
		assert.deepStrictEqual(pickedProject(picked.menu, picked.chosen, ":not").chosen.not, ["status"])
	})

	it("groups and orders from Display's choices: a second group, empty groups, the name, the target", () => {
		const view = projectViewOf({
			grouping: "lead",
			subGrouping: "status",
			ordering: "target",
			emptyGroups: true,
		})
		assert.deepStrictEqual(view, {
			groupBy: "lead",
			subGroupBy: "status",
			emptyGroups: true,
			sort: [{ key: "targetDay", direction: "asc" }],
		})
		assert.deepStrictEqual(
			projectViewOf({ grouping: null, subGrouping: null, ordering: null, emptyGroups: false }),
			{
				groupBy: "status",
				sort: [{ key: "priority", direction: "asc" }],
			},
		)
		assert.isNull(
			projectViewOf({
				grouping: "none",
				subGrouping: "status",
				ordering: "name",
				emptyGroups: false,
			}).groupBy,
		)
	})
})

describe("Enter in a picker's search", () => {
	// the rows are a stand-in for the popup's: each selector answers what the popup would
	const popup = (rows: Readonly<Record<string, string>>) => ({
		querySelector: (selector: string) => rows[selector] ?? null,
	})
	const FIRST = '[data-menu-item]:not([aria-disabled="true"])'

	it("presses the first row the search found when nothing is lit, as a filter's typed words are", () => {
		assert.strictEqual(
			rowEnterPresses(popup({ [FIRST]: "Title contains refund" }), true),
			"Title contains refund",
		)
	})

	it("presses the new-choice row first, and nothing when no words are typed or a row is lit", () => {
		assert.strictEqual(
			rowEnterPresses(popup({ "[data-new-choice]": "Make Bug", [FIRST]: "Other" }), true),
			"Make Bug",
		)
		assert.isNull(rowEnterPresses(popup({ [FIRST]: "Status" }), false))
		assert.isNull(
			rowEnterPresses(
				popup({ "[data-menu-item][data-highlighted]": "lit", [FIRST]: "Status" }),
				true,
			),
		)
	})
})

describe("the Projects list's Filter and Display", () => {
	it("narrows by typed name words, turns a field round, and clears", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjects, {})
			yield* page.expect(Locator.text("Docs refresh")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "launch")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Name contains “launch”" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Docs refresh")).toBeAbsent()
			yield* page.expect(Locator.text("Launch plan")).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Change the name filter: contains “launch”" }))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Clear" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Docs refresh")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the projects with a status, and the rest when turned round", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjects, {})
			yield* page.expect(Locator.text("Docs refresh")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.type(HtmlLocator.label("Filter by…"), "planned")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: /^Status › / }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Launch plan")).toBeAbsent()
			yield* page.expect(Locator.text("Docs refresh")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Change the status filter/u }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Is not" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Docs refresh")).toBeAbsent()
			yield* page.expect(Locator.text("Launch plan")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("groups by priority from Display, the panel the issues have", async () => {
		const { layer } = filed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProjects, {})
			yield* page.expect(Locator.text("Docs refresh")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(
				Locator.inside(HtmlLocator.role("group", { name: "Grouping" }), HtmlLocator.role("button")),
			)
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Priority" }))
			yield* TestHost.settle
			const heads = page.root
				.all(
					Locator.make("the groups", (root) =>
						Locator.elements(root).filter(
							(node) =>
								node.attrs?.["role"] === "row" &&
								node.attrs["aria-level"] === "1" &&
								node.attrs["aria-expanded"] !== undefined,
						),
					),
				)
				.map((node) => Locator.textOf(node))
			assert.lengthOf(heads, 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
