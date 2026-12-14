import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The New issue dialog's label menu is the one an issue's page has: a name no label has is offered
// as a new label, and Enter makes it and picks it for the draft. Enter in an open menu is the
// menu's: it never files the issue.

/** C, from any page: the dialog over it. */
const AnyPage = Html.component({
	name: "AnyPage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () => NewIssueKey(h, { key: "new", props: { project: null } }),
				}),
		}),
})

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

const seeded = () =>
	world((board) => {
		board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
	})

const search = HtmlLocator.role("searchbox")
const newLabelRow = HtmlLocator.role("menuitem", { name: /^New label\s*Perf$/u })

/** Each way the dialog opens: C from any page, and the issue list's New issue. */
const stages = [
	{ name: "C, from any page", list: false },
	{ name: "the issue list's New issue", list: true },
] as const

/** The stage drawn, and the dialog opened over it. */
const opened = (list: boolean) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(list ? AllIssues : AnyPage, {})
		yield* list ? page.click(headerNew) : page.press("c")
		yield* TestHost.settle
		return page
	})

describe.each(stages)("the New issue dialog's labels, opened by $name", ({ list }) => {
	it("offer a name no label has as a new label", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.click(HtmlLocator.role("button", { name: "Labels: Add label" }))
			yield* page.type(search, "Perf")
			yield* page.expect(newLabelRow).toExist()
			yield* page.expect(Locator.text("No matches")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("make the new label on Enter and pick it, and do not file the issue", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Crash on save")
			yield* page.click(HtmlLocator.role("button", { name: "Labels: Add label" }))
			yield* page.type(search, "Perf")
			// Enter in the search presses the new-label row: the kit's EnterAddsChoice clicks it (a
			// mount, which the test host does not run, so the test clicks it as the mount does)
			yield* page.keydown(search, "Enter")
			yield* page.click(newLabelRow)
			// and the browser may send the form around the search, as it does for Enter in a field
			yield* page.submit(search)
			yield* TestHost.settle
			assert.isUndefined(board.issues.byNumber(1))
			assert.strictEqual(board.labels.named("Perf")?.name, "Perf")
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Perf" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.expect(search).toHaveValue("")
			// Cmd+Enter in the open menu's search is the menu's: it does not file either
			yield* page.keydown(search, "Enter", { meta: true })
			yield* page.expectIgnored()
			assert.isUndefined(board.issues.byNumber(1))
			// with the menu closed, the draft files with the label made for it
			yield* page.keydown(search, "Escape")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Perf" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.issues.byNumber(1)?.labels, [board.labels.named("Perf")?.id ?? ""])
		assert.isUndefined(board.issues.byNumber(2))
	})
})
