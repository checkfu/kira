import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The list's keys are the page's keys: arriving on the issue list by the sidebar leaves focus on
// the sidebar's link, and j, k and x still reach the list. Once a j has brought the reader in,
// the list's own keys (Space, Enter) are where they are.

/** The issue list beside a sidebar link and a text field, as the shell draws it. */
const WithSidebar = Html.component({
	name: "WithSidebar",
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
								h.div.children(
									h.nav.children(h.a.attrs({ href: "/issues" }).children("Issues")),
									h.input.attrs({ type: "text", "aria-label": "Note" }),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Fix the login", status: "todo" },
			person(BEA, 2),
			"k1",
		)
		board.issues.file(
			{ id: "issue_b", title: "Mend the logout", status: "todo" },
			person(BEA, 3),
			"k2",
		)
	})

const link = HtmlLocator.role("link", { name: "Issues" })
/** a cell of the list, by the words it starts with: a row's title, or a group's heading */
const cellWith = (words: string) =>
	Locator.make(`the list's cell that starts "${words}"`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith(words),
		),
	)

describe("the list's keys, with focus outside the list", () => {
	it("j, j, k and Space from the sidebar's link mark the rows and peek", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WithSidebar, {})
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			yield* page.focus(link)
			// the first j brings the reader into the list at its first entry: the status heading
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.expect(cellWith("Todo")).toBeFocused()
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.expect(cellWith("Mend the logout")).toBeFocused()
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.expect(cellWith("Fix the login")).toBeFocused()
			yield* page.press("k")
			yield* TestHost.settle
			yield* page.expect(cellWith("Mend the logout")).toBeFocused()
			yield* page.press(" ")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog", { name: "Mend the logout" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("x from the sidebar's link selects the list's current row", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WithSidebar, {})
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			yield* page.press("j")
			yield* page.press("j")
			yield* TestHost.settle
			yield* page.expect(cellWith("Mend the logout")).toBeFocused()
			yield* page.focus(link)
			yield* page.press("x")
			yield* TestHost.settle
			// back in the list, on the row it was on, and that row is selected
			yield* page.expect(cellWith("Mend the logout")).toBeFocused()
			yield* page
				.expect(HtmlLocator.role("row", { name: /Mend the logout/, selected: true }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("j typed in a text field stays there: no row moves", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WithSidebar, {})
			yield* page.expect(Locator.text("Mend the logout")).toExist()
			const note = HtmlLocator.label("Note")
			yield* page.focus(note)
			yield* page.press("j")
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(note).toBeFocused()
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
