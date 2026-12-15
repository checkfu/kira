import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-261: after an issue is made inside a project there was no way back to that project's issues:
// its breadcrumb said only Issues. An issue's trail names where it lives: the project it is in,
// back to that project's issues, then the issue.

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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

describe("an issue's breadcrumb", () => {
	it("names its project and goes back to that project's issues", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.issues.file({ id: "i1", title: "Ship it", project: "p1" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "Launch" }))
				.toHaveAttribute("href", "/project/p1/issues")
			yield* page.expect(HtmlLocator.role("link", { name: "Issues" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("has no project crumb for an issue in none", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.issues.file({ id: "i1", title: "Ship it" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("link", { name: "Issues" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Launch" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
