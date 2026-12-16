import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { AutomationOf, Bots } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by the tester: on a hard load of New automation, it said none of the person's bots could run
// one while their bots were still being read; and after Draft it or Save draft, the new
// automation's page was blank while it was read. Each says it is loading until the answer comes.

const TheNew = Html.component({
	name: "TheNew",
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
					view: () => AutomationNewPage(h, { key: "page", props: {} }),
				}),
		}),
})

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

const NONE_CAN_RUN = Locator.text("None of your bots can run an automation now")
const LOADING_BOTS = Locator.text("Loading your bots…")

/** The automation page's Settings tab, where the each-run fields and their bots live. */
const TheSettings = Html.component({
	name: "TheSettings",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1", tab: "settings" } }),
				}),
		}),
})

describe("each run's fields, before the person's bots are read", () => {
	it("says their bots are loading, not that none can run one", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 2), "k-a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "s",
					steps: { s: { kind: "wait", seconds: 5, next: null } },
					bot: "",
					budget: 0,
				},
				person(BEA, 3),
				"d1",
			)
		})
		const botsHeld = Bots.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSettings, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change in a new draft" }))
			yield* page.expect(LOADING_BOTS).toExist()
			yield* page.expect(NONE_CAN_RUN).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, botsHeld)), Effect.runPromise)
	})

	it("says none can run one once the answer is that none can", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 2), "k-a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "s",
					steps: { s: { kind: "wait", seconds: 5, next: null } },
					bot: "",
					budget: 0,
				},
				person(BEA, 3),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSettings, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change in a new draft" }))
			yield* page.expect(NONE_CAN_RUN).toExist()
			yield* page.expect(LOADING_BOTS).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("an automation's page, while it is read", () => {
	it("draws its header and says it is loading", async () => {
		const { layer } = world((board) => {
			board.automations.create({ id: "a1", title: "Triage" }, person(BEA, 2), "k-a1")
		})
		const held = AutomationOf.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(HtmlLocator.role("navigation", { name: "Breadcrumb" }))
				.toHaveText("Automations")
			yield* page.expect(Locator.text("Loading this automation")).toExist()
			yield* page.expect(Locator.text("No automation like that")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, held)), Effect.runPromise)
	})
})
