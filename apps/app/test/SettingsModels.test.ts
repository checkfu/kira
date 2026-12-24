import { CodeHostFailed } from "@kira/wire/CodeApi"
import { Deferred, Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { ModelKeysListed } from "@kira/wire/ModelKeysApi"
import { ModelKeysOf, RemoveModelKey, SetModelKey } from "../src/ModelKeys.ts"
import { Models } from "../src/settings/Models.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { beaIsMember, StageMessage, world } from "./world.ts"
import type { Board } from "@kira/board/Board"

// The AI models section of Settings, driven as a member drives it: every state of a provider's
// row, and a key typed once and not kept by the page after it is sent.

const KEY = "sk-4d7a1c-never-shown"
const NEXT = "sk-9e22-the-one-after"

/** Every way a provider can stand, one of each. */
const listed: ModelKeysListed = {
	service: { connected: true, canKeepKeys: true },
	providers: [
		{
			id: "openai",
			label: "OpenAI",
			state: "key",
			models: 182,
			key: { id: "pcrd_1", label: "kira · OpenAI", by: "Vivian", at: "2026-12-16T09:00:00.000Z" },
			others: [],
		},
		{ id: "anthropic", label: "Anthropic", state: "none", models: 0, others: [] },
		{
			id: "openrouter",
			label: "OpenRouter",
			state: "service_key",
			models: 4,
			others: [{ id: "pcrd_dash", label: "Set on the dashboard", by: null, at: null }],
		},
	],
}

const Stage = Html.component({
	name: "ModelsStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => Models(h, { key: "models" }),
		}),
})

const serving = (
	state: ModelKeysListed,
	sent: Array<string>,
	failRemove = false,
	seed: (board: Board) => void = () => undefined,
) =>
	Layer.mergeAll(
		world(seed).layer,
		ModelKeysOf.toLayer(Effect.succeed(() => Effect.succeed(state))),
		SetModelKey.toLayer(
			Effect.succeed(
				({
					provider,
					value,
				}: {
					readonly provider: string
					readonly value: Redacted.Redacted<string>
				}) =>
					Effect.sync(() => {
						sent.push(`set ${provider} ${Redacted.value(value)}`)
					}),
			),
		),
		RemoveModelKey.toLayer(
			Effect.succeed(({ provider, id }: { readonly provider: string; readonly id: string }) =>
				failRemove
					? Effect.fail("The agent service couldn't be reached, so nothing was saved: try again.")
					: Effect.sync(() => {
							sent.push(`removed ${provider} ${id}`)
						}),
			),
		),
	)

/** A provider's own button, and the key field of the sheet it opens. */
const addAnthropic = HtmlLocator.role("button", { name: "Add key for Anthropic" })
const replaceOpenai = HtmlLocator.role("button", { name: "Replace OpenAI key" })
// a password field has no textbox role; its placeholder is the one thing that names it alone
const sheetKey = () => HtmlLocator.placeholder("sk-…")

describe("settings: AI models", () => {
	it("waits for the model service before showing setup guidance", async () => {
		const ready = Deferred.makeUnsafe<ModelKeysListed>()
		const delayed = ModelKeysOf.toLayer(Effect.succeed(() => Deferred.await(ready)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("This workspace has no agent service.", { exact: false }))
				.toBeAbsent()
			yield* page.expect(Locator.text("Loading AI models…")).toExist()
			yield* Deferred.succeed(ready, listed)
			yield* page.expect(addAnthropic).toExist()
			yield* page.expect(Locator.text("Loading AI models…")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(serving(listed, []), delayed)),
			Effect.runPromise,
		)
	})
	it("tells a member who can change a key, with no control that would refuse them", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Connected · 182 models", { exact: false })).toExist()
			yield* page.expect(Locator.text("Only an admin can do that. Ask Ada.")).toExist()
			yield* page.expect(HtmlLocator.role("button")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(listed, [], false, beaIsMember)),
			Effect.runPromise,
		)
	})
	it("retries the model service itself after a failed read", async () => {
		let reads = 0
		const flaky = ModelKeysOf.toLayer(
			Effect.succeed(() =>
				reads++ === 0
					? Effect.fail(new CodeHostFailed({ error: "service unavailable" }))
					: Effect.succeed(listed),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("This workspace has no agent service.", { exact: false }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
			yield* page.expect(addAnthropic).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(serving(listed, []), flaky)),
			Effect.runPromise,
		)
	})

	it("says how each provider stands, and names the ones saved elsewhere", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Connected · 182 models", { exact: false })).toExist()
			yield* page.expect(Locator.text("No key", { exact: true })).toExist()
			yield* page
				.expect(Locator.text("Using the agent service's own key", { exact: true }))
				.toExist()
			yield* page.expect(Locator.text("Added in the agent service", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(listed, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [])
	})

	it("takes a key once, and keeps none of it after the sheet is done", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(addAnthropic)
			yield* page.type(sheetKey(), KEY)
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			// the sheet closed and the input holds nothing: opened again, it starts from nothing
			yield* page.click(addAnthropic)
			yield* page.expect(sheetKey()).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(serving(listed, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [`set anthropic ${KEY}`])
	})

	// SEEN in a browser: the sheet opened with focus on its close button, so a pasted key went nowhere,
	// and Enter in its one field did nothing
	it("opens at the key's field, in a form that saves it", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(addAnthropic)
			yield* page.expect(sheetKey()).toHaveAttribute("autofocus", "")
			yield* page.type(sheetKey(), KEY)
			yield* page.submit(sheetKey())
		}).pipe(Effect.scoped, Effect.provide(serving(listed, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [`set anthropic ${KEY}`])
	})

	it("replaces a key it has, and asks before one saved elsewhere goes", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(replaceOpenai)
			yield* page.type(sheetKey(), NEXT)
			yield* page.click(HtmlLocator.role("button", { name: "Replace" }))
			// the dashboard's key goes only once its warning is confirmed
			yield* page.click(HtmlLocator.role("button", { name: "Remove OpenRouter key" }))
			yield* page
				.expect(
					Locator.text(
						"Sessions, bots and automations using OpenRouter models will stop working unless the agent service has its own OpenRouter key.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(listed, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [`set openai ${NEXT}`])
	})

	it("says what to do where no agent service is set up, and takes no change", async () => {
		const sent: Array<string> = []
		const alone: ModelKeysListed = {
			service: { connected: false, canKeepKeys: false },
			providers: [
				{ id: "openai", label: "OpenAI", state: "none", models: 0, others: [] },
				{ id: "anthropic", label: "Anthropic", state: "none", models: 0, others: [] },
				{ id: "google-gemini", label: "Google Gemini", state: "none", models: 0, others: [] },
				{ id: "zai", label: "Z.ai", state: "none", models: 0, others: [] },
				{ id: "openrouter", label: "OpenRouter", state: "none", models: 0, others: [] },
			],
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("This workspace has no agent service.", { exact: false }))
				.toExist()
			yield* page.expect(addAnthropic).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(serving(alone, sent)), Effect.runPromise)
		assert.deepStrictEqual(sent, [])
	})

	it("says what a failed take-away met, under the rows", async () => {
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// the confirmation's own Remove: the row's is named "Remove OpenRouter key"
			yield* page.click(HtmlLocator.role("button", { name: "Remove OpenRouter key" }))
			yield* page.click(HtmlLocator.role("button", { name: /^Remove$/u }))
			yield* page
				.expect(
					Locator.text("The agent service couldn't be reached, so nothing was saved: try again."),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(listed, sent, true)), Effect.runPromise)
		assert.deepStrictEqual(sent, [])
	})
})
