import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { AutomationsPage } from "../src/AutomationsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1343): with Pause automations on in Settings, the list and an automation's
// page still read "On · version 1": nothing starts, and nothing on either page said why.

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
	bot: BOT,
	budget: 200,
}

const TheList = Html.component({
	name: "PausedList",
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
					view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "Every" } } }),
				}),
		}),
})

const ThePage = Html.component({
	name: "PausedPage",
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

const standing = (paused: boolean) =>
	world(
		(made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			if (paused) {
				made.automations.pause(true, person(BEA, 6), "pause")
			}
		},
		["anthropic/model-1"],
	).layer

describe("automations while the workspace has them paused", () => {
	it("says so on the list, where each one's state is shown", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("On · version 1 · paused for the workspace")).toExist()
		}).pipe(Effect.scoped, Effect.provide(standing(true)), Effect.runPromise)
	})

	it("says so on an automation's page", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page
				.expect(
					HtmlLocator.role("button", {
						name: "State: On · version 1 · paused for the workspace",
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(standing(true)), Effect.runPromise)
	})

	it("reads as before while they run", async () => {
		await Effect.gen(function* () {
			const list = yield* HtmlPlay.make(TheList, {})
			yield* list.expect(Locator.text("On · version 1")).toExist()
			yield* list.expect(Locator.text("On · version 1 · paused for the workspace")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(standing(false)), Effect.runPromise)
	})
})
