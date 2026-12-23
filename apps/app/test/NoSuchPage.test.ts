import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NoSuchPage } from "../src/NoSuchPage.ts"
import { world } from "./world.ts"

// SEEN: an address nothing answers (a mistyped link, a view that is gone) showed three words,
// "Page not found", and nothing to press; the tab kept the app's bare name.

describe("an address nothing answers", () => {
	it("says there is no such page, why that happens, and gives a way back", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(NoSuchPage, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Page not found" })).toExist()
			yield* page.expect(Locator.text("There's no such page")).toExist()
			yield* page.expect(Locator.text("Its address may be wrong", { exact: false })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Go to Issues" }))
				.toHaveAttribute("href", "/")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("sends a missing doc or row back to Docs, a bot to Bots, a dashboard to Dashboards", async () => {
		await Effect.gen(function* () {
			const doc = yield* HtmlPlay.make(NoSuchPage, { what: "doc" })
			yield* doc
				.expect(HtmlLocator.role("link", { name: "Go to Docs" }))
				.toHaveAttribute("href", "/docs")
			const bot = yield* HtmlPlay.make(NoSuchPage, { what: "bot" })
			yield* bot.expect(HtmlLocator.role("link", { name: "Go to Bots" })).toExist()
			// a row's table is listed with the docs (KIR-1256), a dashboard with the dashboards
			const row = yield* HtmlPlay.make(NoSuchPage, { what: "row" })
			yield* row
				.expect(HtmlLocator.role("link", { name: "Go to Docs" }))
				.toHaveAttribute("href", "/docs")
			const dashboard = yield* HtmlPlay.make(NoSuchPage, { what: "dashboard" })
			yield* dashboard
				.expect(HtmlLocator.role("link", { name: "Go to Dashboards" }))
				.toHaveAttribute("href", "/dashboards?show=dashboards")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})

	it("names what the address was for, where the page knows", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(NoSuchPage, { what: "view" })
			yield* page.expect(Locator.text("There's no such view")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Go to Views" }))
				.toHaveAttribute("href", "/dashboards")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
