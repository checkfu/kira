import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationsSidebar } from "../src/AutomationsSidebar.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Automations' sidebar: its views, as the issues' sidebar has them, and not the automations
// again, which the list beside it already shows.

const TheSidebar = Html.component({
	name: "TheSidebar",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AutomationsSidebar(h, {
			key: "sidebar",
			props: { list: false, on: true, archived: false, builtIn: false, runs: false },
		}),
})

describe("the automations sidebar", () => {
	it("holds the views, All automations, On, Built in, Archived and Runs, and no row for each automation", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSidebar, {})
			const views = Locator.inside(HtmlLocator.role("navigation"), HtmlLocator.role("link"))
			yield* page.expect(views).toHaveCount(5)
			yield* page
				.expect(HtmlLocator.role("link", { name: "All automations" }))
				.toHaveAttribute("href", "/automations")
			yield* page
				.expect(HtmlLocator.role("link", { name: "On" }))
				.toHaveAttribute("aria-current", "page")
			yield* page
				.expect(HtmlLocator.role("link", { name: "On" }))
				.toHaveAttribute("href", "/automations?state=on")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Built in" }))
				.toHaveAttribute("href", "/automations?state=built_in")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Archived" }))
				.toHaveAttribute("href", "/automations?state=archived")
			yield* page.expect(HtmlLocator.role("link", { name: "Runs" })).toExist()
			yield* page.expect(Locator.text("Morning summary")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
