import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { HOUR, slaFact } from "../src/Dates.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's side column reads in three headed groups: its properties, its labels, its project.
// Each group's control opens the same menu its key does.

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const heading = (name: string) => HtmlLocator.role("heading", { name })
const labels = HtmlLocator.role("group", { name: "Labels" })
const project = HtmlLocator.role("group", { name: "Project" })
const button = (name: string) => HtmlLocator.role("button", { name })

describe("an issue's side column", () => {
	it("heads its labels and its project apart from its properties", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.labels.create({ id: "l1", name: "Bug", color: "red" }, person(BEA, 2), "l")
			board.issues.file({ id: "i1", title: "Ship it", project: "p1" }, person(BEA, 3), "i")
			board.issues.edit("i1", "labels", "[]", '["l1"]', person(BEA, 4), "il")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			for (const name of ["Properties", "Labels", "Project"]) {
				yield* page.expect(heading(name)).toExist()
			}
			yield* page.expect(Locator.inside(labels, button("Labels: Bug"))).toExist()
			yield* page.expect(Locator.inside(project, button("Project: Launch"))).toExist()
			// the rest stay with the properties
			yield* page.expect(Locator.inside(labels, button("Assign"))).toBeAbsent()
			yield* page.expect(Locator.inside(project, button("Assign"))).toBeAbsent()
			yield* page.click(button("Labels: Bug"))
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("says the time its SLA leaves it as one of its properties, and only while one does", async () => {
		const { layer } = world((board) => {
			board.slas.keep(
				{
					id: "s1",
					project: null,
					conditions: [{ field: "priority", is: "urgent" }],
					to: "in_progress",
					hours: 4,
				},
				person(BEA, Date.now() - 2),
				"s",
			)
			board.issues.file(
				{ id: "i1", title: "Down", priority: "urgent" },
				person(BEA, Date.now()),
				"i",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("SLA: 4h left")).toExist()
			yield* page.click(button("Status: Backlog"))
			yield* page.click(HtmlLocator.role("menuitem", { name: "In Progress" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("SLA: ")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("reads its SLA in red once it is late", () => {
		assert.deepStrictEqual(slaFact(null, 5), [])
		assert.strictEqual(slaFact(2 * HOUR, HOUR)[0]?.tone, "plain")
		assert.strictEqual(slaFact(HOUR, 2 * HOUR)[0]?.tone, "danger")
		assert.match(slaFact(HOUR, 2 * HOUR)[0]?.words ?? "", /^SLA: 1h late, /)
	})

	it("offers to add what it has none of", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.issues.file({ id: "i1", title: "Ship it" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.expect(Locator.inside(labels, button("Add label"))).toExist()
			yield* page.click(Locator.inside(project, button("Add to project")))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Launch" }))
			yield* TestHost.settle
			yield* page.expect(Locator.inside(project, button("Project: Launch"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
