import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { PillRow } from "../src/ui/uicontext/components/PillRow.ts"
import { StageMessage, world } from "./world.ts"

// A row of separate pills, one picked: what a list's views are.

const Views = Html.component({
	name: "Views",
	model: Schema.Struct({ value: Schema.String, said: Schema.Array(Schema.String) }),
	message: Schema.Union([
		StageMessage,
		Schema.Struct({ _tag: Schema.Literal("Picked"), value: Schema.String }),
	]),
}).make({
	init: () => ({ value: "assigned", said: [] }),
	update: ($, message) =>
		message._tag === "Picked"
			? $.evolve({ value: message.value, said: [...$.model.said, message.value] })
			: $.model,
	view: (h, model) =>
		PillRow(h, {
			label: "Views",
			value: model.value,
			options: [
				{ value: "assigned", label: "Assigned" },
				{ value: "created", label: "Created" },
				{ value: "subscribed", label: "Subscribed", count: 3 },
			],
			onChange: (value) => ({ _tag: "Picked" as const, value }),
		}),
})

const pill = (name: string | RegExp) => HtmlLocator.role("radio", { name })

describe("a row of pills", () => {
	it("marks the picked pill, and picks another when it is pressed", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Views, {})
			yield* page.expect(HtmlLocator.role("radiogroup", { name: "Views" })).toExist()
			yield* page.expect(pill("Assigned")).toHaveAttribute("aria-checked", "true")
			yield* page.expect(pill("Created")).toHaveAttribute("aria-checked", "false")
			yield* page.click(pill("Created"))
			yield* page.expect(pill("Created")).toHaveAttribute("aria-checked", "true")
			yield* page.expect(pill("Assigned")).toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
		assert.ok(true)
	})

	it("says how many a pill holds, after its label, and nothing for none", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Views, {})
			yield* page.expect(Locator.inside(pill(/^Subscribed/), Locator.text("3"))).toExist()
			yield* page.expect(Locator.inside(pill("Assigned"), Locator.text("0"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
