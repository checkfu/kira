import type { Definition } from "@kira/board/Automations"
import { closeStep, stepCard, stepSettings } from "./stepPanel.ts"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { DISCARDED } from "../src/UnsavedText.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by the tester: the editor's "Discarded. Undo" stayed under the title through a rename and
// Turn on. It goes once the person does anything else on the page, so Undo never brings a draft
// back into a page that has moved on.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null },
	},
	bot: BOT,
	budget: 200,
}

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

/** One with version 1 saved and off. */
const saved = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
	})

const undo = HtmlLocator.role("button", { name: "Undo" })

/** A next draft opened, changed, and let go with Discard: Undo is offered. */
const discarded = <Model, Msg, Events, Props>(page: HtmlPlay.HtmlPlay<Model, Msg, Events, Props>) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: "More" }))
		yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
		yield* page.click(stepCard("Summarize"))
		yield* page.type(HtmlLocator.label("Step 1's name"), "Read up")
		yield* page.click(Locator.inside(stepSettings(1, "Read up"), closeStep))
		yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
		yield* page.expect(Locator.text(DISCARDED)).toExist()
		yield* page.expect(undo).toExist()
	})

describe("Discarded. Undo, after the editor's Discard", () => {
	it("goes once the automation is renamed", async () => {
		const { board, layer } = saved()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* discarded(page)
			yield* page.change(HtmlLocator.label("Title"), "Weekday summary")
			yield* TestHost.settle
			assert.strictEqual(board.automations.get("a1")?.title, "Weekday summary")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
			yield* page.expect(undo).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes once it is turned on", async () => {
		const { board, layer } = saved()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* discarded(page)
			yield* page.click(HtmlLocator.role("button", { name: "Turn on version 1" }))
			yield* TestHost.settle
			assert.isTrue(board.automations.get("a1")?.on)
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
			yield* page.expect(undo).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("stays until then, and Undo brings the draft back", async () => {
		const { layer } = saved()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* discarded(page)
			yield* TestHost.settle
			yield* page.expect(undo).toExist()
			yield* page.click(undo)
			yield* page.click(stepCard("Read up"))
			yield* page.expect(HtmlLocator.label("Step 1's name")).toHaveValue("Read up")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
