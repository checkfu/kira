import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay, TestMediaQueries } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { nothingChosen } from "../src/FilterBar.ts"
import { NARROW_QUERY } from "../src/Narrow.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN at 500 wide: the issue list spent three rows (about 150px) on its toolbar before the first
// issue, and an issue's header kept six round buttons beside a breadcrumb cut to a few words. At
// the frame's narrow width the list's toolbar is two rows. An issue's header is its star, Copy
// issue link and More, which holds the rest, at every width.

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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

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

/** A board with one issue, KIR-1, a saved view of the list, "Still to do", and the window as wide or as narrow as asked. */
const at = (narrow: boolean) => {
	const { board, layer } = world((made) => {
		made.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
		made.views.save(
			{
				id: "v1",
				name: "Still to do",
				home: "all",
				tab: "all",
				chosen: { ...nothingChosen, status: ["todo"] },
				layout: "list",
			},
			person(BEA, 3),
		)
	})
	return {
		board,
		layer: Layer.mergeAll(layer, sampleFilePicker(), TestMediaQueries.layer),
		narrow: TestMediaQueries.set(NARROW_QUERY, narrow),
	}
}

/** The bar's toolbars: the star and More beside the breadcrumb, and the link at the end of the bar. */
const header = Locator.make("an issue's header toolbars", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.attrs?.["role"] === "toolbar" &&
			["Issue", "Issue link"].includes(String(node.attrs["aria-label"])),
	),
)
const inHeader = (name: string) => Locator.inside(header, HtmlLocator.role("button", { name }))
const more = HtmlLocator.role("button", { name: "More" })
const MOVED = ["Copy issue ID", "Copy git branch name", "Archive issue"]

// SEEN wide: six unlabeled round buttons. One arrangement at every width: the star, Copy issue
// link and More, which names the rest.
describe("an issue's header, at any width", () => {
	for (const narrow of [false, true]) {
		it(`is its star, Copy issue link and More, and More holds the rest by name (${narrow ? "narrow" : "wide"})`, async () => {
			const { board, layer, narrow: sized } = at(narrow)
			await Effect.gen(function* () {
				yield* sized
				const router = yield* Router.Router
				yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
				const page = yield* HtmlPlay.make(TheIssue, {})
				yield* page.expect(Locator.text("Login breaks", { exact: false })).toExist()
				yield* page.expect(Locator.inside(header, HtmlLocator.role("button"))).toHaveCount(3)
				for (const name of ["Star", "Copy issue link", "More"]) {
					yield* page.expect(inHeader(name)).toExist()
				}
				yield* page.click(Locator.inside(header, more))
				for (const name of MOVED) {
					yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
				}
				// filing it followed it: More says so, and turns it off
				yield* page
					.expect(HtmlLocator.role("menuitemcheckbox", { name: "Follow" }))
					.toHaveAttribute("aria-checked", "true")
				// what More does is what the button did
				yield* page.click(HtmlLocator.role("menuitem", { name: "Archive issue" }))
				yield* TestHost.settle
				assert.isTrue(board.issues.get("issue_a")?.archived)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

const filter = HtmlLocator.role("button", { name: "Filter" })
const display = HtmlLocator.role("button", { name: "Display" })
const layoutSwitch = HtmlLocator.role("radiogroup", { name: "Layout" })
const views = HtmlLocator.role("button", { name: "Views" })

describe("the issue list's toolbar at the frame's narrow width", () => {
	it("draws Filter, Display and Views as their marks, and Display holds List and Board", async () => {
		const { layer, narrow } = at(true)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			// named, with no words drawn
			for (const button of [filter, display, views]) {
				yield* page.expect(button).toExist()
				assert.strictEqual(Locator.textOf(page.root.get(button)).trim(), "")
			}
			yield* page.click(display)
			yield* page.click(HtmlLocator.role("radio", { name: "Board" }))
			yield* TestHost.settle
			const router = yield* Router.Router
			assert.include(router.location().url, "board")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps Views' words where the frame is wide, and Filter and Display as marks", async () => {
		const { layer, narrow } = at(false)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			assert.strictEqual(Locator.textOf(page.root.get(filter)).trim(), "")
			assert.strictEqual(Locator.textOf(page.root.get(display)).trim(), "")
			assert.include(Locator.textOf(page.root.get(views)), "Views")
			yield* page.click(display)
			yield* page.expect(layoutSwitch).toExist()
			yield* page.click(views)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Still to do" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a saved view from Views", async () => {
		const { layer, narrow } = at(true)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			yield* page.click(views)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Still to do" }))
			yield* TestHost.settle
			const router = yield* Router.Router
			assert.include(router.location().url, "/view/v1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
