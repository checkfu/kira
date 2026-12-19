import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { describe, it } from "vitest"
import { DocsOn } from "../src/DocsOn.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-1065: a whiteboard or a design kept on an issue is listed on it, as a doc is

const OnIssue = Html.component({
	name: "OnIssue",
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
							view: () =>
								DocsOn(h, {
									key: "docs-on",
									props: { homeType: "issue", home: "issue_1", readOnly: false },
								}),
						}),
				}),
		}),
})

describe("what is kept on an issue", () => {
	it("lists its docs, whiteboards and designs, each opening its own page", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "issue_1", title: "Launch" }, person(BEA, 2), "i1")
			const home = "issue:issue_1"
			made.docs.create({ id: "d1", title: "Plan", text: "", home }, person(BEA, 3), "d1")
			made.docs.create(
				{ id: "w1", title: "Sketch", kind: "whiteboard", home },
				person(BEA, 4),
				"w1",
			)
			made.docs.create({ id: "g1", title: "Mockup", kind: "design", home }, person(BEA, 5), "g1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnIssue, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Plan" }))
				.toHaveAttribute("href", "/doc/d1")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Sketch" }))
				.toHaveAttribute("href", "/whiteboard/w1")
			yield* page
				.expect(HtmlLocator.role("link", { name: "Mockup" }))
				.toHaveAttribute("href", "/design/g1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
