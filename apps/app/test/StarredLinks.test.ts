import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Router } from "effect/ui"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { StarredLinks } from "../src/Stars.ts"
import { appLayer, opened, seeded, standInBrowser } from "./boardApp.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// The reader's stars in the Home sidebar: all of them under Favorites, a section that folds, and a
// project opens on the tab it was last open on.

const favorites = HtmlLocator.role("region", { name: "Favorites" })

describe("the starred links in the sidebar", () => {
	it("list everything starred under Favorites, linked to its page, and leave out one put away", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i", title: "Fix login" }, person(BEA, 1), "k0")
			board.projects.create({ id: "p", title: "Launch" }, person(BEA, 1), "k1")
			board.docs.create({ id: "doc_a", title: "Plan", text: "" }, person(BEA, 2), "k2")
			board.docs.create({ id: "doc_b", title: "Old notes", text: "" }, person(BEA, 2), "k3")
			for (const [type, id] of [
				["issue", "i"],
				["project", "p"],
				["doc", "doc_a"],
				["doc", "doc_b"],
			] as const) {
				board.stars.star(type, id, person(BEA, 3))
			}
			board.docs.edit("doc_b", "archived", false, true, person(BEA, 4), "k4")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(StarredLinks, { current: null, visiting: null })
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: "Plan" })))
				.toHaveAttribute("href", "/doc/doc_a")
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: /Fix login/u })))
				.toExist()
			yield* page.expect(Locator.text("Old notes")).toBeAbsent()
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: /Launch/u })))
				.toHaveAttribute("href", "/project/p")
			yield* page.expect(HtmlLocator.role("region", { name: "Projects" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

/** This browser's storage, as it keeps it over a reload. */
const kept = new Map<string, string>()

// the whole app's sidebar is a drawer on a phone, closed as far as a scene can tell: its rows are
// found though hidden
const shown = HtmlLocator.role("region", { name: "Favorites", hidden: true })
const starred = (name: RegExp) =>
	Locator.inside(shown, HtmlLocator.role("link", { name, hidden: true }))
const fold = HtmlLocator.role("button", { name: "Favorites" })

/** The app at this address, with a project and a doc starred: opened afresh, as a reload opens it. */
const appAt = (url: string) => {
	const board = seeded()
	board.stars.star("project", "p1", person(BEA, 30))
	board.stars.star("doc", "d1", person(BEA, 31))
	return appLayer(url, { board })
}

/** Goes to an address, as a link pressed goes. */
const goes = (route: typeof AppRoute.Type) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.push(route)
		yield* TestHost.settle
	}).pipe(Effect.asVoid)

describe("the sidebar's Favorites, in this browser", () => {
	beforeEach(() => {
		standInBrowser()
		kept.clear()
		vi.stubGlobal("localStorage", {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => {
				kept.set(key, value)
			},
			removeItem: (key: string) => {
				kept.delete(key)
			},
		})
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("folds by its name, and is still folded when it is drawn again", async () => {
		const { layer } = world((board) => {
			board.docs.create({ id: "doc_a", title: "Plan", text: "" }, person(BEA, 2), "k")
			board.stars.star("doc", "doc_a", person(BEA, 3))
		})
		const plan = Locator.inside(favorites, HtmlLocator.role("link", { name: "Plan" }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(StarredLinks, { current: null, visiting: null })
			yield* page.expect(plan).toExist()
			yield* page.expect(fold).toHaveAttribute("aria-expanded", "true")
			yield* page.click(fold)
			yield* page.expect(plan).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(StarredLinks, { current: null, visiting: null })
			yield* TestHost.settle
			yield* page.expect(fold).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(plan).toBeAbsent()
			yield* page.click(fold)
			yield* page.expect(plan).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("opens a project on the tab it was last on, over a reload too; an address with a tab wins", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1")
			yield* goes(AppRoute.ProjectIssues({ params: { id: "p1" }, search: {} }))
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("aria-current", "page")
			// away, in Home and then in another app, whose sidebar takes this one's place
			yield* goes(AppRoute.Projects())
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1/issues")
			yield* goes(AppRoute.Docs())
			yield* goes(AppRoute.Projects())
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1/issues")
		}).pipe(Effect.scoped, Effect.provide(appAt("/projects")), Effect.runPromise)
		// opened again at an address with another tab in it: that tab, and the favorite follows
		await Effect.gen(function* () {
			const page = yield* opened
			assert.strictEqual((yield* Router.currentRoute(AppRoute))._tag, "ProjectDocs")
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1/docs")
			yield* goes(AppRoute.Project({ params: { id: "p1" } }))
			yield* goes(AppRoute.Projects())
			yield* page.expect(starred(/Launch/u)).toHaveAttribute("href", "/project/p1")
		}).pipe(Effect.scoped, Effect.provide(appAt("/project/p1/docs")), Effect.runPromise)
	}, 30_000)
})
