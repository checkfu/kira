import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DeploysPage } from "../src/DeploysPage.ts"
import { EMPTY_DEPLOYS, README_PART, readmeAt } from "../src/EmptyNext.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// The deploys page on a real board in memory: each Worker version Kira saw serve, numbered per
// Worker, the one serving now marked.

const TheDeploys = Html.component({
	name: "TheDeploys",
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
							view: () => DeploysPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

describe("the deploys page", () => {
	it("lists each deploy by its number, with its commit, and the one serving now", async () => {
		const { layer } = world((board) => {
			board.deploys.seen([
				{ worker: "api", version: "v1", tag: "", message: "", at: 10 },
				{ worker: "api", version: "v2", tag: "", message: "Deploy 3f9a2c1d from main", at: 20 },
			])
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDeploys, {})
			yield* page.expect(Locator.text("Deploy 2")).toExist()
			yield* page.expect(Locator.text("Deploy 1")).toExist()
			yield* page.expect(Locator.text("Commit")).toExist()
			yield* page.expect(Locator.text("3f9a2c1")).toExist()
			yield* page.expect(Locator.text("Deploy 3f9a2c1d from main")).toExist()
			yield* page.expect(Locator.text("Now")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the commit out while no deploy names one, and keeps a long Worker's whole name", async () => {
		const worker = "billing-reconciliation-worker-eu-west-production"
		const { layer } = world((board) => {
			board.deploys.seen([{ worker, version: "v1", tag: "", message: "", at: 10 }])
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDeploys, {})
			yield* page.expect(Locator.text("Deploy 1")).toExist()
			yield* page.expect(Locator.text("First seen")).toExist()
			// nothing whoever deployed wrote names a commit: no column of empty cells
			yield* page.expect(Locator.text("Commit")).toBeAbsent()
			yield* page.expect(Locator.text("No commit")).toBeAbsent()
			// a name too long for its slot ends in an ellipsis; its title holds the whole of it
			yield* page.expect(Locator.attr("title", worker)).toHaveText(worker)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says where deploys come from while there are none", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDeploys, {})
			yield* page.expect(Locator.text("No deploys seen yet")).toExist()
			// SEEN by a newcomer: the page said what fills it, and had nothing to press
			yield* page
				.expect(HtmlLocator.role("link", { name: EMPTY_DEPLOYS.next }))
				.toHaveAttribute("href", readmeAt(README_PART.whenSomethingFails))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
