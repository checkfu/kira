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
// the frame's narrow width the list's toolbar is two rows, and the issue's header is its star and
// More, which holds the rest. The wide page is as it was.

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

const header = HtmlLocator.role("toolbar", { name: "Issue" })
const inHeader = (name: string) => Locator.inside(header, HtmlLocator.role("button", { name }))
const more = HtmlLocator.role("button", { name: "More" })
const MOVED = ["Copy issue link", "Copy issue ID", "Copy git branch name", "Archive issue"]

describe("an issue's header at the frame's narrow width", () => {
	it("is its star and More, and More holds the rest", async () => {
		const { board, layer, narrow } = at(true)
		await Effect.gen(function* () {
			yield* narrow
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Login breaks", { exact: false })).toExist()
			yield* page.expect(inHeader("Star")).toExist()
			for (const name of [...MOVED, "Following: you hear about changes", "Not following"]) {
				yield* page.expect(inHeader(name)).toBeAbsent()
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

	it("keeps every button and no More where the frame is wide", async () => {
		const { layer, narrow } = at(false)
		await Effect.gen(function* () {
			yield* narrow
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Login breaks", { exact: false })).toExist()
			for (const name of ["Star", "Following: you hear about changes", ...MOVED]) {
				yield* page.expect(inHeader(name)).toExist()
			}
			yield* page.expect(Locator.inside(header, more)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const filter = HtmlLocator.role("button", { name: "Filter" })
const display = HtmlLocator.role("button", { name: "Display" })
const layoutSwitch = HtmlLocator.role("radiogroup", { name: "Layout" })
const views = HtmlLocator.role("button", { name: "Views" })

describe("the issue list's toolbar at the frame's narrow width", () => {
	it("draws Filter and Display as their icons, and Display holds List and Board", async () => {
		const { layer, narrow } = at(true)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			// named, with no words drawn
			yield* page.expect(filter).toExist()
			yield* page.expect(display).toExist()
			assert.strictEqual(Locator.textOf(page.root.get(filter)).trim(), "")
			assert.strictEqual(Locator.textOf(page.root.get(display)).trim(), "")
			yield* page.expect(layoutSwitch).toBeAbsent()
			// SEEN at 390: Views and Display took a row of their own. Views is in Display now
			yield* page.expect(views).toBeAbsent()
			yield* page.click(display)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Still to do" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Save view…" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "List" })).toExist()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Board" }))
			yield* TestHost.settle
			const router = yield* Router.Router
			assert.include(router.location().url, "board")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the words and the List and Board switch where the frame is wide", async () => {
		const { layer, narrow } = at(false)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			assert.include(Locator.textOf(page.root.get(filter)), "Filter")
			assert.include(Locator.textOf(page.root.get(display)), "Display")
			yield* page.expect(layoutSwitch).toExist()
			yield* page.expect(views).toExist()
			yield* page.click(display)
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "Board" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Still to do" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a saved view from Display", async () => {
		const { layer, narrow } = at(true)
		await Effect.gen(function* () {
			yield* narrow
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Login breaks")).toExist()
			yield* page.click(display)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Still to do" }))
			yield* TestHost.settle
			const router = yield* Router.Router
			assert.include(router.location().url, "/view/v1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
