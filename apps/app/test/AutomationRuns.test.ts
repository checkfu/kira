import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationRunsPage, listedAt } from "../src/AutomationRunsPage.ts"
import { runsChosenOf } from "../src/RunFilterBar.ts"
import { NowProvider } from "../src/Now.ts"
import { COULD_NOT_REACH } from "../src/RunSteps.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Every automation's runs on a real board in memory: going first, each saying where it is.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

const TheRuns = Html.component({
	name: "TheRuns",
	props: Schema.Struct({ at: Schema.Record(Schema.String, Schema.String) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		NowProvider(h, {
			key: "now",
			view: () =>
				AutomationRunsPage(h, { key: "runs", props: { chosen: runsChosenOf(h.props.at) } }),
		}),
})

describe("the runs page", () => {
	it("lists every automation's runs, saying where each is, each opening its own page", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.runNow("a1", person(BEA, 7), "k2")
			made.automations.ended(
				"a1.1",
				"failed",
				0,
				8,
				undefined,
				undefined,
				"The agent service would not start it: bad input",
			)
			made.automations.runNow("a1", person(BEA, 9), "k3")
			made.automations.ended(
				"a1.3",
				"failed",
				0,
				10,
				undefined,
				undefined,
				"The MCP server request failed: MCP HTTP status 502",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRuns, { at: {} })
			yield* page.expect(Locator.text("Queued")).toExist()
			// a failed run says it failed, and why after its title, not in the engine's words in its state
			yield* page.expect(Locator.text("Failed")).toExist()
			yield* page.expect(Locator.text("The agent service would not start it: bad input")).toExist()
			// the engine's own line is said in plain words; its page keeps the line behind Details
			yield* page.expect(Locator.text(COULD_NOT_REACH)).toExist()
			yield* page
				.expect(Locator.text("The MCP server request failed: MCP HTTP status 502"))
				.toHaveCount(0)
			yield* page
				.expect(HtmlLocator.role("link", { name: /#2 · Morning summary/u }))
				.toHaveAttribute("href", "/automation/a1/run/2")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1316): ended runs are listed by when they ended, but the column showed
	// when they started, so a run that waited hours for a yes sat out of order
	it("shows each run at the time it is listed by", () => {
		assert.strictEqual(listedAt({ state: "running", createdAt: 5, endedAt: null }), 5)
		assert.strictEqual(listedAt({ state: "ended", createdAt: 5, endedAt: 50 }), 50)
		assert.strictEqual(listedAt({ state: "ended", createdAt: 5, endedAt: null }), 5)
	})

	it("is narrowed by its address, says by what, and offers each field's choices", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.runNow("a1", person(BEA, 7), "k2")
			made.automations.ended("a1.1", "failed", 0, 8)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRuns, {
				at: { state: "failed,over_budget", automation: "a1" },
			})
			yield* page.expect(HtmlLocator.role("link", { name: /#1 · Morning summary/u })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /#2 · Morning summary/u })).toBeAbsent()
			yield* page
				.expect(
					HtmlLocator.role("button", { name: "Change the state filter: Failed, Over budget" }),
				)
				.toExist()
			yield* page
				.expect(
					HtmlLocator.role("button", { name: "Change the automation filter: Morning summary" }),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			for (const field of ["Automation", "State", "Cause", "Started", "Tests", "Waiting on"]) {
				yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: field })).toExist()
			}
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Cause" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Webhook" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when nothing is kept", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRuns, { at: { waiting: "me" } })
			yield* page.expect(Locator.text("No run waits on you")).toExist()
			yield* page
				.expect(Locator.text("A run that asks for your yes waits here until you answer it."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
