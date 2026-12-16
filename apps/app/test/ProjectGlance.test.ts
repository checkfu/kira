import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's overview says its status, priority, lead and dates as pills right under its name, and
// each opens the menu its row in the side column does: there, and not in both places at once.

const TheProject = Html.component({
	name: "TheProject",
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
						Toaster(h, { children: [ProjectPage(h, { key: "page", props: { id: "p1" } })] }),
				}),
		}),
})

const pills = HtmlLocator.role("group", { name: "At a glance" })
const pill = (name: string) => Locator.inside(pills, HtmlLocator.role("button", { name }))
const side = HtmlLocator.role("complementary", { name: "Properties" })
const row = (name: string) => Locator.inside(side, HtmlLocator.role("button", { name }))
const choice = (name: string) => HtmlLocator.role("menuitem", { name })

const project = (archived = false) =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
		board.projects.edit("p1", "lead", null, BEA, person(BEA, 3), "pl")
		if (archived) {
			board.projects.edit("p1", "archived", false, true, person(BEA, 4), "pa")
		}
	})

describe("a project's properties under its name", () => {
	it("are pills that change them, with the side column in step", async () => {
		const { board, layer } = project()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			for (const name of ["Status: Backlog", "Priority: No priority", "Lead: Bea"]) {
				yield* page.expect(pill(name)).toExist()
				yield* page.expect(row(name)).toExist()
			}
			yield* page.expect(pill("Start date: No start date")).toExist()
			yield* page.expect(pill("Target date: No target date")).toExist()
			yield* page.expect(Locator.text("Led by", { exact: false })).toBeAbsent()
			yield* page.click(pill("Priority: No priority"))
			yield* page.expect(choice("High")).toHaveCount(1)
			yield* page.click(choice("High"))
			yield* page.expect(pill("Priority: High")).toExist()
			yield* page.expect(row("Priority: High")).toExist()
			// and from its row, the one menu again
			yield* page.click(row("Status: Backlog"))
			yield* page.expect(choice("Planned")).toHaveCount(1)
			yield* page.click(choice("Planned"))
			yield* page.expect(pill("Status: Planned")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.projects.get("p1")?.priority, "high")
		assert.strictEqual(board.projects.get("p1")?.status, "planned")
	})

	it("only read on an archived project", async () => {
		const { layer } = project(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(Locator.inside(pills, Locator.text("Bea"))).toExist()
			yield* page.expect(Locator.inside(pills, HtmlLocator.role("button"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a project's members", () => {
	// KIR-666: the people in a project beside its lead: picked from the people, picked again to leave
	const ADA = "ada@example.com"
	it("are picked in the side column, and picked again to leave", async () => {
		const { board, layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(row("Members: No members"))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Ada" }))
			yield* page.expect(row("Members: Ada")).toExist()
			assert.strictEqual(board.projects.get("p1")?.members, ADA)
			yield* page.click(row("Members: Ada"))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Ada" }))
			yield* page.expect(row("Members: No members")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.isNull(board.projects.get("p1")?.members)
	})
})
