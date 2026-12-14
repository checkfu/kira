import { Effect, Layer, Schema } from "effect"
import { Router, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { DataGrid } from "../src/ui/uicontext/components/DataGrid.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { someoneElses } from "../src/ui/uicontext/components/RecordKeys.ts"
import { RecordList } from "../src/ui/uicontext/components/RecordList.ts"

// A list and a grid stop the keys they answer, so the page's own shortcuts never hear those. A
// letter held with Ctrl or ⌘ is theirs only when they name it: K alone is "previous", and ⌘K is
// the page's search, which the key sheet promises anywhere.

const Heard = UiSchema.TaggedEnum({ Searched: {} })

const RECORDS = [
	{ id: "a", title: "First", values: {} },
	{ id: "b", title: "Second", values: {} },
	{ id: "c", title: "Third", values: {} },
]

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ searched: Schema.Int }),
	message: Heard,
	props: Schema.Struct({ grid: Schema.Boolean }),
}).make({
	init: () => ({ searched: 0 }),
	// the page's search, declared as the frame declares it
	subscriptions: () => [
		HtmlSubscription.shortcuts([
			{ key: "k", mod: true, whileTyping: true, message: Heard.Searched() },
		]),
	],
	update: ($, message) =>
		Heard.match(message, { Searched: () => $.evolve({ searched: (n) => n + 1 }) }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				h.div.children(
					h.props.grid
						? DataGrid(h, {
								props: { label: "Things", fields: [], records: RECORDS },
								onEmit: () => undefined,
							})
						: RecordList(h, {
								props: { label: "Things", fields: [], records: RECORDS },
								onEmit: () => undefined,
							}),
					h.p.children(`searched: ${model.searched}`),
				),
		}),
})

const layer = Layer.mergeAll(TestHost.layer()).pipe(
	Layer.provideMerge(FollowLink.layer),
	Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
)

// the row or the cell that takes the keys: the one the view keeps in the tab order
// the cell that takes the keys: the one the view keeps in the tab order (a list's title cell, a
// grid's row header)
const FOCUSED = Locator.make("the cell in the tab order", (root) =>
	(["gridcell", "rowheader"] as const)
		.flatMap((role) =>
			Locator.all(root, Locator.and(HtmlLocator.role(role), Locator.attr("tabindex", "0"))),
		)
		.slice(0, 1),
)

// `press` sends the key to what has focus and then to the page, as a real key goes
const searchFrom = (grid: boolean) =>
	Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, { grid })
		yield* page.focus(FOCUSED)
		yield* page.press("k", { meta: true })
		yield* TestHost.settle
		yield* page.expect(Locator.text("searched: 1")).toExist()
		yield* page.press("k", { ctrl: true })
		yield* TestHost.settle
		yield* page.expect(Locator.text("searched: 2")).toExist()
		// K by itself is the view's own (previous): it is not the page's search
		yield* page.press("k")
		yield* TestHost.settle
		yield* page.expect(Locator.text("searched: 2")).toExist()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)

describe("the page's search key, with a row or a cell in focus", () => {
	it("is heard from a list, with ⌘ and with Ctrl, and K alone is still the list's", () =>
		searchFrom(false))

	it("is heard from a grid, with ⌘ and with Ctrl, and K alone is still the grid's", () =>
		searchFrom(true))
})

describe("whose a modified letter is", () => {
	const own = new Set(["a", "z"])
	it("is the view's when the view names it, in either case", () => {
		assert.isFalse(someoneElses({ key: "a", ctrl: false, meta: true }, own))
		assert.isFalse(someoneElses({ key: "Z", ctrl: true, meta: false }, own))
	})
	it("is someone else's when the view does not name it", () => {
		assert.isTrue(someoneElses({ key: "k", ctrl: false, meta: true }, own))
		assert.isTrue(someoneElses({ key: "r", ctrl: true, meta: false }, own))
	})
	it("is not judged when no Ctrl or ⌘ is held, or when it is not a letter", () => {
		assert.isFalse(someoneElses({ key: "k", ctrl: false, meta: false }, own))
		assert.isFalse(someoneElses({ key: "Home", ctrl: false, meta: true }, own))
		assert.isFalse(someoneElses({ key: "Enter", ctrl: true, meta: false }, own))
	})
})
