import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Yours } from "../src/bots/Yours.ts"
import { NowProvider } from "../src/Now.ts"
import { hostedBotHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a browser: Draft it with a bot made the automation and the page never opened it. The
// words a form sends by its own submit are not words left unsaved: the move it makes once they are
// answered goes on, and nothing asks about it.

const TheYours = Html.component({
	name: "TheYours",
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
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => h.main.children(Yours(h, { key: "page" })),
						}),
				}),
		}),
})

const dialog = HtmlLocator.role("dialog", { name: "Make a bot" })
const leave = HtmlLocator.role("dialog", { name: "Leave without saving?" })

describe("a form's own submit", () => {
	it("moves the page on with what it sent, and asks nothing", async () => {
		const { board, layer } = world(undefined, ["anthropic/model-1"])
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(
				Locator.inside(Locator.tag("header"), HtmlLocator.role("button", { name: "New bot" })),
			)
			yield* page.type(HtmlLocator.role("textbox", { name: /Name/u }), "Max")
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "More" })))
			// typed and not saved: a move away would ask
			yield* page.type(
				HtmlLocator.role("textbox", { name: "What it should do" }),
				"Keep the board tidy.",
			)
			yield* page.click(Locator.inside(dialog, HtmlLocator.role("button", { name: "Make bot" })))
			yield* TestHost.settle
			yield* page.expect(leave).toBeAbsent()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.hosted.of(BEA)
		assert.strictEqual(made?.instructions, "Keep the board tidy.")
		assert.strictEqual(at, hostedBotHref(made?.id ?? ""))
	})
})
