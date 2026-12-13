import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationsSidebar } from "../src/AutomationsSidebar.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Automations' sidebar on a real board in memory: the list, then each project's automations under
// its name, each saying whether it is on, off or failing.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

const TheSidebar = Html.component({
	name: "TheSidebar",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		AutomationsSidebar(h, { key: "sidebar", props: { current: null, list: true, runs: false } }),
})

describe("the automations sidebar", () => {
	it("lists each project's automations under its name, saying which are on or off", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.projects.create({ id: "p1", title: "Billing" }, person(BEA, 2), "p1")
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.create(
				{ id: "a2", title: "Triage billing", project: "p1" },
				person(BEA, 3),
				"a2",
			)
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSidebar, {})
			yield* page.expect(HtmlLocator.role("link", { name: "All automations" })).toExist()
			yield* page.expect(HtmlLocator.role("region", { name: "Billing" })).toExist()
			yield* page.expect(Locator.text("Triage billing")).toExist()
			yield* page.expect(HtmlLocator.role("img", { name: "on" })).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("img", { name: "off" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
