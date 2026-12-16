import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { closeStep, stepCard, stepSettings } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: Edit as a new draft, change a step, reload: the draft was gone. A draft that holds changes
// is kept in the tab while it rests, comes back after a reload, and is let go once it is saved,
// discarded, or left on purpose.

/** This tab's session storage, as a browser keeps it: what a reload leaves in place. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

beforeEach(() => {
	kept.clear()
	vi.stubGlobal("sessionStorage", sessionStorageHere)
})
afterEach(() => {
	vi.unstubAllGlobals()
})

const BOT = `agent_${"c".repeat(32)}`

const morning: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: { summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null } },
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

/** One automation with its first version saved, as Bea made it. */
const withOneVersion = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
	})

/** Longer than words rest before they are kept (KeptDraft). */
const rested = Effect.andThen(TestClock.adjust("400 millis"), TestHost.settle)

const KEPT_AT = `composer-draft:${BEA}:unsaved:automation-draft:a1`
const stepName = HtmlLocator.label("Step 1's name")
const saveDraft = HtmlLocator.role("button", { name: "Save draft" })

/** The page as a reload opens it: nothing held but what the tab kept. */
const reopened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(ThePage, {})
	return page
})

describe("an automation's open draft", () => {
	it("comes back after a reload with what was changed in it", async () => {
		const { layer } = withOneVersion()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(stepCard("Summarize"))
			yield* page.type(stepName, " tidy")
			yield* rested
			assert.isTrue(kept.has(KEPT_AT), "changed and rested: kept for a reload")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		// the reload: a page with nothing in it but the tab's storage
		await Effect.gen(function* () {
			const page = yield* reopened
			yield* page.expect(Locator.text("Draft from version 1")).toExist()
			yield* page.click(stepCard("Tidy"))
			yield* page.expect(stepName).toHaveValue("Tidy")
			yield* page.expect(saveDraft).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("is let go once it is saved: a reload after it opens on the saved version", async () => {
		const { layer, board } = withOneVersion()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(stepCard("Summarize"))
			yield* page.type(stepName, " tidy")
			yield* rested
			assert.isTrue(kept.has(KEPT_AT))
			yield* page.click(Locator.inside(stepSettings(1, "Tidy"), closeStep))
			yield* page.click(saveDraft)
			yield* page.expect(saveDraft).toBeAbsent()
			assert.isFalse(kept.has(KEPT_AT), "saved: let go")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		assert.isDefined(board.automations.version("a1", 2))
		await Effect.gen(function* () {
			const page = yield* reopened
			yield* page.expect(saveDraft).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("is let go by Discard: a reload after it opens with no draft", async () => {
		const { layer } = withOneVersion()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(stepCard("Summarize"))
			yield* page.type(stepName, " tidy")
			yield* rested
			assert.isTrue(kept.has(KEPT_AT))
			yield* page.click(Locator.inside(stepSettings(1, "Tidy"), closeStep))
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			assert.isFalse(kept.has(KEPT_AT), "discarded: let go")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* reopened
			yield* page.expect(saveDraft).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("is not kept while nothing in it was changed", async () => {
		const { layer } = withOneVersion()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
	// a draft kept by a build that wrote it as text no longer decodes: it is read as none, and
	// dropped, so the page opens as it is
	it("drops what a build that wrote as text kept", async () => {
		const { layer } = withOneVersion()
		kept.set(
			KEPT_AT,
			JSON.stringify({
				from: 1,
				draft: { _tag: "Writing", text: '{"kind":"webhook","bot":"x"}' },
			}),
		)
		await Effect.gen(function* () {
			const page = yield* reopened
			yield* page.expect(saveDraft).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "More" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
