import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { arriving, lazyPage, LoadAfresh } from "../src/LazyPage.ts"
import { LoadingShape } from "../src/PageLoading.ts"

// A deploy takes the files of the version before away. A page open since then that goes to a screen
// it has not shown yet asks for a file that is gone, and loads the app again by itself.

const Plain = Html.component({
	name: "Plain",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({ init: () => ({}), update: ($) => $.model, view: (h) => h.p("The page itself") })

/** The app's frame with one lazy page in it, whose file comes or does not. */
const framing = (load: () => Promise<typeof Plain>) => {
	const Page = lazyPage("Page", load)
	return Html.component({
		name: "Frame",
		model: Schema.Struct({}),
		message: Schema.Never,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			h.div.children(
				h.nav.children("Sidebar"),
				Page(h, { key: "page", props: {}, fallback: arriving(h, LoadingShape.Generic()) }),
			),
	})
}

/** What stands in the page's place while its file is on its way. */
const Waiting = Html.component({
	name: "Waiting",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.div.children(arriving(h, LoadingShape.Generic())(AsyncResult.initial())),
})

const gone = () => Promise.reject<typeof Plain>(new TypeError("Failed to fetch"))

let reloads = 0
let kept: Map<string, string>
beforeEach(() => {
	reloads = 0
	kept = new Map()
	vi.stubGlobal("location", {
		origin: "https://kira.test",
		pathname: "/",
		href: "https://kira.test/",
		reload: () => {
			reloads += 1
		},
	})
	vi.stubGlobal("sessionStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value)
		},
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

const server = (up: boolean) =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			up
				? Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 200 })))
				: Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.TransportError({ request }),
						}),
					),
		),
	)

const layer = (up = true) =>
	Layer.mergeAll(LoadAfresh.layer, TestHtmlHost.layer()).pipe(
		Layer.provideMerge(server(up)),
		Layer.provideMerge(TestHost.layer()),
	)

describe("a page in a file of its own", () => {
	it("says it is loading until its file is here", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Waiting, {})
			yield* page.expect(Locator.text("Loading this page")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
	})

	it("is drawn once its file is here", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(
				framing(() => Promise.resolve(Plain)),
				{},
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text("The page itself")).toExist()
			assert.strictEqual(reloads, 0)
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
	})

	it("loads the app again when its file is gone", async () => {
		await Effect.gen(function* () {
			yield* HtmlPlay.make(framing(gone), {})
			yield* TestHost.settle
			assert.strictEqual(reloads, 1)
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
	})

	it("asks the person once loading again has not helped", async () => {
		const now = Date.now()
		kept.set("kira:loaded-again", JSON.stringify([now, now, now]))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(framing(gone), {})
			yield* TestHost.settle
			assert.strictEqual(reloads, 0)
			yield* page.expect(Locator.text("This page could not be loaded")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Reload" }))
			assert.strictEqual(reloads, 1)
		}).pipe(Effect.scoped, Effect.provide(layer()), Effect.runPromise)
	})

	it("keeps the app on the screen while the server can't be reached", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(framing(gone), {})
			yield* TestHost.settle
			assert.strictEqual(reloads, 0)
			yield* page.expect(Locator.text("This page could not be loaded")).toExist()
			yield* page.expect(Locator.text("Sidebar")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer(false)), Effect.runPromise)
	})
})
