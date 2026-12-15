import { Effect, Layer, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestHtmlHost } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Reloading, staying } from "../src/PageStays.ts"

// A fault in a page's own code takes down all it drew: what stands in its place then.

const FaultyMessage = UiSchema.TaggedEnum({ Clicked: {}, Done: {} })

class Faulty extends Command.Service<Faulty>()("test/Faulty", { args: {}, success: Schema.Void }) {
	static readonly layer = this.toLayer(() => Effect.die("a fault"))
}

const Page = Html.component({
	name: "Page",
	model: Schema.Struct({}),
	message: FaultyMessage,
}).make({
	init: () => ({}),
	update: ($, message) =>
		FaultyMessage.match(message, {
			Clicked: () => $.set($.model).run(Faulty.make({}).pipe(Command.as(FaultyMessage.Done()))),
			Done: () => $.model,
		}),
	view: (h) => h.button.on("click", FaultyMessage.Clicked()).children("Save"),
})

const Frame = Html.component({
	name: "Frame",
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.div.children(h.nav.children("Sidebar"), staying(h, Page(h, { key: "page" }))),
})

describe("a page a fault stopped", () => {
	it("leaves a notice with Reload in its place, beside the rest of the app", async () => {
		let reloads = 0
		const reloading = Layer.succeed(
			Reloading,
			Effect.sync(() => {
				reloads += 1
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Frame, {})
			yield* page.click(HtmlLocator.role("button", { name: "Save" }))
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* page.expect(Locator.text("This page stopped working")).toExist()
			yield* page.expect(Locator.text("Sidebar")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Reload" }))
			assert.strictEqual(reloads, 1)
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.mergeAll(Faulty.layer, reloading, TestHtmlHost.layer()).pipe(
					Layer.provideMerge(TestHost.layer()),
				),
			),
			Effect.runPromise,
		)
	})
})
