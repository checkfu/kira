import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The New issue form starts from a template: a short list the workspace keeps, chosen from a menu in
// the form, its fields filled in. A written form is kept as a template from the same menu, and a
// template is taken off the list from it. Wherever the form opens from.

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
				Toaster(h, { children: [NewIssueKey(h, { key: "new", props: { project: null } })] }),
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
						Toaster(h, {
							children: [
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
							],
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

const BUG = {
	id: "template_bug",
	name: "Bug report",
	title: "Bug: ",
	description: "What happened?",
	priority: "high",
	estimate: 2,
} as const

const seeded = () =>
	world((board) => {
		board.issueTemplates.save(BUG, person(BEA, 1), "k0")
	})

const stages = [
	{ name: "C, from any page", list: false },
	{ name: "the issue list's New issue", list: true },
] as const

const opened = (list: boolean) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(list ? AllIssues : AnyPage, {})
		yield* list ? page.click(headerNew) : page.press("c")
		yield* TestHost.settle
		return page
	})

/** The last such item on the page: a submenu's is drawn after the menu's own. */
const lastItem = (name: string) =>
	Locator.make(`the last menu item ${name}`, (root) =>
		Locator.elements(root)
			.filter((node) => node.attrs?.["role"] === "menuitem" && Locator.textOf(node).trim() === name)
			.slice(-1),
	)

const templatesMenu = HtmlLocator.role("button", { name: "Templates" })

describe.each(stages)("the New issue form's templates, opened by $name", ({ list }) => {
	it("fills the form with a template's fields, which are filed as they stand", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.click(templatesMenu)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Bug report" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const filed = board.issues.byNumber(1)
		assert.strictEqual(filed?.title, "Bug:")
		assert.strictEqual(filed?.description, "What happened?")
		assert.strictEqual(filed?.priority, "high")
		assert.strictEqual(filed?.estimate, 2)
	})

	// SEEN 2026-12-19 (KIR-1266): focus stayed on Templates, so the title's next words went into the menu
	it("puts the caret in the title once a template is picked, and files on Cmd+Enter from the menu's button", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.click(templatesMenu)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Bug report" }))
			yield* page.expect(HtmlLocator.label("Issue title")).toBeFocused()
			yield* page.focus(templatesMenu)
			yield* page.press("Enter", { meta: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.byNumber(1)?.title, "Bug:")
	})

	it("keeps what was written as a template, named by its title", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Weekly review")
			yield* page.click(HtmlLocator.role("button", { name: /^Estimate/u }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^3/u }))
			yield* page.click(templatesMenu)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Save as template" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const kept = board.issueTemplates.of().find((template) => template.name === "Weekly review")
		assert.strictEqual(kept?.title, "Weekly review")
		assert.strictEqual(kept?.estimate, 3)
	})

	it("takes a template off the list", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.click(templatesMenu)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Remove template" }))
			yield* page.press("ArrowRight")
			yield* TestHost.settle
			yield* page.click(lastItem("Bug report"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.issueTemplates.of(), [])
	})

	it("says it was removed, and Undo on that brings it back", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.click(templatesMenu)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Remove template" }))
			yield* page.press("ArrowRight")
			yield* TestHost.settle
			yield* page.click(lastItem("Bug report"))
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.issueTemplates.of().map((template) => template.name),
			["Bug report"],
		)
	})
})
