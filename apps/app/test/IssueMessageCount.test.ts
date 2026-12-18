import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: "1 message" read twice on an issue's page: dim beside Activity, and again at the foot of
// the properties, under "+ Add", where it read like one of them. Then (2026-12-18) the one beside
// Activity went too: the heading is one quiet word, and the comments show among the lines.

const TheIssue = Html.component({
	name: "TheIssue",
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
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

describe("an issue's messages on its page", () => {
	it("are not counted, not beside Activity and not among the properties", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.messages.post(
				{ id: "m1", homeType: "issue", home: "issue_a", body: "Seen on Safari too" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Seen on Safari too")).toExist()
			yield* page.expect(Locator.text("1 message")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
