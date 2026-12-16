import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of an issue: the menu of ways to link an issue (Blocked by, Blocks, Related) drew a
// digit at the end of each, and typing one searched for it, with "No matches". A digit picks, as in
// every picker. Among the issues searched for after it, a digit is still a search.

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

describe("a digit typed into the menu of ways to link", () => {
	it("picks the way it is drawn beside: 3 is Related, and the projects it may point at are listed", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 1), "k1")
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "pk")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a link to another issue" }))
			yield* page.type(HtmlLocator.label("Blocked by, blocks or related…"), "3")
			yield* page.expect(HtmlLocator.label("Find an issue or project…")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
