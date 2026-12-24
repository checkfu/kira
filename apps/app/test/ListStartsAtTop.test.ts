import { Effect, Layer, Schema } from "effect"

import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { RecordList } from "../src/ui/uicontext/components/RecordList.ts"

// SEEN in a walk: with a filter cleared, the groups that came back above the first row were out of
// view: the list kept that row in place, as it does for rows that arrive by themselves. And Back
// from a record was to the top of the list, not to the rows it was opened from.

const Pressed = UiSchema.TaggedEnum({ WentDown: {}, Filtered: {}, Sorted: {}, Came: {} })

const rowsOf = (count: number) =>
	Array.from({ length: count }, (_, n) => ({ id: `r${n}`, title: `Row ${n}.`, values: {} }))

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({
		fresh: Schema.Array(Schema.String),
		asked: Schema.String,
		descending: Schema.Boolean,
		count: Schema.Int,
	}),
	message: Pressed,
}).make({
	init: () => ({ fresh: [], asked: "high", descending: false, count: 200 }),
	update: ($, message) =>
		Pressed.match(message, {
			WentDown: () => $.evolve({ fresh: ["r199"] }),
			Filtered: () => $.evolve({ asked: "" }),
			Sorted: () => $.evolve({ descending: true }),
			Came: () => $.evolve({ count: 201 }),
		}),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				h.div.children(
					h.button.attrs({ type: "button" }).on("click", Pressed.WentDown()).children("Go down"),
					h.button.attrs({ type: "button" }).on("click", Pressed.Filtered()).children("Filter"),
					h.button.attrs({ type: "button" }).on("click", Pressed.Sorted()).children("Sort"),
					h.button.attrs({ type: "button" }).on("click", Pressed.Came()).children("Come"),
					RecordList(h, {
						props: {
							ownKeys: undefined,
							label: "Things",
							fields: [],
							records: rowsOf(model.count),
							fresh: model.fresh,
							asked: model.asked,
							view: model.descending ? { groupBy: null, sort: [] } : { sort: [] },
						},
					}),
				),
		}),
})

const first = Locator.text("Row 0.")
const last = Locator.text("Row 199.")
const button = (name: string) => HtmlLocator.role("button", { name })

const stage = HtmlPlay.make(Stage, {})

/** the list gone far down, then one press */
const pressed = (name: string) =>
	Effect.gen(function* () {
		const page = yield* stage
		yield* page.click(button("Go down"))
		yield* page.expect(last).toExist()
		yield* page.expect(first).toBeAbsent()
		yield* page.click(button(name))
		return page
	})

const run = <E>(steps: Effect.Effect<void, E, Effect.Services<typeof stage>>) =>
	steps.pipe(
		Effect.scoped,
		Effect.provide(
			FollowLink.layer.pipe(
				Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
				Layer.provideMerge(TestHost.layer()),
			),
		),
		Effect.runPromise,
	)

describe("a list asked for something else", () => {
	it.each(["Filter", "Sort"])("starts at its top: %s", (name) =>
		run(
			Effect.gen(function* () {
				const page = yield* pressed(name)
				yield* page.expect(first).toExist()
			}),
		),
	)

	it("stays where it is when a row comes by itself", () =>
		run(
			Effect.gen(function* () {
				const page = yield* pressed("Come")
				yield* page.expect(last).toExist()
				yield* page.expect(first).toBeAbsent()
			}),
		))
})

describe("a list come back to", () => {
	const Kept = Schema.Struct({ scroll: Schema.Unknown })
	const left = (visible: unknown) => {
		const { restore } = RecordList.definition
		if (typeof restore !== "function") {
			return assert.fail("a list left keeps nothing to come back to")
		}
		return Schema.decodeUnknownSync(Kept)(restore({ seq: 4, visible }, {}))
	}

	it("goes to the rows that were in view, as far into the first", () => {
		assert.deepStrictEqual(left({ first: 12, last: 30, into: 7 }).scroll, {
			target: { _tag: "Index", index: 12, offset: 7 },
			id: 4,
		})
	})

	it("asks for no place when it was never drawn", () => {
		assert.isNull(left(null).scroll)
	})
})
