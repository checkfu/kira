import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FIRST_VIEW, frameInView, Stage, stageMessages } from "../src/design/Stage.ts"
import { pageTakes } from "../src/design/DesignPageRead.ts"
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
				armed: false,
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

const at = (id: string, x: number, y: number) => ({ id, box: { x, y, width: 200, height: 200 } })

// A paste with nothing selected goes into the frame its person is looking at.
describe("the frame in view", () => {
	const view = { x: 0, y: 0, width: 1000, height: 800 }

	it("is the one whose middle is nearest the middle of the view", () => {
		assert.strictEqual(frameInView(view, [at("left", 0, 300), at("mid", 350, 250)]), "mid")
		assert.strictEqual(frameInView(view, [at("mid", 350, 250), at("left", 0, 300)]), "mid")
	})

	it("is none when no frame shows in the view at all", () => {
		assert.isNull(frameInView(view, []))
		assert.isNull(frameInView(view, [at("off", 1200, 100), at("above", 100, -500)]))
		// one that only just shows is still in view
		assert.strictEqual(frameInView(view, [at("edge", 990, 100)]), "edge")
	})
})

// A page takes only frames: what else is pasted onto it is not sent to be refused.
describe("what a page takes from a paste", () => {
	it("takes markup that is frames, and not words or a picture loose on the page", () => {
		assert.isTrue(pageTakes('<div style="display: flex"><p>One</p></div>'))
		assert.isTrue(pageTakes("<div></div><div><p>Two</p></div>"))
		assert.isFalse(pageTakes("<p>Loose words</p>"))
		assert.isFalse(pageTakes("<div></div><p>Loose words</p>"))
		assert.isFalse(pageTakes("Loose words"))
	})

	it("leaves what cannot be read, or is nothing, to the board to answer", () => {
		assert.isTrue(pageTakes("<div><p>never closed"))
		assert.isTrue(pageTakes("   "))
	})
})
