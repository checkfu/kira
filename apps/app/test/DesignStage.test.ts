import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { FIRST_VIEW, Stage, stageMessages } from "../src/design/Stage.ts"
import { world } from "./world.ts"

// The canvas by itself: what it draws over the layers from what it is given.

const Message = UiSchema.TaggedEnum(stageMessages)

/** A stage with one layer talked about, measured or not, saying which comment a pin opened. */
const TheStage = Html.component({
	name: "TheStage",
	model: Schema.Struct({ opened: Schema.String }),
	message: Message,
	props: Schema.Struct({ measured: Schema.Boolean }),
}).make({
	init: () => ({ opened: "" }),
	update: ($, message) =>
		message._tag === "ClickedPin" ? $.evolve({ opened: message.comment }) : $.model,
	view: (h, model) =>
		h.div.children(
			Stage(h, {
				camera: FIRST_VIEW,
				tops: [],
				inside: () => [],
				selected: null,
				also: new Set(),
				typing: null,
				drop: null,
				html: null,
				pointers: [],
				theirs: new Map(),
				handles: null,
				talked: [{ layer: "title", comment: "c1", count: 2, label: "Hello there" }],
				tokens: [],
				fonts: [],
				pen: null,
				marquee: null,
				guides: [],
				measures: [],
				points: null,
				pins: h.props.measured ? [{ layer: "title", x: 120, y: 40 }] : [],
				to: (message) => message,
			}),
			h.p.children(model.opened === "" ? "none opened" : `opened ${model.opened}`),
		),
})

describe("the canvas", () => {
	it("pins a talked-about layer where it was measured, and the pin opens its first comment", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheStage, { measured: true })
			const pin = HtmlLocator.role("button", { name: "2 open comments on Hello there" })
			yield* page.expect(pin).toExist()
			yield* page.click(pin)
			yield* page.expect(Locator.text("opened c1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws no pin before the layer is measured", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheStage, { measured: false })
			yield* page.expect(HtmlLocator.role("button", { name: /open comment/ })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
