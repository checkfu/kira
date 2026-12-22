import { person, TITLE_MOST } from "@kira/board/Values"
import { UiRpc } from "effect/ui"
import { FileIssue } from "../src/Kira.ts"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { dayFromIso } from "../src/Project.ts"
import { closeDraft, dueOn, newIssueOf, writing } from "../src/NewIssue.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list at 1440: the New issue form had no due date, estimate or parent
// issue: they could be set only after it was filed, from the issue's page. It takes them as it files,
// wherever it opens from.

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
		board.issues.file({ id: "issue_p", title: "Launch plan" }, person(BEA, 1), "k0")
	})

const search = HtmlLocator.role("searchbox")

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

describe.each(stages)("the New issue form, opened by $name", ({ list }) => {
	it("keeps a disconnected draft and asks for another explicit attempt", async () => {
		const { layer } = seeded()
		const offline = FileIssue.toLayer(
			Effect.succeed(() => Effect.fail(new UiRpc.UiRpcError({ kind: "TransportError" }))),
		)
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Offline draft")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(HtmlLocator.label("Issue title")).toHaveValue("Offline draft")
			yield* page
				.expect(
					Locator.text("Your draft is still here. When you're online, press Create issue again.", {
						exact: false,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(offline, layer)), Effect.runPromise)
	})

	it("files with a due date, an estimate and a parent, as picked", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Write the docs")
			yield* page.click(HtmlLocator.role("button", { name: /^Estimate/u }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^3/u }))
			yield* page.click(HtmlLocator.role("button", { name: /parent/iu }))
			yield* page.type(search, "Launch")
			yield* page.click(HtmlLocator.role("menuitem", { name: /Launch plan/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const filed = board.issues.byNumber(2)
		assert.strictEqual(filed?.title, "Write the docs")
		assert.strictEqual(filed?.estimate, 3)
		assert.strictEqual(filed?.parent, "issue_p")
	})
})

describe.each(stages)("the title, in the form opened by $name", ({ list }) => {
	// SEEN in a browser: a 500-letter title was refused by the server, and the page said only that
	// something went wrong. The field stops at what the server takes.
	it("stops at the most a title holds", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page
				.expect(HtmlLocator.label("Issue title"))
				.toHaveAttribute("maxlength", String(TITLE_MOST))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const DAY = dayFromIso("2026-12-24") ?? 0

describe("the draft's due day", () => {
	it("is filed as picked, kept with the draft, and let go when cleared", () => {
		const draft = { ...writing(), title: "Ship it" }
		const due = dueOn(draft, DAY)
		assert.strictEqual(due._tag === "Writing" ? newIssueOf(due).due : undefined, DAY)
		// a draft holding only a day was written: it is kept when the dialog closes
		assert.strictEqual(closeDraft(dueOn(writing(), DAY))._tag, "Kept")
		const cleared = dueOn(due, null)
		assert.isFalse(cleared._tag === "Writing" && "due" in newIssueOf(cleared))
	})
})
