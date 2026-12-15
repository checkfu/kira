import { Effect, Layer, Schema } from "effect"

import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { RecordList } from "../src/ui/uicontext/components/RecordList.ts"

// SEEN by a tester: an issue filed on a long list landed in its group far down, out of view, and
// was found only by scrolling. A row the app just added is gone to, once it is on the list: it is
// often filed before the list has read it, so the view follows when it lands.

const Filed = UiSchema.TaggedEnum({ Filed: {}, Read: {} })

const ROWS = Array.from({ length: 200 }, (_, n) => ({
	id: `r${n}`,
	title: `Row ${n}`,
	values: {},
}))
const NEW = { id: "new", title: "The one just filed", values: {} }

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ fresh: Schema.Array(Schema.String), read: Schema.Boolean }),
	message: Filed,
}).make({
	init: () => ({ fresh: [], read: false }),
	update: ($, message) =>
		Filed.match(message, {
			Filed: () => $.evolve({ fresh: ["new"] }),
			Read: () => $.evolve({ read: true }),
		}),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				h.div.children(
					h.button.attrs({ type: "button" }).on("click", Filed.Filed()).children("File"),
					h.button.attrs({ type: "button" }).on("click", Filed.Read()).children("Read"),
					RecordList(h, {
						props: {
							label: "Things",
							fields: [],
							// the new row sorts last, far out of view
							records: model.read ? [...ROWS, NEW] : ROWS,
							fresh: model.fresh,
						},
					}),
				),
		}),
})

const newRow = Locator.text("The one just filed")

describe("a row the app just added", () => {
	it("is gone to once it lands on the list, after it was filed", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Row 0")).toExist()
			// filed: the list has not read it yet
			yield* page.click(HtmlLocator.role("button", { name: "File" }))
			yield* TestHost.settle
			yield* page.expect(newRow).toBeAbsent()
			// read: it lands far down, and the view goes there
			yield* page.click(HtmlLocator.role("button", { name: "Read" }))
			yield* TestHost.settle
			yield* page.expect(newRow).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				FollowLink.layer.pipe(
					Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
					Layer.provideMerge(TestHost.layer()),
				),
			),
			Effect.runPromise,
		)
	})
})
