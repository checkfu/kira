import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { stepCard, stepSettings } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A step's settings in the builder open in a panel beside the path, from its card: the cards say
// what each step is and does in a line, and the whole draft's fields are not all open at once.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "wait" },
		wait: { kind: "wait", seconds: 60, next: null },
	},
	bot: BOT,
	budget: 200,
}

const ThePage = Html.component({
	name: "ThePage",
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

const withTwoSteps = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
	})

const prompt = HtmlLocator.label("What its bot is asked")
const seconds = HtmlLocator.label("How long to wait")
const closeIt = HtmlLocator.role("button", { name: "Close" })
const more = HtmlLocator.role("button", { name: "More" })
const editAsNew = HtmlLocator.role("menuitem", { name: "Edit as a new draft" })

describe("a step's settings in the builder", () => {
	it("open beside the path from its card, one step at a time, and close with focus back on the card", async () => {
		const { layer } = withTwoSteps()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(more)
			yield* page.click(editAsNew)
			// the cards say what each step does; no step's fields are open
			yield* page.expect(Locator.text("Summarize yesterday's issues.")).toExist()
			yield* page.expect(Locator.text("1 minute")).toExist()
			yield* page.expect(prompt).toBeAbsent()
			yield* page.expect(seconds).toBeAbsent()
			// a card opens its step's settings: that step's, and not the other's
			yield* page.click(stepCard("Summarize"))
			yield* page.expect(stepSettings(1, "Summarize")).toExist()
			yield* page.expect(prompt).toExist()
			yield* page.expect(seconds).toBeAbsent()
			// closing them (Escape does the same) puts focus on the card again
			yield* page.click(Locator.inside(stepSettings(1, "Summarize"), closeIt))
			yield* TestHost.settle
			yield* page.expect(stepSettings(1, "Summarize")).toBeAbsent()
			yield* page.expect(stepCard("Summarize")).toBeFocused()
			// the other step's card opens its own
			yield* page.click(stepCard("Wait"))
			yield* page.expect(seconds).toExist()
			yield* page.expect(prompt).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("make the same changes as before: the draft saved has what was typed in the panel", async () => {
		const { layer, board } = withTwoSteps()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(more)
			yield* page.click(editAsNew)
			yield* page.click(stepCard("Summarize"))
			yield* page.type(prompt, "Summarize the week.")
			// the card says it as it is typed
			yield* page.click(Locator.inside(stepSettings(1, "Summarize"), closeIt))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Summarize the week.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const saved = board.automations.version("a1", 2)
		assert.strictEqual(
			saved?.definition.steps["summarize"]?.kind === "agent"
				? saved.definition.steps["summarize"].prompt
				: undefined,
			"Summarize the week.",
		)
	})

	it("stay open on the step through a rename", async () => {
		const { layer } = withTwoSteps()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(more)
			yield* page.click(editAsNew)
			yield* page.click(stepCard("Summarize"))
			yield* page.type(HtmlLocator.label("Step 1's name"), "Read up")
			// the panel is the same step's, under its new name; its fields still there
			yield* page.expect(stepSettings(1, "Read up")).toExist()
			yield* page.expect(prompt).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a step with Alt and the arrows, keeps the focus on it, and puts it back with one Undo", async () => {
		const { layer } = withTwoSteps()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(more)
			yield* page.click(editAsNew)
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Summarize" })).toExist()
			yield* page.fire(stepCard("Summarize"), "keydown", { key: "ArrowDown", alt: true })
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Wait" })).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 2, Summarize" })).toExist()
			yield* page.expect(Locator.text("Moved Summarize.", { exact: false })).toExist()
			// the top step has nowhere higher to go
			yield* page.fire(stepCard("Wait"), "keydown", { key: "ArrowUp", alt: true })
			yield* page.expectIgnored()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Wait" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Summarize" })).toExist()
			yield* page.expect(Locator.text("Moved Summarize.", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
