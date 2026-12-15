import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN: an issue filed from the keyboard, on a list sorted so it is not at the top, could be
// reached only from its "Filed KIR-n" notice, and the notice went after the usual few seconds.
// It stays as long as any notice with an action, and its Open goes to the issue.

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				Toaster(h, { children: [NewIssueKey(h, { key: "new", props: { project: null } })] }),
		}),
})

describe("the notice of a filed issue", () => {
	it("stays 15 seconds, longer than the usual 5", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Fix the login")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
			// the notice, still showing: one that is going has `data-ending-style` while it fades
			const showing = HtmlLocator.role("dialog", { name: "Filed KIR-1" }).pipe(
				Locator.and(Locator.not(Locator.attr("data-ending-style"))),
			)
			yield* page.expect(showing).toExist()
			yield* TestClock.adjust("14 seconds")
			yield* TestHost.settle
			yield* page.expect(showing).toExist()
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(showing).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("offers Open, which goes to the issue's page", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const router = yield* Router.Router
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Fix the login")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
			const notice = HtmlLocator.role("dialog", { name: "Filed KIR-1" })
			yield* page.click(Locator.inside(notice, HtmlLocator.role("button", { name: "Open" })))
			yield* TestHost.settle
			assert.strictEqual(router.location().url, "/issue/KIR-1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
