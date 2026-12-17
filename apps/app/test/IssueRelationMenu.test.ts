import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { commandsMatching } from "../src/PaletteCommands.ts"
import { repeatsWay } from "../src/LinksPanel.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { RelationAsks } from "../src/RelationAsked.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of an issue at 1440: a relation (blocked by, blocks, related) was reached only by
// an icon with no words, among the issue's properties. The page's ⋯ menu names it, "Add relation…",
// and it opens the menu of ways, as that icon does.

const TheIssue = Html.component({
	name: "TheIssue",
	props: Schema.Struct({ page: Schema.Literals(["issue", "list"]) }),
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
						Toaster(h, {
							children: [
								h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
								h.props.page === "issue"
									? IssuePage(h, { key: "page", props: { number: 1 } })
									: IssuesPage(h, {
											key: "page",
											props: { project: null, list: "all", layout: "list" },
										}),
							],
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Fix the login!" }, person(BEA, 2), "k1")
	})

describe("the issue page's ⋯ menu", () => {
	it("names a relation, and Add relation… opens the menu of ways to link", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, { page: "issue" })
			yield* page.expect(Locator.text("Fix the login!")).toExist()
			yield* page.expect(HtmlLocator.label("Blocked by, blocks or related…")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add relation…" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Blocked by, blocks or related…")).toExist()
			yield* page.expect(Locator.text("Blocks…")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("Search's Add relation…", () => {
	it("is offered on an issue's page, not on another record's", () => {
		const labels = (on: "issue" | "project") =>
			commandsMatching("relation", { on, record: "x" }).map((command) => command.label)
		assert.deepStrictEqual(labels("issue"), ["Add relation…"])
		assert.deepStrictEqual(labels("project"), [])
		assert.deepStrictEqual(
			commandsMatching("relation").map((command) => command.label),
			[],
		)
	})

	it("asks the issue's page to open the menu of ways to link", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, { page: "issue" })
			yield* page.expect(Locator.text("Fix the login!")).toExist()
			yield* page.expect(HtmlLocator.label("Blocked by, blocks or related…")).toBeAbsent()
			const asks = yield* Effect.service(RelationAsks)
			asks.ask()
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Blocked by, blocks or related…")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a way picked twice", () => {
	// SEEN on live in a real browser: a mouse picks a menu item on release and the click that follows
	// picks it again. The first opens the search of issues for that way; the second arrived as a choice
	// of an issue called "blocks", which links nothing and closed the picker.
	it("is the same press arriving again, not a choice, once its search is open", () => {
		assert.isTrue(repeatsWay("blocks", "blocks"))
		assert.isTrue(repeatsWay("blocked_by", "blocked_by"))
		assert.isTrue(repeatsWay("relates", "blocks"))
		assert.isFalse(repeatsWay("blocks", "issue:issue_b"))
		assert.isFalse(repeatsWay("link", "blocks"))
		assert.isFalse(repeatsWay("labels", "blocks"))
	})
})
