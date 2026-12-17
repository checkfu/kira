import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect, it } from "vitest"
import { LoadingShape, PageLoading } from "../src/PageLoading.ts"
import { StageMessage, world } from "./world.ts"

// What stands where a page's record is on its way is the page's own shape in grey: each shape has
// the one busy status that says what is loading, and a canvas's is one block, with no bars on it.

const SHAPES = [
	LoadingShape.Doc(),
	LoadingShape.Canvas(),
	LoadingShape.Issue(),
	LoadingShape.List(),
	LoadingShape.Project(),
	LoadingShape.Bot(),
	LoadingShape.Generic(),
]

const Waiting = Html.component({
	name: "Waiting",
	model: Schema.Struct({}),
	message: StageMessage,
	props: Schema.Struct({ shape: LoadingShape }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => PageLoading(h, "this thing", h.props.shape),
})

/** How many grey shapes are drawn in it: each is aria-hidden, beside the status's own words. */
const shapesIn = (root: { readonly all: (locator: Locator.Locator) => ReadonlyArray<unknown> }) =>
	root.all(Locator.attr("aria-hidden", "true")).length

describe("a page loading", () => {
	for (const shape of SHAPES) {
		it(`as a ${shape._tag}: one busy status that says what is loading, in a container of its shape`, () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Waiting, { shape })
				yield* page.expect(HtmlLocator.role("status")).toExist()
				yield* page.expect(Locator.text("Loading this thing")).toExist()
				expect(page.root.all(HtmlLocator.role("status"))).toHaveLength(1)
				yield* page.expect(Locator.attr("data-loading", shape._tag)).toExist()
				const drawn = shapesIn(page.root)
				// a canvas is one quiet block; every other shape is bars and marks
				if (shape._tag === "Canvas") {
					expect(drawn).toBe(1)
				} else {
					expect(drawn).toBeGreaterThan(1)
				}
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise))
	}
})
