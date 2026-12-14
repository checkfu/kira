import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { CodeReviewsPage } from "../src/CodeReviewsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Reviews on a real board in memory: the open pull requests GitHub told of, by repository, each a
// link out to GitHub, with the issues it fixes as links into Kira.

const TheReviews = Html.component({
	name: "TheReviews",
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
							view: () => CodeReviewsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const pull = (number: number, state: "open" | "merged", body: string) => ({
	repo: "acme/web",
	number,
	title: `Change ${number}`,
	url: `https://github.com/acme/web/pull/${number}`,
	state,
	body,
	branch: "feature",
})

describe("Reviews", () => {
	it("lists the open pull requests by repository, each out to GitHub, with the issues it fixes", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "p1r")
			board.issues.file(
				{ id: "i1", title: "Login", project: "p1", status: "todo" },
				person(BEA, 3),
				"i1",
			)
			board.pullRequests.seen(pull(7, "open", "Fixes KIR-1"), 100)
			board.pullRequests.seen(pull(8, "open", "Fixes KIR-1"), 200)
			board.pullRequests.seen(pull(8, "merged", "Fixes KIR-1"), 300)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheReviews, {})
			const repo = HtmlLocator.role("region", { name: "acme/web" })
			yield* page.expect(repo).toExist()
			// the merged one waits on nobody
			yield* page.expect(HtmlLocator.role("link", { name: /Change 8/u })).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: /Change 7/u }))
				.toHaveAttribute("href", "https://github.com/acme/web/pull/7")
			yield* page
				.expect(HtmlLocator.role("link", { name: "KIR-1" }))
				.toHaveAttribute("href", "/issue/KIR-1/login")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when nothing waits on a review", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheReviews, {})
			yield* page.expect(Locator.text("Nothing waits on a review")).toExist()
			// a session starts at Code's home: the header's New session goes there
			yield* page
				.expect(HtmlLocator.role("link", { name: "New session" }))
				.toHaveAttribute("href", "/code")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
