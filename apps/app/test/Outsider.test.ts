import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { app } from "../src/app.ts"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import { AppRoute } from "../src/routes.ts"
import { BEA, world } from "./world.ts"

// Someone signed in who is not a member meets the welcome, and only that: the app around it is
// not drawn, so no address or key opens a way in. The whole app is drawn here, its shell and
// pages as the browser has them, on a board that has removed Bea.

const ADA = "ada@example.com"

/** A board where Bea, the one signed in, was a member and was removed: she may not join again. */
const outside = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 3))
		board.people.remove(BEA, person(ADA, 4))
	})

const welcome = Locator.text("You haven't been invited to this workspace", { exact: false })
// the rail's and the phone's bottom bar's links and buttons: the same ones, drawn at every width
const home = HtmlLocator.role("link", { name: "Home" })
const inbox = HtmlLocator.role("link", { name: "Inbox" })
const more = HtmlLocator.role("button", { name: "More" })
const settings = HtmlLocator.role("dialog", { name: "Settings" })
const search = HtmlLocator.role("dialog")

/** The whole app, opened at an address and settled. */
const opened = (at: string) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.navigate(at)
		const props = yield* Router.props(AppRoute)
		// @effect-diagnostics-next-line anyUnknownInErrorContext:off
		const page = yield* closed(HtmlPlay.make(app.App, props))
		yield* TestHost.settle
		return page
	})

describe("the app for someone who has not joined", () => {
	// the shell reads the page's own address (starred links, a notice's site): a test has no browser
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("sees the rail, Search and the page when they are a member: the matchers below find them", async () => {
		await Effect.gen(function* () {
			const page = yield* opened("/issues")
			yield* page.expect(home).toExist()
			yield* page.expect(more).toExist()
			yield* page.expect(welcome).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("opens Settings by its address for a member: the matcher below finds it", async () => {
		await Effect.gen(function* () {
			const page = yield* opened("/settings/members")
			yield* page.expect(settings).toExist()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	for (const at of ["/issues", "/settings/members", "/settings", "/inbox"]) {
		it(`meets the welcome alone at ${at}`, async () => {
			await Effect.gen(function* () {
				const page = yield* opened(at)
				yield* page.expect(welcome).toExist()
				yield* page.expect(home).toBeAbsent()
				yield* page.expect(inbox).toBeAbsent()
				yield* page.expect(more).toBeAbsent()
				yield* page.expect(settings).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(outside().layer), Effect.runPromise)
		})
	}

	it("opens Search with its key for a member: the matcher below finds it", async () => {
		await Effect.gen(function* () {
			const page = yield* opened("/issues")
			yield* page.expect(search).toBeAbsent()
			yield* page.press("k", { code: "KeyK", meta: true })
			yield* page.expect(search).toExist()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("opens nothing with the search key: no key is listened for at all", async () => {
		await Effect.gen(function* () {
			const page = yield* opened("/issues")
			const pressed = yield* Effect.exit(page.press("k", { code: "KeyK", meta: true }))
			assert.include(String(pressed), "nothing listens")
			yield* page.expect(search).toBeAbsent()
			yield* page.expect(welcome).toExist()
		}).pipe(Effect.scoped, Effect.provide(outside().layer), Effect.runPromise)
	})

	it("an invited person meets the join screen, also alone", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 2))
			board.people.join(ADA, "Ada", person(ADA, 3))
			board.people.remove(BEA, person(ADA, 4))
			// an invitation lasts a week from when it was sent: this one, now
			board.people.invite(BEA, person(ADA, Date.now()))
		})
		await Effect.gen(function* () {
			const page = yield* opened("/settings/members")
			yield* page.expect(HtmlLocator.role("button", { name: "Join" })).toExist()
			yield* page.expect(home).toBeAbsent()
			yield* page.expect(more).toBeAbsent()
			yield* page.expect(settings).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: Join reloaded the whole page, and for seconds it showed a bare shell with only the name
	it("an invited person who joins goes from the join screen to the app, with no reload between", async () => {
		const { board, layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 2))
			board.people.join(ADA, "Ada", person(ADA, 3))
			board.people.remove(BEA, person(ADA, 4))
			board.people.invite(BEA, person(ADA, Date.now()))
		})
		// a reload is counted, not made: the page is to go on without one
		const reload = vi.fn()
		vi.stubGlobal("location", Object.assign(new URL("http://localhost/"), { reload }))
		await Effect.gen(function* () {
			const page = yield* opened("/")
			yield* page.click(HtmlLocator.role("button", { name: "Join" }))
			yield* TestHost.settle
			yield* page.expect(home).toExist()
			yield* page.expect(HtmlLocator.role("form", { name: "Join" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(reload.mock.calls.length, 0)
		assert.strictEqual(board.people.get(BEA)?.name, "bea")
	})
})
