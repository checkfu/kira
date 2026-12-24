import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { Diff } from "../src/ui/uicontext/components/Diff.ts"
import type { DiffProps } from "../src/ui/uicontext/components/Diff.ts"

// Colour is only colour: a changed line keeps every word it had, and its marks of what changed.

const BEFORE = "/* one\n two\n three */\nconst day = 'Monday' // x\n"
const AFTER = "/* one\n two\n four */\nconst day = 'Tuesday' // x\n"

const shown = (layout: "unified" | "split", language: DiffProps["language"]) =>
	Html.component({
		name: "Shown",
		model: Schema.Struct({}),
		message: Schema.TaggedUnion({ Never: {} }),
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			Diff(h, {
				key: "diff",
				props: { id: "a", before: BEFORE, after: AFTER, layout, language: language ?? null },
			}),
	})

describe("a diff in colour", () => {
	it.each(["unified", "split"] as const)(
		"%s: colours a line inside a longer comment as that, and keeps its words and marks",
		async (layout) => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(shown(layout, "script"), {})
				// the comment began lines above: the word that changed in it is one token with the rest
				yield* page.expect(Locator.inside(Locator.tag("ins"), Locator.text("four"))).toExist()
				yield* page.expect(Locator.inside(Locator.tag("del"), Locator.text("three"))).toExist()
				yield* page.expect(Locator.inside(Locator.tag("ins"), Locator.text("Tuesday"))).toExist()
				const table = page.expect(Locator.tag("table"))
				yield* table.toHaveText(/const day = 'Monday' \/\/ x/u)
				yield* table.toHaveText(/const day = 'Tuesday' \/\/ x/u)
			}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
		},
	)
})
