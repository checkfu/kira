import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Yours } from "../src/bots/Yours.ts"
import { CodeReviewsPage } from "../src/CodeReviewsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: a page with nothing in it said so at one of three heights. A
// whole page's empty words sit where every page's do: the kit's page placement, a little above the
// middle of the window. Threads already did, and stands here as the check that the matcher sees it.

/** The kit's page placement, by the one style no other empty state has. */
const placed = stylex.create({ page: { minBlockSize: "64vh" } })
const placedClasses = String(sx(placed.page).class ?? "")
	.split(/\s+/u)
	.filter((one) => one !== "")

const TheThreads = Html.component({
	name: "TheThreads",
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
							view: () => ThreadsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheReviews = Html.component({
	name: "TheReviews",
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
							view: () => CodeReviewsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheBots = Html.component({
	name: "TheBots",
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
							view: () => Yours(h, { key: "page" }),
						}),
				}),
		}),
})

/** The innermost box that starts with the empty words: the empty state itself. */
const emptyOf = (title: string) =>
	Locator.make(`the empty state "${title}"`, (root) => {
		const boxes = Locator.elements(root).filter(
			(node) => node.tag === "div" && Locator.textOf(node).startsWith(title),
		)
		return boxes.filter(
			(box) => !boxes.some((other) => other !== box && Locator.elements(box).includes(other)),
		)
	})

/** The empty state that starts with `title`, kept as drawn for the test to read after. */
const emptyKept = (title: string) => {
	let found: ReadonlyArray<Locator.Node> = []
	const locator = Locator.make(title, (root) => {
		const all = Locator.all(root, emptyOf(title))
		found = all
		return all
	})
	return { locator, found: () => found[0] }
}

const isPlaced = (node: Locator.Node | undefined) => {
	const has = new Set(String(node?.attrs?.["class"] ?? "").split(/\s+/u))
	return placedClasses.every((one) => has.has(one))
}

/** A workspace with a host, so Bots is a list that can have bots in it; nothing in any list. */
const empty = () => world(undefined, ["anthropic/model-1"])

describe("a page with nothing in it", () => {
	it("knows the page placement when it sees it", () => {
		assert.isAbove(placedClasses.length, 0)
	})

	it("says so where every page does: Threads", async () => {
		const words = emptyKept("No threads yet")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(words.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(empty().layer), Effect.runPromise)
		assert.isTrue(isPlaced(words.found()))
	})

	it("says so where every page does: Reviews", async () => {
		const words = emptyKept("Nothing waits on a review")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheReviews, {})
			yield* page.expect(words.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(empty().layer), Effect.runPromise)
		assert.isTrue(isPlaced(words.found()))
	})

	it("says so where every page does: Bots", async () => {
		const words = emptyKept("No bots that live in Kira yet")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBots, {})
			yield* page.expect(words.locator).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(empty().layer), Effect.runPromise)
		assert.isTrue(isPlaced(words.found()))
	})
})
