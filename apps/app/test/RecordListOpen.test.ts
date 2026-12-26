import { Effect, Layer, Schema, Stream } from "effect"
import { Mount, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AppRoute, projectHref } from "../src/routes.ts"
import { FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Activity } from "../src/ui/uicontext/components/Activity.ts"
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
							ownKeys: undefined,
							label: "Things",
							fields: [],
							records: [
								{ id: "linked", title: "Has a page", href: projectHref("p1"), values: {} },
								{ id: "bare", title: "Has no page", values: {} },
								...Array.from({ length: 248 }, (_, i) => ({
									id: String(i + 2),
									title: `Record ${i + 2}`,
									values: {},
								})),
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

it("names the loading status for each list before its rows arrive", async () => {
	await Effect.gen(function* () {
		const list = yield* HtmlPlay.make(RecordList, {
			label: "Views",
			loading: true,
			records: [],
			fields: [],
			ownKeys: undefined,
		})
		yield* list.expect(HtmlLocator.role("status", { name: "Views" })).toExist()
		const feed = yield* HtmlPlay.make(Activity, {
			label: "Activity",
			loading: true,
			entries: [],
		})
		yield* feed.expect(HtmlLocator.role("status", { name: "Activity" })).toExist()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

describe("a record list, opening a row", () => {
	it("follows a record's own link on Enter, and asks its host for one with no link", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const list = HtmlLocator.role("treegrid", { name: "Things" })
			// with nothing focused yet, the first row counts as focused
			yield* page.keydown(list, "Enter")
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				[at._tag, at._tag === "Project" ? at.params.id : null],
				["Project", "p1"],
			)
			yield* page.keydown(list, "j")
			yield* page.keydown(list, "Enter")
			yield* page.expect(Locator.text("asked: bare")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

it("offers one visible Tab stop after scrolling beyond the initial rows", async () => {
	const scroll = {
		_tag: "MovedViewport",
		start: 4000,
		height: 400,
		length: 10_000,
		anchor: { index: 100, key: null, offset: 0 },
		atStart: false,
		atEnd: false,
		overflowing: true,
		scrolled: null,
	} as const
	const track = Mount.makeStream("TrackVirtualList", {}, () => Stream.make(scroll))
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.mounted(track, scroll)
		yield* page.expect(Locator.text("Has a page")).toBeAbsent()
		const target = Locator.attr("tabindex", "0")
		yield* page.expect(target).toHaveCount(1)
		yield* page.expect(target).toHaveText("Record 100")
		yield* page.focus(target)
		yield* page.keydown(target, "Enter")
		yield* page.expect(Locator.text("asked: 100")).toExist()
		yield* page.keydown(target, "ArrowDown")
		yield* page.expect(target).toHaveText("Record 101")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
