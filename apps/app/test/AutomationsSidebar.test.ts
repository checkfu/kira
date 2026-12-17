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

const BOT = `agent_${"c".repeat(32)}`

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
			props: {
				list: false,
				on: true,
				bots: false,
				archived: false,
				builtIn: false,
				runs: "failed",
			},
		}),
})

describe("the automations sidebar", () => {
	it("holds the views, All automations, On, From bots, Built in, Archived, Runs and the runs' two, and no row for each automation", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSidebar, {})
			const views = Locator.inside(HtmlLocator.role("navigation"), HtmlLocator.role("link"))
			yield* page.expect(views).toHaveCount(8)
			yield* page
				.expect(HtmlLocator.role("link", { name: "From bots" }))
				.toHaveAttribute("href", "/automations?state=bots")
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
			yield* page
				.expect(HtmlLocator.role("link", { name: "Runs" }))
				.toHaveAttribute("href", "/automations/runs")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Failed" }))
				.toHaveAttribute("aria-current", "page")
			// nothing waits: the view is there, with no count
			yield* page
				.expect(HtmlLocator.role("link", { name: "Waiting on you" }))
				.toHaveAttribute("href", "/automations/runs?waiting=me")
			yield* page.expect(Locator.text("Morning summary")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("counts the runs that wait for the reader's own yes", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "post",
					steps: { post: { kind: "web", method: "POST", url: "https://example.com", next: null } },
					bot: BOT,
					budget: 200,
				},
				person(BEA, 4),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.started("a1.1", "run_1", 7)
			made.automations.yesFor("a1.1", { node: "post__ask", visit: 1, message: "POST /x" }, 8)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSidebar, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Waiting on you/u }))
				.toHaveText("Waiting on you1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
