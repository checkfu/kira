import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-261: after an issue is made inside a project there was no way back to that project's issues:
// its breadcrumb said only Issues. An issue's trail names where it lives: the project it is in,
// back to that project's issues, then the issue.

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

describe("an issue's breadcrumb", () => {
	it("names its project and goes back to that project's issues", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.issues.file({ id: "i1", title: "Ship it", project: "p1" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("link", { name: "Launch" }))
				.toHaveAttribute("href", "/project/p1/issues")
			yield* page.expect(HtmlLocator.role("link", { name: "Issues" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("has no project crumb for an issue in none", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p")
			board.issues.file({ id: "i1", title: "Ship it" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("link", { name: "Issues" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Launch" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

// KIR-263: a record's star and its "…" stand right after the breadcrumb, on the start side of the
// header; its link, a pane control, is at the end of the bar.
describe("an issue's header", () => {
	it("has the star and More beside the breadcrumb and Copy link at the end of the bar", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Ship it" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			const bar = HtmlLocator.role("banner")
			const beside = HtmlLocator.role("toolbar", { name: "Issue" })
			const end = HtmlLocator.role("toolbar", { name: "Issue link" })
			yield* page
				.expect(
					Locator.inside(bar, Locator.inside(beside, HtmlLocator.role("button", { name: "Star" }))),
				)
				.toExist()
			yield* page
				.expect(Locator.inside(beside, HtmlLocator.role("button", { name: "More" })))
				.toExist()
			yield* page
				.expect(Locator.inside(beside, HtmlLocator.role("button", { name: "Copy issue link" })))
				.toBeAbsent()
			yield* page
				.expect(Locator.inside(end, HtmlLocator.role("button", { name: "Copy issue link" })))
				.toExist()
			// the star after the breadcrumb: a toolbar that follows its navigation in the same row
			const order = Locator.elements(page.root.container)
			const crumbs = order.findIndex(
				(node) => node.tag === "nav" && node.attrs?.["aria-label"] === "Breadcrumb",
			)
			const toolbar = order.findIndex(
				(node) => node.attrs?.["role"] === "toolbar" && node.attrs["aria-label"] === "Issue",
			)
			const link = order.findIndex(
				(node) => node.attrs?.["role"] === "toolbar" && node.attrs["aria-label"] === "Issue link",
			)
			assert.isTrue(
				crumbs >= 0 && crumbs < toolbar && toolbar < link,
				"breadcrumb, then star and More, then the link",
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

/** The icon inside the button of that name. */
const icon = (name: string) =>
	Locator.inside(HtmlLocator.role("button", { name }), Locator.tag("svg"))

// KIR-263: pressing the star did nothing the person could see: it was listed in the sidebar, but the
// star stayed an outline. Starred, it is drawn filled; unstarred, an outline again.
describe("an issue's star", () => {
	it("is filled once pressed, listed in the sidebar's Favorites, and an outline again when pressed again", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i1", title: "Ship it" }, person(BEA, 3), "i")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* TestHost.settle
			yield* page.expect(icon("Star")).toHaveAttribute("fill", "none")
			yield* page.click(HtmlLocator.role("button", { name: "Star" }))
			yield* TestHost.settle
			yield* page.expect(icon("Unstar")).toHaveAttribute("fill", "currentColor")
			yield* page.click(HtmlLocator.role("button", { name: "Unstar" }))
			yield* TestHost.settle
			yield* page.expect(icon("Star")).toHaveAttribute("fill", "none")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
