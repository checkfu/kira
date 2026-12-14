import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN: a title typed into New issue, then Escape: the dialog closed with no question and the next
// open was empty. What was written is kept for the next open, until it is filed or discarded.
//
// Escape is the kit dialog's own (a mount this test host does not run) and asks the same close as a
// press on the dialog's trigger, which the host can press: the list's New issue closes it here. C,
// from any page, closes and opens through the same draft rules (NewIssue.ts).

/** The issue list, whose header's New issue opens its own dialog. */
const AllIssues = Html.component({
	name: "AllIssues",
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
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

/** The header's New issue: the one that opens the dialog. */
const headerNew = Locator.make("the header's New issue", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag === "button" &&
			Locator.textOf(node).trim() === "New issue" &&
			node.attrs?.["aria-haspopup"] !== undefined,
	),
)

const title = HtmlLocator.label("Issue title")
const description = HtmlLocator.label("Description")
const discard = HtmlLocator.role("button", { name: "Discard" })

describe("the New issue dialog", () => {
	it("keeps what was written when it is closed, for the next open, until discarded", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			// the list's New issue opens the dialog, and asks it to close while it is open, as Escape does
			const opened = page.click(headerNew)
			const closed = page.click(headerNew)
			yield* opened
			// a fresh draft has nothing to discard
			yield* page.expect(discard).toBeAbsent()
			yield* page.type(title, "Fix the login")
			yield* page.type(description, "It fails on a slow line")
			yield* closed
			yield* TestHost.settle
			yield* opened
			yield* page.expect(title).toHaveValue("Fix the login")
			yield* page.expect(description).toHaveValue("It fails on a slow line")
			// Discard empties it, and the next open is empty
			yield* page.click(discard)
			yield* TestHost.settle
			yield* opened
			yield* page.expect(title).toHaveValue("")
			yield* page.expect(discard).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(board.issues.byNumber(1))
	})

	it("is empty again once what was kept is filed", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			// the list's New issue opens the dialog, and asks it to close while it is open, as Escape does
			const opened = page.click(headerNew)
			const closed = page.click(headerNew)
			yield* opened
			yield* page.type(title, "Fix the login")
			yield* closed
			yield* TestHost.settle
			yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
			yield* opened
			yield* page.expect(title).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.byNumber(1)?.title, "Fix the login")
	})
})
