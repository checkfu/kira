import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { CanvasViewport } from "../src/ui/uicontext/components/canvas/Viewport.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { world } from "./world.ts"

// SEEN (KIR-1324): a comment pin's initials sat cut off at its top edge. They were drawn on the
// pin's ::before, which is also its larger touch area: absolute and inset outward, so the grid
// did not centre them. The initials are on a pseudo-element of their own, one the grid centres.

/** The initials as the pin draws them now, and as it drew them on the touch area's element. */
const drawn = stylex.create({
	own: { "::after": { content: "attr(data-initials)" } },
	onTouchArea: { "::before": { content: "attr(data-initials)" } },
})

const classesOf = (style: (typeof drawn)[keyof typeof drawn]) =>
	String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")

const Canvas = Html.component({
	name: "Canvas",
	model: Schema.Struct({}),
	message: Schema.TaggedStruct("Heard", {}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		CanvasViewport(h, {
			key: "canvas",
			props: {
				label: "Board",
				shapes: [],
				selection: [],
				tool: "select",
				pins: [{ id: "c1", x: 40, y: 40, author: "Dee Ray", count: 1, preview: "Look" }],
			},
			onEmit: () => undefined,
		}),
})

/** The pin named by its initials, while its classes draw them as `style` does. */
const pinDrawing = (style: (typeof drawn)[keyof typeof drawn]) =>
	Locator.make("the pin, its initials drawn so", (root) =>
		Locator.elements(root).filter((node) => {
			const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
			return node.attrs?.["data-initials"] === "DR" && classesOf(style).every((one) => has.has(one))
		}),
	)

describe("a comment pin", () => {
	it("draws its initials on a pseudo-element of their own, not on its touch area", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Canvas, {})
			yield* page.expect(HtmlLocator.role("application", { name: "Board" })).toExist()
			yield* page.expect(Locator.attr("data-initials", "DR")).toExist()
			yield* page.expect(pinDrawing(drawn.own)).toExist()
			yield* page.expect(pinDrawing(drawn.onTouchArea)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
