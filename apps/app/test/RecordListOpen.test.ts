import { Effect, Layer, Schema } from "effect"
import { Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppRoute, projectHref } from "../src/routes.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { RecordList } from "../src/ui/uicontext/components/RecordList.ts"

// Opening a row is the list's own doing: a record drawn as a link is followed, as a click on the
// link would be, so a page using the list cannot forget to answer it. A record with no link asks
// its host.

const Asked = UiSchema.TaggedEnum({ Opened: { item: Schema.String } })

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ asked: Schema.Array(Schema.String) }),
	message: Asked,
}).make({
	init: () => ({ asked: [] }),
	update: ($, message) =>
		Asked.match(message, { Opened: ({ item }) => $.evolve({ asked: (all) => [...all, item] }) }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				h.div.children(
					RecordList(h, {
						props: {
							label: "Things",
							fields: [],
							records: [
								{ id: "linked", title: "Has a page", href: projectHref("p1"), values: {} },
								{ id: "bare", title: "Has no page", values: {} },
							],
						},
						onEmit: (event) =>
							event._tag === "RequestedOpen" ? Asked.Opened({ item: event.item }) : undefined,
					}),
					h.p.children(`asked: ${model.asked.join(",")}`),
				),
		}),
})

const layer = Layer.mergeAll(TestHost.layer()).pipe(
	Layer.provideMerge(FollowLink.layer),
	Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
)

describe("a record list, opening a row", () => {
	it("follows a record's own link on Enter, and asks its host for one with no link", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const list = HtmlLocator.role("treegrid", { name: "Things" })
			// with nothing focused yet, the first row counts as focused
			yield* page.keydown(list, "Enter")
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				[at._tag, at._tag === "Project" ? at.params.id : null],
				["Project", "p1"],
			)
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "Enter")
			yield* TestHost.settle
			yield* page.expect(Locator.text("asked: bare")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
