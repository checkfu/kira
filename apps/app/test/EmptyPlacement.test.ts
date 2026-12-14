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
import { world } from "./world.ts"
import { StageMessage } from "./world.ts"

// SEEN in a look across the apps: a page with nothing in it said so at one of three heights. A
// whole page's empty words sit where every page's do: the kit's page placement, a little above the
// middle of the window. Threads already did, and stands here as the check that the matcher sees it.

/** The kit's page placement, by the one style no other empty state has. */
const placed = stylex.create({ page: { minBlockSize: "64vh" } })
const placedClasses = String(sx(placed.page).class ?? "")
	.split(/\s+/u)
	.filter((one) => one !== "")

const PAGES = {
	threads: {
		title: "No threads yet",
		draw: <M>(h: Html.H<M>) => ThreadsPage(h, { key: "page", props: {} }),
	},
	reviews: {
		title: "Nothing waits on a review",
		draw: <M>(h: Html.H<M>) => CodeReviewsPage(h, { key: "page", props: {} }),
	},
	bots: {
		title: "No bots that live in Kira yet",
		draw: <M>(h: Html.H<M>) => Yours(h, { key: "page" }),
	},
} as const
type Which = keyof typeof PAGES

const OnePage = Html.component({
	name: "OnePage",
	props: Schema.Struct({ which: Schema.Literals(["threads", "reviews", "bots"]) }),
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
					view: () => ToastProvider(h, { props: {}, view: () => PAGES[h.props.which].draw(h) }),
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

/** The empty state a page shows with nothing in it, as drawn. */
const emptyOn = (which: Which) => {
	let found: ReadonlyArray<Locator.Node> = []
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(OnePage, { which })
		yield* page
			.expect(
				Locator.make(PAGES[which].title, (root) => {
					const all = Locator.all(root, emptyOf(PAGES[which].title))
					found = all
					return all
				}),
			)
			.toHaveCount(1)
	}).pipe(
		Effect.scoped,
		// a workspace with a host, so Bots is a list that can have bots in it
		Effect.provide(world(undefined, ["anthropic/model-1"]).layer),
		Effect.runPromise,
		(done) => done.then(() => found[0]),
	)
}

const isPlaced = (node: Locator.Node | undefined) => {
	const has = new Set(String(node?.attrs?.["class"] ?? "").split(/\s+/u))
	return placedClasses.every((one) => has.has(one))
}

describe("a page with nothing in it", () => {
	it("knows the page placement when it sees it", () => {
		assert.isAbove(placedClasses.length, 0)
	})

	for (const which of ["threads", "reviews", "bots"] as const) {
		it(`says so where every page does: ${which}`, async () => {
			assert.isTrue(isPlaced(await emptyOn(which)))
		})
	}
})
